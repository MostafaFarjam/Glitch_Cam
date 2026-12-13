import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { withWebmDuration } from "../lib/webmDuration";

// MP4 (H.264 + AAC) first, because it plays everywhere. WebM is the fallback.
const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.640034,mp4a.40.2",
  "video/mp4;codecs=avc1.42E034,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];

const CAN_RECORD =
  typeof window !== "undefined" &&
  typeof MediaRecorder !== "undefined" &&
  typeof HTMLCanvasElement.prototype.captureStream === "function";

const FPS = 30;
const BITS_PER_SECOND = 8_000_000;
const AUDIO_BITS_PER_SECOND = 128_000;

function pickMime(): string | null {
  if (!CAN_RECORD) return null;
  return MIME_CANDIDATES.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? null;
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function download(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `glitch-cam-${new Date().toISOString().replace(/[:.]/g, "-")}.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

interface UseRecordingOptions {
  canvasRef: RefObject<HTMLCanvasElement | null>;
}

export interface RecordingApi {
  recording: boolean;
  seconds: number;
  supported: boolean;
  /** Microphone switch; it also mutes a running recording. */
  micOn: boolean;
  micBlocked: boolean;
  toggleMic: () => void;
  /** Pass a track to record it instead of the microphone. */
  start: (audio?: MediaStreamTrack | null) => void;
  stop: () => void;
  toggle: () => void;
}

/** Records the finished canvas (glitch included), with microphone sound, and downloads it. */
export function useRecording({ canvasRef }: UseRecordingOptions): RecordingApi {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [micBlocked, setMicBlocked] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  /** Length per recorder, so a quick restart cannot mix up two files. */
  const durationsRef = useRef(new WeakMap<MediaRecorder, number>());
  const micOnRef = useRef(true);
  /** Guards a start that is still waiting for the microphone. */
  const sessionRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const start = useCallback((audio?: MediaStreamTrack | null) => {
    const canvas = canvasRef.current;
    // streamRef is set at once, so a second click cannot open a second capture.
    if (!canvas || streamRef.current || !CAN_RECORD) return;

    let stream: MediaStream;
    try {
      stream = canvas.captureStream(FPS);
    } catch {
      return;
    }

    const token = ++sessionRef.current;
    streamRef.current = stream;

    const begin = (audioTrack: MediaStreamTrack | null) => {
      // Stopped, or restarted, while the microphone was still being requested.
      if (sessionRef.current !== token) {
        audioTrack?.stop();
        stopTracks(stream);
        return;
      }

      if (audioTrack) {
        // Keep the track in the file, but silence it while the switch is off.
        audioTrack.enabled = micOnRef.current;
        audioTrackRef.current = audioTrack;
        stream.addTrack(audioTrack);
      }

      const mime = pickMime();
      const options: MediaRecorderOptions = { videoBitsPerSecond: BITS_PER_SECOND };
      if (audioTrack) options.audioBitsPerSecond = AUDIO_BITS_PER_SECOND;
      if (mime) options.mimeType = mime;

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, options);
      } catch {
        audioTrack?.stop();
        stopTracks(stream);
        streamRef.current = null;
        return;
      }

      recorderRef.current = recorder;
      // Owned by this recorder, so a quick restart cannot mix two files.
      const chunks: Blob[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data);
      };

      recorder.onstop = () => {
        const durationMs = durationsRef.current.get(recorder) ?? 0;
        if (chunks.length === 0) return;

        const type = recorder.mimeType || "video/webm";
        const raw = new Blob(chunks, { type });

        // MediaRecorder leaves the Duration field out; add it so the file is seekable.
        void raw
          .arrayBuffer()
          .then((buffer) => download(new Blob([withWebmDuration(buffer, durationMs)], { type })))
          .catch(() => download(raw));
      };

      recorder.start(200);
      startedAtRef.current = performance.now();
      setSeconds(0);
      setRecording(true);
      clearTimer();
      timerRef.current = window.setInterval(() => {
        setSeconds(Math.floor((performance.now() - startedAtRef.current) / 1000));
      }, 500);
    };

    if (audio !== undefined) {
      begin(audio);
      return;
    }

    if (!micOnRef.current) {
      begin(null);
      return;
    }

    if (typeof navigator.mediaDevices?.getUserMedia !== "function") {
      setMicBlocked(true);
      begin(null);
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((micStream) => {
        const track = micStream.getAudioTracks()[0] ?? null;
        setMicBlocked(!track);
        begin(track);
      })
      .catch(() => {
        // No microphone or permission refused: keep recording, just without sound.
        setMicBlocked(true);
        begin(null);
      });
  }, [canvasRef, clearTimer]);

  const stop = useCallback(() => {
    sessionRef.current += 1;

    const recorder = recorderRef.current;
    const stream = streamRef.current;
    recorderRef.current = null;
    streamRef.current = null;
    audioTrackRef.current = null;

    clearTimer();
    setRecording(false);

    if (recorder) {
      durationsRef.current.set(recorder, performance.now() - startedAtRef.current);
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Already stopped.
        }
      }
    }
    // The audio track is part of the stream, so this also closes the microphone.
    if (stream) stopTracks(stream);
  }, [clearTimer]);

  const toggleMic = useCallback(() => {
    const next = !micOnRef.current;
    micOnRef.current = next;
    setMicOn(next);
    if (audioTrackRef.current) audioTrackRef.current.enabled = next;
  }, []);

  // A running recording must be closed when the hook goes away.
  useEffect(() => stop, [stop]);

  const toggle = useCallback(() => {
    if (recorderRef.current || streamRef.current) stop();
    else start();
  }, [start, stop]);

  return { recording, seconds, supported: CAN_RECORD, micOn, micBlocked, toggleMic, start, stop, toggle };
}
