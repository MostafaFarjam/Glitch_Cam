/** Shared types for Glitch Cam. */

export type EffectKey =
  | "rgbShift"
  | "scanlines"
  | "blocks"
  | "noise"
  | "staticNoise"
  | "digital"
  | "pixelSort";

export interface GlitchSettings {
  /** 0 – 100. */
  intensity: number;
  rgbShift: boolean;
  scanlines: boolean;
  blocks: boolean;
  noise: boolean;
  /** Analogue TV snow: bright monochrome grain. */
  staticNoise: boolean;
  /** Broken digital signal: black field, saturated bars, dithered blocks. */
  digital: boolean;
  /** Optional datamosh-style pixel sorting. */
  pixelSort: boolean;
}

export const DEFAULT_SETTINGS: GlitchSettings = {
  intensity: 62,
  rgbShift: true,
  scanlines: true,
  blocks: true,
  noise: true,
  staticNoise: true,
  digital: true,
  pixelSort: false,
};

/** Normalised point in video coordinates (0 – 1). */
export interface FacePoint {
  x: number;
  y: number;
}

/** Closed outline of one face, in normalised video coordinates. */
export type FaceContour = FacePoint[];

export type CameraStatus = "idle" | "requesting" | "ready" | "error";

export type CameraErrorKind =
  | "permission-denied"
  | "not-found"
  | "in-use"
  | "insecure"
  | "unsupported"
  | "unknown";

export interface CameraError {
  kind: CameraErrorKind;
  title: string;
  message: string;
  hint: string;
}

export type DetectionStatus = "idle" | "loading" | "ready" | "error";
