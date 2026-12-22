/** Shared types for Glitch Cam. */

export type EffectKey =
  | "rgbShift"
  | "scanlines"
  | "blocks"
  | "noise"
  | "blackHole"
  | "datamosh"
  | "depthMap"
  | "depthFull"
  | "depthColour"
  | "pixelSort";

export interface GlitchSettings {
  /** 0 – 100. */
  intensity: number;
  rgbShift: boolean;
  scanlines: boolean;
  blocks: boolean;
  noise: boolean;
  /** Solid black; overrides the other effects. */
  blackHole: boolean;
  /** Stale face pixels dragged by motion. */
  /** Replace faces with a grey depth map. Faces only. */
  depthMap: boolean;
  datamosh: boolean;
  /** Show the whole picture as an AI depth map. */
  depthFull: boolean;
  /** Colour the depth map instead of grey. */
  depthColour: boolean;
  /** 0 – 100, strength of the datamosh alone. */
  moshStrength: number;
  /** Optional datamosh-style pixel sorting. */
  pixelSort: boolean;
}

export const DEFAULT_SETTINGS: GlitchSettings = {
  intensity: 62,
  rgbShift: true,
  scanlines: true,
  blocks: true,
  noise: true,
  blackHole: false,
  depthMap: false,
  datamosh: true,
  depthFull: false,
  depthColour: false,
  moshStrength: 50,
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
