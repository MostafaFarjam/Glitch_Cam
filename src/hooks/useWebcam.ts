import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { CameraError, CameraErrorKind, CameraStatus } from "../types";

function describeError(err: unknown): CameraError {
  const name = err instanceof DOMException ? err.name : "";
  let kind: CameraErrorKind = "unknown";

  if (name === "NotAllowedError" || name === "SecurityError") kind = "permission-denied";
  else if (name === "NotFoundError" || name === "OverconstrainedError") kind = "not-found";
  else if (name === "NotReadableError" || name === "AbortError") kind = "in-use";

  switch (kind) {
    case "permission-denied":
      return {
        kind,
        title: "Camera access blocked",
        message: "The browser did not allow this page to use your camera.",
        hint: "Click the camera icon in the address bar, allow access, then start again.",
      };
    case "not-found":
      return {
        kind,
        title: "No camera found",
        message: "This device has no camera that the browser can use.",
        hint: "Connect a webcam and reload the page.",
      };
    case "in-use":
      return {
        kind,
        title: "Camera is busy",
        message: "Another app or tab is using the camera.",
        hint: "Close the other app or tab, then start the camera again.",
      };
    default:
      return {
        kind,
        title: "Camera failed to start",
        message: err instanceof Error && err.message ? err.message : "An unknown error occurred.",
        hint: "Check the camera, then try again.",
      };
  }
}

export interface WebcamApi {
  videoRef: RefObject<HTMLVideoElement | null>;
  status: CameraStatus;
  error: CameraError | null;
  mirrored: boolean;
  start: () => Promise<void>;
  stop: () => void;
  toggleMirror: () => void;
}

export function useWebcam(): WebcamApi {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [error, setError] = useState<CameraError | null>(null);
  const [mirrored, setMirrored] = useState(true);
  /** Invalidates a start request when the user stops or leaves before it resolves. */
  const requestIdRef = useRef(0);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
  }, []);

  const start = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    if (!window.isSecureContext) {
      setError({
        kind: "insecure",
        title: "Secure connection required",
        message: "Browsers only allow camera access on HTTPS or localhost.",
        hint: "Open the app on http://localhost or over HTTPS.",
      });
      setStatus("error");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError({
        kind: "unsupported",
        title: "Camera API not available",
        message: "This browser does not support camera capture.",
        hint: "Use a recent version of Chrome or Edge.",
      });
      setStatus("error");
      return;
    }

    const requestId = ++requestIdRef.current;
    setStatus("requesting");
    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      });

      // The user pressed stop (or left) while the browser was asking for permission.
      if (requestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      if (requestId !== requestIdRef.current) {
        releaseStream();
        return;
      }

      setStatus("ready");
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      releaseStream();
      setError(describeError(err));
      setStatus("error");
    }
  }, [releaseStream]);

  const stop = useCallback(() => {
    requestIdRef.current += 1;
    releaseStream();
    setStatus("idle");
    setError(null);
  }, [releaseStream]);

  const toggleMirror = useCallback(() => setMirrored((value) => !value), []);

  // Stop the stream when the component unmounts so the camera light turns off.
  useEffect(
    () => () => {
      requestIdRef.current += 1;
      releaseStream();
    },
    [releaseStream],
  );

  return { videoRef, status, error, mirrored, start, stop, toggleMirror };
}
