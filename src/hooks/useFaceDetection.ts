import { useCallback, useEffect, useRef, useState } from "react";
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import type { DepthMesh } from "../lib/depthMesh";
import { FaceTracker, type Detection } from "../lib/tracker";
import type { DetectionStatus, FaceContour, FacePoint } from "../types";

/** Served from public/ so no CDN request is needed at runtime. */
const WASM_BASE = `${import.meta.env.BASE_URL}mediapipe`;
const MODEL_URL = `${import.meta.env.BASE_URL}models/face_landmarker.task`;

/** How many faces the model may find at once. */
const MAX_FACES = 4;


/** MediaPipe face-oval landmark ring: jaw, cheeks, forehead. */
const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
  148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;

interface UseFaceDetectionOptions {
  enabled: boolean;
  /** Glitch only one face. */
  single: boolean;
}

export interface FaceDetectionApi {
  status: DetectionStatus;
  error: string | null;
  facePresent: boolean;
  detect: (video: HTMLVideoElement, timestampMs: number) => void;
  getContours: () => FaceContour[];
  getMeshes: () => DepthMesh[];
  selected: boolean;
  selectAt: (x: number, y: number) => void;
  clearSelection: () => void;
  rewind: () => void;
  reset: () => void;
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

const sampler = document.createElement("canvas");
sampler.width = sampler.height = 24;

/** Coarse colour histogram of hair, face and upper clothing, used to recognise a returning face. */
function signatureOf(video: HTMLVideoElement, contour: FaceContour): number[] {
  const bins = new Array<number>(64).fill(0);
  const ctx = sampler.getContext("2d", { willReadFrequently: true });
  if (!ctx) return bins;
  const xs = contour.map((p) => p.x * video.videoWidth), ys = contour.map((p) => p.y * video.videoHeight);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  ctx.drawImage(video, x, y - h * 0.2, Math.max(w, 1), Math.max(h * 1.9, 1), 0, 0, 24, 24);
  const d = ctx.getImageData(0, 0, 24, 24).data;
  for (let i = 0; i < d.length; i += 4) bins[(d[i] >> 6) * 16 + (d[i + 1] >> 6) * 4 + (d[i + 2] >> 6)] += 1 / 576;
  return bins;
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

export function useFaceDetection({ enabled, single }: UseFaceDetectionOptions): FaceDetectionApi {
  const [status, setStatus] = useState<DetectionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [facePresent, setFacePresent] = useState(false);

  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const trackerRef = useRef(new FaceTracker());
  const [selected, setSelected] = useState(false);
  const singleRef = useRef(single);
  singleRef.current = single;
  const presentRef = useRef(false);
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
        minFaceDetectionConfidence: 0.35,
        minFacePresenceConfidence: 0.35,
        minTrackingConfidence: 0.35,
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
    trackerRef.current.reset();
    setSelected(false);
    presentRef.current = false;
    lastTimestampRef.current = 0;
    setFacePresent(false);
  }, []);

  const detect = useCallback(
    (video: HTMLVideoElement, timestampMs: number): void => {
      const landmarker = landmarkerRef.current;
      if (!landmarker || video.readyState < 2 || !video.videoWidth) return;

      // MediaPipe needs strictly increasing timestamps in VIDEO mode.
      const timestamp = Math.max(Math.floor(timestampMs), lastTimestampRef.current + 1);
      lastTimestampRef.current = timestamp;

      let result;
      try {
        result = landmarker.detectForVideo(video, timestamp);
      } catch {
        return;
      }

      const now = performance.now();
      const found: Detection[] = [];
      for (const landmarks of result.faceLandmarks ?? []) {
        const contour = landmarksToContour(landmarks);
        if (!contour) continue;
        const mesh = new Float32Array(landmarks.length * 3);
        landmarks.forEach((l, k) => mesh.set([l.x, l.y, l.z], k * 3));
        found.push({ contour, signature: signatureOf(video, contour), mesh });
      }
      trackerRef.current.update(found, now);

      const present = trackerRef.current.visible(singleRef.current, now).length > 0;
      if (present !== presentRef.current) {
        presentRef.current = present;
        setFacePresent(present);
      }
    },
    [],
  );

  const getContours = useCallback(() => trackerRef.current.visible(singleRef.current, performance.now()), []);

  const getMeshes = useCallback(() => trackerRef.current.meshes(singleRef.current, performance.now()), []);

  const selectAt = useCallback((x: number, y: number) => {
    setSelected(trackerRef.current.selectAt(x, y, performance.now()) !== null);
  }, []);

  const rewind = useCallback(() => trackerRef.current.rewind(), []);

  const clearSelection = useCallback(() => {
    trackerRef.current.selected = null;
    setSelected(false);
  }, []);

  return { status, error, facePresent, detect, getContours, getMeshes, reset, selected, selectAt, clearSelection, rewind };
}
