import type { Region } from "./glitchEffects";

/** Finds what moved between frames, on a small copy of the picture. */
export class MotionMask {
  private previous: Uint8ClampedArray | null = null;
  private heat = new Float32Array(0);

  reset() { this.previous = null; }

  /** Writes a white mask into `mask` (RGBA) and returns the box around the motion. */
  update(frame: Uint8ClampedArray, mask: Uint8ClampedArray, width: number, height: number): Region | null {
    const previous = this.previous?.length === frame.length ? this.previous : null;
    this.previous = new Uint8ClampedArray(frame);
    if (!previous || this.heat.length !== width * height) this.heat = new Float32Array(width * height);
    mask.fill(0);
    if (!previous) return null;

    for (let p = 0, i = 0; p < width * height; p++, i += 4) {
      const diff = Math.abs(frame[i] - previous[i]) + Math.abs(frame[i + 1] - previous[i + 1]) + Math.abs(frame[i + 2] - previous[i + 2]);
      // Above sensor noise counts as motion; it fades out over a few frames.
      this.heat[p] = diff > 60 ? 1 : this.heat[p] * 0.8;
    }

    let left = width, top = height, right = 0, bottom = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (this.heat[y * width + x] < 0.3) continue;
        // Grow by two cells so edges of moving things are covered.
        for (let ny = Math.max(0, y - 2); ny <= Math.min(height - 1, y + 2); ny++) {
          for (let nx = Math.max(0, x - 2); nx <= Math.min(width - 1, x + 2); nx++) mask.fill(255, (ny * width + nx) * 4, (ny * width + nx) * 4 + 4);
        }
        left = Math.min(left, x - 2); right = Math.max(right, x + 3);
        top = Math.min(top, y - 2); bottom = Math.max(bottom, y + 3);
      }
    }
    if (right <= left) return null;
    left = Math.max(0, left); top = Math.max(0, top);
    return { x: left, y: top, width: Math.min(width, right) - left, height: Math.min(height, bottom) - top };
  }
}
