import { useCallback, useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { matchContours } from "../lib/contours";
import type { DetectionStatus, FaceContour, FacePoint } from "../types";

/** Served from public/ so no CDN request is needed at runtime. */
const WASM_BASE = `${import.meta.env.BASE_URL}mediapipe`;
const MODEL_URL = `${import.meta.env.BASE_URL}models/face_landmarker.task`;

/** How many faces the model may find at once. */
const MAX_FACES = 4;

const LOST_FACE_GRACE_MS = 320;
const MISSING_CONTOUR_TIMEOUT_MS = 700;

/** MediaPipe face-oval landmark ring: jaw, cheeks, forehead. */
const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
  148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;

interface UseFaceDetectionOptions {
  enabled: boolean;
  /** 0 – 1, higher follows faster. */
  smoothing?: number;
}

export interface FaceDetectionApi {
  status: DetectionStatus;
  error: string | null;
  facePresent: boolean;
  detect: (video: HTMLVideoElement, timestampMs: number) => FaceContour[] | null;
  getContours: () => FaceContour[] | null;
  reset: () => void;
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

function mixContour(previous: FacePoint[], next: FacePoint[], alpha: number): FacePoint[] {
  if (previous.length !== next.length) return next;
  return next.map((point, index) => ({
    x: previous[index].x + (point.x - previous[index].x) * alpha,
    y: previous[index].y + (point.y - previous[index].y) * alpha,
  }));
}

/**
 * Keep every face tied to the nearest face of the last frame, so smoothing never
 * blends two different people into one outline when the detector order changes.
 */
function smoothFaces(previous: FaceContour[] | null, next: FaceContour[], alpha: number): FaceContour[] {
  const matches = matchContours(previous, next);
  return next.map((face, index) => {
    const old = matches[index];
    return old ? mixContour(old, face, alpha) : face;
  });
}

function landmarksToContour(landmarks: ReadonlyArray<{ x: number; y: number }>): FaceContour | null {
  const contour: FacePoint[] = [];
  for (const index of FACE_OVAL_INDICES) {
    const landmark = landmarks[index];
    if (!landmark) return null;
    contour.push({ x: clamp01(landmark.x), y: clamp01(landmark.y) });
  }
  return contour;
}

export function useFaceDetection({ enabled, smoothing = 0.72 }: UseFaceDetectionOptions): FaceDetectionApi {
  const [status, setStatus] = useState<DetectionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [facePresent, setFacePresent] = useState(false);

  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const contoursRef = useRef<FaceContour[] | null>(null);
  const presentRef = useRef(false);
  const lastSeenAtRef = useRef(0);
  const lastTimestampRef = useRef(0);
  const mountedRef = useRef(true);
  /** Invalidates in-flight model loads (React StrictMode mounts effects twice). */
  const loadEpochRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadLandmarker = useCallback(async () => {
    if (landmarkerRef.current) return;
    const epoch = ++loadEpochRef.current;

    setStatus("loading");
    setError(null);

    try {
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
      const options = {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" as const },
        runningMode: "VIDEO" as const,
        numFaces: MAX_FACES,
        minFaceDetectionConfidence: 0.4,
        minFacePresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      };

      let landmarker: FaceLandmarker;
      try {
        landmarker = await FaceLandmarker.createFromOptions(fileset, options);
      } catch {
        // Some GPUs / drivers reject the GPU delegate; fall back to CPU.
        landmarker = await FaceLandmarker.createFromOptions(fileset, {
          ...options,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        });
      }

      if (!mountedRef.current || epoch !== loadEpochRef.current) {
        landmarker.close();
        return;
      }

      landmarkerRef.current = landmarker;
      setStatus("ready");
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : "The face model could not be loaded.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void loadLandmarker();
  }, [enabled, loadLandmarker]);

  // Release the MediaPipe graph on unmount.
  useEffect(() => {
    return () => {
      loadEpochRef.current += 1;
      const landmarker = landmarkerRef.current;
      landmarkerRef.current = null;
      try {
        landmarker?.close();
      } catch {
        // Already closed.
      }
    };
  }, []);

  const reset = useCallback(() => {
    contoursRef.current = null;
    presentRef.current = false;
    lastSeenAtRef.current = 0;
    lastTimestampRef.current = 0;
    setFacePresent(false);
  }, []);

  const detect = useCallback(
    (video: HTMLVideoElement, timestampMs: number): FaceContour[] | null => {
      const landmarker = landmarkerRef.current;
      if (!landmarker || video.readyState < 2 || !video.videoWidth) return contoursRef.current;

      // MediaPipe needs strictly increasing timestamps in VIDEO mode.
      const timestamp = Math.max(Math.floor(timestampMs), lastTimestampRef.current + 1);
      lastTimestampRef.current = timestamp;

      let result;
      try {
        result = landmarker.detectForVideo(video, timestamp);
      } catch {
        return contoursRef.current;
      }

      const now = performance.now();
      const next: FaceContour[] = [];
      for (const landmarks of result.faceLandmarks ?? []) {
        const contour = landmarksToContour(landmarks);
        if (contour) next.push(contour);
      }

      if (next.length === 0) {
        if (contoursRef.current && now - lastSeenAtRef.current > MISSING_CONTOUR_TIMEOUT_MS) {
          contoursRef.current = null;
        }
        if (presentRef.current && now - lastSeenAtRef.current > LOST_FACE_GRACE_MS) {
          presentRef.current = false;
          setFacePresent(false);
        }
        return contoursRef.current;
      }

      lastSeenAtRef.current = now;
      contoursRef.current = smoothFaces(contoursRef.current, next, smoothing);

      if (!presentRef.current) {
        presentRef.current = true;
        setFacePresent(true);
      }

      return contoursRef.current;
    },
    [smoothing],
  );

  const getContours = useCallback(() => contoursRef.current, []);

  return { status, error, facePresent, detect, getContours, reset };
}
