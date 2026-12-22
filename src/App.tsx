import { useCallback, useEffect, useRef, useState } from "react";
import ControlPanel from "./components/ControlPanel";
import GlitchCanvas from "./components/GlitchCanvas";
import { formatDuration } from "./lib/format";
import { useFaceDetection } from "./hooks/useFaceDetection";
import { useRecording } from "./hooks/useRecording";
import { useWebcam } from "./hooks/useWebcam";
import { DEFAULT_SETTINGS } from "./types";
import type { EffectKey, GlitchSettings } from "./types";

export default function App() {
  const webcam = useWebcam();
  const running = webcam.status === "ready";
  const [single, setSingle] = useState(false);
  const [depthStatus, setDepthStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [motionMode, setMotionMode] = useState(false);
  const detection = useFaceDetection({ enabled: running, single });

  const [settings, setSettings] = useState<GlitchSettings>(DEFAULT_SETTINGS);
  const [fps, setFps] = useState(0);
  const [resolution, setResolution] = useState<string | null>(null);
  const [snapshotFlash, setSnapshotFlash] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const recording = useRecording({ canvasRef });
  const stopRecording = recording.stop;

  const handleIntensityChange = useCallback((value: number) => {
    setSettings((current) => ({ ...current, intensity: value }));
  }, []);

  const handleEffectToggle = useCallback((key: EffectKey) => {
    setSettings((current) => ({ ...current, [key]: !current[key] }));
  }, []);

  const handleStop = useCallback(() => {
    endExportRef.current?.();
    stopRecording();
    webcam.stop();
    detection.reset();
    setFps(0);
  }, [stopRecording, webcam, detection]);

  const [exporting, setExporting] = useState(false);
  const endExportRef = useRef<(() => void) | null>(null);

  /** Play the file once from the start and record the glitched picture. */
  const toggleExport = useCallback(() => {
    if (endExportRef.current) return endExportRef.current();
    const video = webcam.videoRef.current;
    if (!video) return;
    let timer = 0;
    const finish = () => {
      window.clearTimeout(timer);
      video.removeEventListener("ended", finish);
      video.removeEventListener("seeked", ready);
      endExportRef.current = null;
      setExporting(false);
      stopRecording();
      video.loop = true;
      void video.play().catch(() => {});
    };
    const ready = () => {
      // Give detection time to find faces on the first frame before recording it.
      timer = window.setTimeout(() => {
        recording.start(webcam.fileAudio());
        video.addEventListener("ended", finish);
        void video.play().catch(finish);
      }, 600);
    };
    endExportRef.current = finish;
    setExporting(true);
    video.pause();
    video.loop = false;
    detection.rewind();
    video.addEventListener("seeked", ready, { once: true });
    video.currentTime = 0;
  }, [webcam, detection, recording, stopRecording]);

  const handleResolution = useCallback((width: number, height: number) => {
    setResolution(`${width} × ${height}`);
  }, []);

  const handleSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !running) return;

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `glitch-cam-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);

      setSnapshotFlash(true);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setSnapshotFlash(false), 1400);
    }, "image/png");
  }, [running]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const aiReady = detection.status === "ready";
  const showNoFace = !motionMode && running && aiReady && !detection.facePresent;

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-void text-slate-300">

      <div className="flex min-h-dvh flex-col lg:pl-[290px]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h1 className="font-title text-[26px] leading-tight text-ink">Glitch Cam</h1>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.2em] ${
                running
                  ? "border-neon-cyan/40 bg-neon-cyan/10 text-neon-cyan"
                  : webcam.status === "error"
                    ? "border-red-400/40 bg-red-400/10 text-red-300"
                    : "border-white/10 bg-white/[0.03] text-slate-500"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  running ? "animate-pulse bg-neon-cyan" : webcam.status === "error" ? "bg-red-400" : "bg-slate-600"
                }`}
              />
              {webcam.fileName ? "Video file" : running ? "Camera live" : webcam.status === "requesting" ? "Awaiting access" : "Camera standby"}
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-500">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3 w-3" aria-hidden="true">
                <path d="m5 13 4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              100% local
            </span>
          </div>
        </header>

        <main className="flex-1 p-5">
          <section className="mx-auto w-full max-w-5xl overflow-hidden rounded-lg border border-line bg-card">
            <div className="relative aspect-video w-full bg-black">
              <GlitchCanvas
                videoRef={webcam.videoRef}
                canvasRef={canvasRef}
                active={running}
                settings={settings}
                mirrored={webcam.mirrored}
                detect={detection.detect}
                getContours={detection.getContours}
                getMeshes={detection.getMeshes}
                onDepthStatus={setDepthStatus}
                onPick={detection.selectAt}
                motionMode={motionMode}
                onFpsChange={setFps}
                onResolutionChange={handleResolution}
                className={`h-full w-full object-contain transition-opacity duration-300 ${running ? "opacity-100" : "opacity-0"}`}
              />

              {running && recording.recording && (
                <div className="pointer-events-none absolute left-5 top-5 z-20 flex items-center gap-2 rounded-md border border-white/10 bg-black/55 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.22em] text-slate-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
                  rec {formatDuration(recording.seconds)}
                </div>
              )}

              {running && (
                <div className="pointer-events-none absolute right-5 top-5 z-20 rounded-md border border-white/10 bg-black/55 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-neon-cyan/90">
                  {fps} fps
                </div>
              )}

              {running && detection.status === "loading" && (
                <div className="pointer-events-none absolute left-1/2 top-5 z-20 -translate-x-1/2 rounded-full border border-neon-cyan/30 bg-black/60 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-neon-cyan/80">
                  <span className="mr-2 inline-block h-1.5 w-1.5 animate-ping rounded-full bg-neon-cyan" />
                  loading face model
                </div>
              )}

              {running && detection.status === "error" && (
                <div className="absolute bottom-5 left-1/2 z-20 w-[calc(100%-2.5rem)] max-w-sm -translate-x-1/2 rounded-lg border border-amber-400/30 bg-black/70 px-3 py-2 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-amber-300/90">
                  Face model offline. Showing plain video.
                </div>
              )}

              {showNoFace && (
                <div className="badge-flicker pointer-events-none absolute bottom-5 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/15 bg-black/60 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.22em] text-slate-300">
                  No face detected
                </div>
              )}

              {!motionMode && running && detection.facePresent && (
                <div className="pointer-events-none absolute bottom-5 left-5 z-20 hidden items-center gap-2 rounded-md border border-neon-cyan/25 bg-black/50 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-neon-cyan/80 sm:flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-neon-cyan" />
                  face locked
                </div>
              )}

              {!running && (
                <div className="absolute inset-0 z-30 flex items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgba(34,228,255,0.10),rgba(5,6,10,0.97)_62%)] p-6">
                  {webcam.status === "error" && webcam.error ? (
                    <div className="max-w-sm text-center">
                      <span className="inline-flex items-center gap-2 rounded-full border border-red-400/30 bg-red-400/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.24em] text-red-300">
                        Camera error
                      </span>
                      <h2 className="mt-4 font-mono text-lg font-bold text-white">{webcam.error.title}</h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{webcam.error.message}</p>
                      <p className="mt-2 text-xs leading-relaxed text-slate-500">{webcam.error.hint}</p>
                      <button
                        type="button"
                        onClick={() => void webcam.start()}
                        className="mt-5 inline-flex items-center gap-2 rounded-lg border border-neon-cyan/60 bg-neon-cyan/15 px-5 py-2.5 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-neon-cyan transition-all hover:bg-neon-cyan/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/60"
                      >
                        Try again
                      </button>
                      <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-600">
                        All processing happens locally in your browser.
                      </p>
                    </div>
                  ) : (
                    <div className="max-w-sm text-center">
                      <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-lg border border-neon-cyan/25 bg-neon-cyan/[0.06]">
                        <span className={`flex h-12 w-12 items-center justify-center rounded-lg bg-black/40 text-neon-cyan ${webcam.status === "requesting" ? "animate-pulse" : ""}`}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                            <path d="m22 8-6 4 6 4V8Z" />
                            <rect x="2" y="6" width="14" height="12" rx="2.5" />
                          </svg>
                        </span>
                      </div>
                      <h2 className="font-mono text-lg font-bold tracking-wide text-white">Camera is off</h2>
                      <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-slate-400">
                        Start the camera to lock the glitch onto your face. Your browser will ask for permission.
                      </p>
                      <button
                        type="button"
                        onClick={() => void webcam.start()}
                        disabled={webcam.status === "requesting"}
                        className="mt-5 inline-flex items-center gap-2 rounded-lg border border-neon-cyan/60 bg-neon-cyan/15 px-6 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-neon-cyan transition-all hover:bg-neon-cyan/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/60 disabled:cursor-wait disabled:opacity-70"
                      >
                        {webcam.status === "requesting" ? "Requesting access…" : "Start camera"}
                      </button>
                      <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-600">
                        All processing happens locally in your browser.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-white/[0.07] bg-black/25 px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="flex items-center gap-1.5">
                  <span className={`h-1.5 w-1.5 rounded-full ${running ? "bg-neon-cyan" : "bg-slate-600"}`} />
                  {running ? "signal active" : "signal idle"}
                </span>
                <span className="hidden sm:inline">face-locked glitch</span>
                <span className="hidden md:inline">{resolution ?? "no input"}</span>
              </div>
              <div className="flex items-center gap-4">
                <span className={detection.facePresent && running ? "text-neon-cyan/80" : ""}>
                  face {running && aiReady ? (detection.facePresent ? "locked" : "searching") : "—"}
                </span>
                <span>{webcam.mirrored ? "mirror on" : "mirror off"}</span>
              </div>
            </div>
          </section>

          <div className="mx-auto mt-3 flex w-full max-w-5xl flex-wrap items-center gap-2 font-mono text-[11px] uppercase">
            <label className="cursor-pointer rounded-lg border border-line px-4 py-2.5 focus-within:border-ink">
              Open video file
              <input type="file" accept="video/*" className="sr-only" disabled={exporting}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  stopRecording();
                  detection.reset();
                  void webcam.openFile(file);
                }} />
            </label>
            {webcam.fileName && (
              <>
                <button type="button" onClick={toggleExport} disabled={!recording.supported} className="rounded-lg border border-ink px-4 py-2.5 uppercase">
                  {exporting ? "Stop export" : "Export glitched video"}
                </button>
                <span className="normal-case text-slate-500">
                  {exporting ? "Exporting in real time. Keep this tab open." : webcam.fileName}
                </span>
              </>
            )}
          </div>

          <ControlPanel
            settings={settings}
            onIntensityChange={handleIntensityChange}
            onEffectToggle={handleEffectToggle}
            depthStatus={depthStatus}
            onMoshStrengthChange={(value) => setSettings((current) => ({ ...current, moshStrength: value }))}
            motionMode={motionMode}
            onMotionToggle={() => setMotionMode((value) => !value)}
            single={single}
            onSingleToggle={() => setSingle((value) => !value)}
            selected={detection.selected}
            onClearSelection={detection.clearSelection}
            onMirrorToggle={webcam.toggleMirror}
            mirrored={webcam.mirrored}
            cameraStatus={webcam.status}
            detectionStatus={detection.status}
            onStart={() => void webcam.start()}
            onStop={handleStop}
            onSnapshot={handleSnapshot}
            snapshotFlash={snapshotFlash}
            recording={recording.recording}
            recordSeconds={recording.seconds}
            canRecord={recording.supported}
            onRecordToggle={webcam.fileName ? toggleExport : recording.toggle}
            micOn={recording.micOn}
            micBlocked={recording.micBlocked}
            onMicToggle={recording.toggleMic}
            fps={fps}
            facePresent={detection.facePresent}
            resolution={resolution}
          />
        </main>

      </div>

      {/* Hidden video that feeds the canvas. */}
      <video
        ref={webcam.videoRef}
        className="pointer-events-none fixed h-px w-px opacity-0"
        playsInline
        muted
        aria-hidden="true"
      />
    </div>
  );
}
