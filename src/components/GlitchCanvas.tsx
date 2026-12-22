import { useEffect, useRef } from "react";
import type { PointerEvent, RefObject } from "react";
import { matchContours } from "../lib/contours";
import { drawDepthMesh, type DepthMesh } from "../lib/depthMesh";
import { DepthEstimator } from "../lib/depthEstimator";
import { Datamosh } from "../lib/datamosh";
import { MotionMask } from "../lib/motion";
import { applyGlitch } from "../lib/glitchEffects";
import type { FaceContour, FacePoint, GlitchSettings } from "../types";

interface GlitchCanvasProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  active: boolean;
  settings: GlitchSettings;
  mirrored: boolean;
  /** Glitch everything that moves instead of faces. */
  motionMode: boolean;
  detect: (video: HTMLVideoElement, timestampMs: number) => void;
  getContours: () => FaceContour[];
  getMeshes: () => DepthMesh[];
  onDepthStatus: (status: "idle" | "loading" | "ready" | "error") => void;
  onPick: (x: number, y: number) => void;
  onFpsChange: (fps: number) => void;
  onResolutionChange: (width: number, height: number) => void;
  className?: string;
}

const MAX_WIDTH = 1280;
/** Per-frame easing toward the detected contour, so the mask glides instead of snapping. */
const CONTOUR_EASE_MS = 40;
/** Slight outward offset so hair and jaw edges are covered. */
const MASK_EXPAND = 1.07;

/**
 * Outward fade at the mask edge: [stroke width, alpha] pairs.
 * The strokes overlap near the contour and thin out further away, so the face
 * effect melts into the untouched frame instead of showing a hard silhouette.
 */
const FEATHER_STEPS: ReadonlyArray<readonly [number, number]> = [
  [8, 0.36],
  [16, 0.3],
  [26, 0.26],
  [38, 0.22],
  [52, 0.16],
];
/** Room around the mask so the whole fade fits inside the effect region. */
const FEATHER_PAD = 30;

interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FaceMask {
  contours: FaceContour[];
  region: Region;
}

/**
 * Add a smooth closed subpath through the face-oval points (quadratic midpoints).
 * The caller owns the path, so this must not call beginPath().
 */
function traceContour(ctx: CanvasRenderingContext2D, points: readonly FacePoint[]): void {
  if (points.length < 3) return;
  const first = points[0];
  const last = points[points.length - 1];

  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  for (let index = 0; index < points.length; index++) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    ctx.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
  }
  ctx.closePath();
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Map one normalised contour to canvas pixels (with mirror) and expand it a little. */
function expandContour(
  contour: readonly FacePoint[],
  width: number,
  height: number,
  mirrored: boolean,
): FacePoint[] | null {
  const count = contour.length;
  if (count < 8) return null;

  let centerX = 0;
  let centerY = 0;
  for (const point of contour) {
    centerX += point.x;
    centerY += point.y;
  }
  centerX /= count;
  centerY /= count;

  const points: FacePoint[] = [];
  for (let index = 0; index < count; index++) {
    const point = contour[index];
    // Small fixed irregularity per point, so the outline never reads as a clean ellipse.
    const wobble = 1 + 0.035 * Math.sin(index * 2.7) + 0.022 * Math.sin(index * 1.3 + 1.7);
    const radius = MASK_EXPAND * wobble;
    const expandedX = clamp01(centerX + (point.x - centerX) * radius);
    const expandedY = clamp01(centerY + (point.y - centerY) * radius);
    points.push({ x: (mirrored ? 1 - expandedX : expandedX) * width, y: expandedY * height });
  }
  return points;
}

/** Build one effect region that holds every visible face, so the glitch runs once per frame. */
function buildMask(
  contours: readonly FaceContour[],
  width: number,
  height: number,
  mirrored: boolean,
): FaceMask | null {
  const expanded: FaceContour[] = [];
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (const contour of contours) {
    const points = expandContour(contour, width, height, mirrored);
    if (!points) continue;
    expanded.push(points);

    for (const point of points) {
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
  }

  if (expanded.length === 0) return null;

  const left = Math.max(0, Math.floor(minX - FEATHER_PAD));
  const top = Math.max(0, Math.floor(minY - FEATHER_PAD));
  const right = Math.min(width, Math.ceil(maxX + FEATHER_PAD));
  const bottom = Math.min(height, Math.ceil(maxY + FEATHER_PAD));

  if (right - left < 2 || bottom - top < 2) return null;

  return { contours: expanded, region: { x: left, y: top, width: right - left, height: bottom - top } };
}

/** Ease every contour toward its partner of the last frame, so faces glide instead of jumping. */
function easeContours(
  previous: FaceContour[] | null,
  next: FaceContour[],
  ease: number,
): FaceContour[] {
  const matches = matchContours(previous, next);
  return next.map((contour, index) => {
    const old = matches[index];
    if (!old || old.length !== contour.length) return contour.map((point) => ({ ...point }));
    return contour.map((point, pointIndex) => ({
      x: old[pointIndex].x + (point.x - old[pointIndex].x) * ease,
      y: old[pointIndex].y + (point.y - old[pointIndex].y) * ease,
    }));
  });
}

/** Paint every face shape into a small alpha mask, with a soft outward fade. */
function paintMask(
  maskCtx: CanvasRenderingContext2D,
  contours: readonly FaceContour[],
  region: Region,
): void {
  maskCtx.setTransform(1, 0, 0, 1, 0, 0);
  maskCtx.clearRect(0, 0, region.width, region.height);
  maskCtx.translate(-region.x, -region.y);

  maskCtx.fillStyle = "#ffffff";
  maskCtx.strokeStyle = "#ffffff";
  maskCtx.lineJoin = "round";
  maskCtx.lineCap = "round";

  for (const contour of contours) {
    maskCtx.beginPath();
    traceContour(maskCtx, contour);
    // Each face needs a solid fill; the feather alpha of the last face must not leak here.
    maskCtx.globalAlpha = 1;
    maskCtx.fill();

    for (const [lineWidth, alpha] of FEATHER_STEPS) {
      maskCtx.globalAlpha = alpha;
      maskCtx.lineWidth = lineWidth;
      maskCtx.stroke();
    }
  }

  maskCtx.globalAlpha = 1;
  maskCtx.setTransform(1, 0, 0, 1, 0, 0);
}

export default function GlitchCanvas({
  videoRef,
  canvasRef,
  active,
  settings,
  mirrored,
  motionMode,
  detect,
  getContours,
  getMeshes,
  onDepthStatus,
  onPick,
  onFpsChange,
  onResolutionChange,
  className,
}: GlitchCanvasProps) {
  // Live values for the render loop without restarting it on every UI change.
  const settingsRef = useRef(settings);
  const mirroredRef = useRef(mirrored);
  const motionRef = useRef(motionMode);

  useEffect(() => {
    settingsRef.current = settings;
    mirroredRef.current = mirrored;
    motionRef.current = motionMode;
  });

  useEffect(() => {
    if (!active) return;

    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    // Every frame reads pixels back for the effects, so keep the canvas CPU-backed.
    const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    if (!ctx) return;

    // The glitch is built on its own layer, then blended through a soft face mask.
    const layer = document.createElement("canvas");
    const layerCtx = layer.getContext("2d", { alpha: true, willReadFrequently: true });
    const maskCanvas = document.createElement("canvas");
    const maskCtx = maskCanvas.getContext("2d", { alpha: true });
    if (!layerCtx || !maskCtx) return;

    const engine = new Datamosh();
    const motion = new MotionMask();
    let depth: DepthEstimator | null = null;
    let depthLoading = false;
    const small = document.createElement("canvas");
    const smallCtx = small.getContext("2d", { willReadFrequently: true });
    let frameId = 0;
    let previousFrameAt = performance.now();
    let lastDetectAt = 0;
    let detectEveryMs = 1000 / 22;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let displayContours: FaceContour[] | null = null;
    let lastReportedSize = "";

    const render = (now: number) => {
      frameId = requestAnimationFrame(render);

      const dt = Math.min(Math.max(now - previousFrameAt, 0), 120);
      previousFrameAt = now;

      const videoWidth = video.videoWidth;
      const videoHeight = video.videoHeight;
      if (!videoWidth || !videoHeight || videoWidth < 16 || videoHeight < 16 || video.readyState < 2) {
        return;
      }

      // Downscale very large camera frames; the canvas is the processing surface.
      const scale = Math.min(1, MAX_WIDTH / videoWidth);
      const targetWidth = Math.max(2, Math.round((videoWidth * scale) / 2) * 2);
      const targetHeight = Math.max(2, Math.round((videoHeight * scale) / 2) * 2);

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const size = `${targetWidth}x${targetHeight}`;
        if (size !== lastReportedSize) {
          lastReportedSize = size;
          onResolutionChange(targetWidth, targetHeight);
        }
      }

      const width = canvas.width;
      const height = canvas.height;
      const isMirrored = mirroredRef.current;

      // Throttled face detection. Runs less often when the frame rate drops.
      if (now - lastDetectAt >= detectEveryMs) {
        detect(video, now);
        lastDetectAt = now;
      }

      // Frame-rate adaptive tracking cadence.
      fpsFrames += 1;
      const fpsElapsed = now - fpsWindowStart;
      if (fpsElapsed >= 500) {
        const fps = (fpsFrames * 1000) / fpsElapsed;
        onFpsChange(Math.round(fps));
        if (fps < 24) detectEveryMs = 1000 / 12;
        else if (fps < 40) detectEveryMs = 1000 / 18;
        else detectEveryMs = 1000 / 26;
        fpsFrames = 0;
        fpsWindowStart = now;
      }

      const moving = motionRef.current;
      if (!moving) motion.reset();
      const targetContours = moving ? null : getContours();
      displayContours = targetContours
        ? easeContours(displayContours, targetContours, 1 - Math.exp(-dt / CONTOUR_EASE_MS))
        : null;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (isMirrored) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, width, height);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      // Whole-image depth map: the face glitches below then work on the depth picture.
      if (settingsRef.current.depthFull) {
        if (!depth && !depthLoading) {
          depthLoading = true;
          onDepthStatus("loading");
          DepthEstimator.create().then(
            (created) => { depth = created; onDepthStatus("ready"); },
            () => { onDepthStatus("error"); },
          );
        }
        if (depth) {
          depth.colour = settingsRef.current.depthColour;
          void depth.run(canvas).catch(() => { depth = null; onDepthStatus("error"); });
          if (depth?.ready) {
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(depth.canvas, 0, 0, width, height);
          }
        }
      }

      if (moving) {
        if (!smallCtx) return;
        const sw = 160, sh = Math.max(2, Math.round((160 * height) / width));
        if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
        smallCtx.drawImage(canvas, 0, 0, sw, sh);
        const pixels = smallCtx.getImageData(0, 0, sw, sh);
        const shape = smallCtx.createImageData(sw, sh);
        const box = motion.update(pixels.data, shape.data, sw, sh);
        if (!box || settingsRef.current.intensity <= 0) return;
        smallCtx.putImageData(shape, 0, 0);

        const scaleX = width / sw, scaleY = height / sh;
        const x = Math.floor(box.x * scaleX), y = Math.floor(box.y * scaleY);
        const w = Math.min(width - x, Math.ceil(box.width * scaleX)), h = Math.min(height - y, Math.ceil(box.height * scaleY));
        if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; }
        layerCtx.globalCompositeOperation = "source-over";
        layerCtx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
        applyGlitch(layerCtx, { x: 0, y: 0, width: w, height: h }, settingsRef.current, now, { engine, x, y, width, height });
        layerCtx.globalCompositeOperation = "destination-in";
        layerCtx.drawImage(small, box.x, box.y, box.width, box.height, 0, 0, w, h);
        layerCtx.globalCompositeOperation = "source-over";
        ctx.drawImage(layer, x, y);
        return;
      }

      const mask = displayContours ? buildMask(displayContours, width, height, isMirrored) : null;
      if (!mask) return;

      const { region, contours } = mask;

      if (layer.width !== region.width || layer.height !== region.height) {
        layer.width = region.width;
        layer.height = region.height;
      } else {
        layerCtx.setTransform(1, 0, 0, 1, 0, 0);
      }
      if (maskCanvas.width !== region.width || maskCanvas.height !== region.height) {
        maskCanvas.width = region.width;
        maskCanvas.height = region.height;
      }

      // Glitch only the cropped region; the main canvas keeps the clean frame.
      layerCtx.globalCompositeOperation = "source-over";
      layerCtx.globalAlpha = 1;
      layerCtx.drawImage(
        canvas,
        region.x,
        region.y,
        region.width,
        region.height,
        0,
        0,
        region.width,
        region.height,
      );

      if (settingsRef.current.depthMap) {
        // Replace the face with its depth map; the other effects then glitch the depth map.
        layerCtx.fillStyle = "rgb(12,12,12)";
        layerCtx.fillRect(0, 0, region.width, region.height);
        for (const mesh of getMeshes()) drawDepthMesh(layerCtx, mesh, region.x, region.y, width, height, isMirrored);
      }

      applyGlitch(
        layerCtx,
        { x: 0, y: 0, width: region.width, height: region.height },
        settingsRef.current,
        now,
        { engine, x: region.x, y: region.y, width, height },
      );

      // Soft face masks: opaque on each face, fading out past the jaw and hairline.
      paintMask(maskCtx, contours, region);
      layerCtx.globalCompositeOperation = "destination-in";
      layerCtx.drawImage(maskCanvas, 0, 0);
      layerCtx.globalCompositeOperation = "source-over";

      ctx.drawImage(layer, region.x, region.y);
    };

    frameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frameId);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    };
  }, [active, canvasRef, videoRef, detect, getContours, getMeshes, onDepthStatus, onFpsChange, onResolutionChange]);

  /** Turn a tap on the letterboxed, maybe mirrored preview into video coordinates. */
  const handlePointer = (event: PointerEvent<HTMLCanvasElement>) => {
    const el = event.currentTarget, box = el.getBoundingClientRect();
    const scale = Math.min(box.width / el.width, box.height / el.height);
    const x = (event.clientX - box.left - (box.width - el.width * scale) / 2) / (el.width * scale);
    const y = (event.clientY - box.top - (box.height - el.height * scale) / 2) / (el.height * scale);
    onPick(mirrored ? 1 - x : x, y);
  };

  return (
    <canvas ref={canvasRef} onPointerDown={handlePointer} className={`cursor-pointer ${className ?? ""}`} aria-label="Glitched camera preview. Tap a face to lock onto it." />
  );
}
