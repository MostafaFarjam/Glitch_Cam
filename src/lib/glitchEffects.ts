import type { GlitchSettings } from "../types";

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

/** Small seeded PRNG so effect shapes stay stable for a few frames instead of strobing. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Snap a float region to whole pixels and keep it inside the canvas. */
export function toPixelRegion(region: Region, canvasWidth: number, canvasHeight: number): Region | null {
  if (canvasWidth < 2 || canvasHeight < 2) return null;
  if (region.width < 1 || region.height < 1) return null;

  const x = Math.floor(clamp(region.x, 0, canvasWidth - 1));
  const y = Math.floor(clamp(region.y, 0, canvasHeight - 1));
  const right = Math.ceil(clamp(region.x + region.width, x + 1, canvasWidth));
  const bottom = Math.ceil(clamp(region.y + region.height, y + 1, canvasHeight));
  const width = right - x;
  const height = bottom - y;

  if (width < 2 || height < 2) return null;
  return { x, y, width, height };
}

/** Chromatic aberration: red and blue channels slide in opposite directions. */
export function applyRgbShift(
  src: Uint8ClampedArray,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  shiftPx: number,
): void {
  const amount = Math.max(1, Math.round(shiftPx));
  const last = width - 1;

  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      const right = row + clamp(x + amount, 0, last) * 4;
      const left = row + clamp(x - amount, 0, last) * 4;
      data[i] = src[right];
      data[i + 1] = src[i + 1];
      data[i + 2] = src[left + 2];
    }
  }
}

/** Monochrome sensor grain. */
export function applyNoise(data: Uint8ClampedArray, width: number, height: number, intensity: number): void {
  const strength = 68 * intensity;
  const pixels = width * height;

  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    const grain = (Math.random() - 0.5) * strength;
    data[i] += grain;
    data[i + 1] += grain;
    data[i + 2] += grain;
  }
}

/** Random horizontal slices are copied sideways from the untouched frame. */
export function applyBlockDisplacement(
  src: Uint8ClampedArray,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  timeMs: number,
): void {
  const rng = mulberry32(Math.floor(timeMs / 90) + 0x9e3779b9);
  const bands = 3 + Math.round(intensity * 4);
  const maxShift = Math.round(width * (0.03 + 0.16 * intensity));

  for (let band = 0; band < bands; band++) {
    const bandHeight = Math.max(2, Math.round(height * (0.02 + rng() * 0.12)));
    const top = Math.floor(rng() * Math.max(1, height - bandHeight));
    const shift = Math.round((rng() * 2 - 1) * maxShift);
    if (shift === 0) continue;

    const bottom = Math.min(height, top + bandHeight);
    for (let y = top; y < bottom; y++) {
      const row = y * width * 4;
      for (let x = 0; x < width; x++) {
        const from = row + clamp(x - shift, 0, width - 1) * 4;
        const to = row + x * 4;
        data[to] = src[from];
        data[to + 1] = src[from + 1];
        data[to + 2] = src[from + 2];
      }
    }
  }

  // Thin tear lines for extra digital damage.
  const tears = Math.round(intensity * 6);
  for (let t = 0; t < tears; t++) {
    const y = Math.floor(rng() * height);
    const shift = Math.round((rng() * 2 - 1) * width * 0.45);
    if (shift === 0) continue;
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const from = row + clamp(x - shift, 0, width - 1) * 4;
      const to = row + x * 4;
      data[to] = src[from];
      data[to + 1] = src[from + 1];
      data[to + 2] = src[from + 2];
    }
  }
}

/** Datamosh look: sort pixel runs inside narrow bands by luminance. */
export function applyPixelSort(
  src: Uint8ClampedArray,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  timeMs: number,
): void {
  if (width < 8) return;
  const rng = mulberry32(Math.floor(timeMs / 140) + 0x85ebca6b);
  const bands = 2 + Math.round(intensity * 2);
  const luma = new Float32Array(width);
  const order = new Array<number>(width);

  for (let band = 0; band < bands; band++) {
    const bandHeight = Math.max(3, Math.round(height * (0.05 + rng() * 0.16)));
    const top = Math.floor(rng() * Math.max(1, height - bandHeight));
    const bottom = Math.min(height, top + bandHeight);

    for (let y = top; y < bottom; y++) {
      const row = y * width * 4;

      for (let x = 0; x < width; x++) {
        const i = row + x * 4;
        luma[x] = src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114;
        order[x] = x;
      }
      order.sort((a, b) => luma[a] - luma[b]);

      for (let x = 0; x < width; x++) {
        const from = row + order[x] * 4;
        const to = row + x * 4;
        data[to] = src[from];
        data[to + 1] = src[from + 1];
        data[to + 2] = src[from + 2];
      }
    }
  }
}

/** CRT raster plus a rolling glow band. */
export function drawScanlines(
  ctx: CanvasRenderingContext2D,
  region: Region,
  intensity: number,
  timeMs: number,
): void {
  const step = Math.max(2, Math.round(5 - intensity * 3));

  ctx.save();
  ctx.beginPath();
  ctx.rect(region.x, region.y, region.width, region.height);
  ctx.clip();

  ctx.fillStyle = `rgba(3, 7, 12, ${0.14 + 0.3 * intensity})`;
  for (let y = region.y; y < region.y + region.height; y += step) {
    ctx.fillRect(region.x, y, region.width, 1);
  }

  const bandHeight = Math.max(6, region.height * 0.12);
  const travel = region.height + bandHeight * 2;
  const bandY = region.y - bandHeight + ((timeMs * 0.16) % travel);
  const gradient = ctx.createLinearGradient(0, bandY, 0, bandY + bandHeight);
  gradient.addColorStop(0, "rgba(34, 228, 255, 0)");
  gradient.addColorStop(0.5, `rgba(170, 246, 255, ${0.08 + 0.16 * intensity})`);
  gradient.addColorStop(1, "rgba(255, 46, 151, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(region.x, bandY, region.width, bandHeight);

  ctx.restore();
}

/** Saturated colours that read as a broken digital signal. */
const SIGNAL_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 255, 255],
  [255, 0, 200],
  [0, 255, 120],
  [255, 255, 0],
  [255, 40, 40],
  [255, 255, 255],
  [130, 60, 255],
  [30, 120, 255],
];

/** Analogue TV snow: bright monochrome grain with dark dropouts. */
export function applyStaticNoise(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  timeMs: number,
): void {
  const rng = mulberry32(Math.floor(timeMs / 40) + 0x27d4eb2f);
  const speckle = 0.4 + 0.6 * intensity;
  const pixels = width * height;

  for (let p = 0; p < pixels; p++) {
    const i = p * 4;
    const base = 205 + (rng() - 0.5) * 90;
    const dropout = rng() < 0.45 ? rng() * 170 : 0;
    const value = clamp(base - dropout * speckle, 0, 255);
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
}

/**
 * Broken digital signal: a darkened field with saturated bars, dithered source
 * blocks and narrow column tears.
 */
export function applyDigitalGlitch(
  src: Uint8ClampedArray,
  data: Uint8ClampedArray,
  width: number,
  height: number,
  intensity: number,
  timeMs: number,
): void {
  const rng = mulberry32(Math.floor(timeMs / 70) + 0x1f83d9ab);

  // Kill most of the picture first, so the bright bars read on a dark field.
  // Snow from applyStaticNoise keeps a faint glow, which reads as dead air.
  const keep = 0.62 - 0.4 * intensity;
  for (let i = 0; i < data.length; i += 4) {
    data[i] *= keep;
    data[i + 1] *= keep;
    data[i + 2] *= keep;
  }

  const ditherBlock = 2 + Math.round(intensity * 3);
  const bars = Math.round(16 + intensity * 52);

  for (let bar = 0; bar < bars; bar++) {
    const barHeight = 1 + Math.round(rng() * (2 + intensity * 14));
    const top = Math.floor(rng() * height);
    const bottom = Math.min(height, top + barHeight);
    const startX = Math.floor(rng() * width);
    const endX = Math.min(width, startX + Math.max(6, Math.round((0.05 + rng() * 0.9) * width)));
    const style = rng();

    if (style < 0.4) {
      const color = SIGNAL_COLORS[Math.floor(rng() * SIGNAL_COLORS.length)];
      for (let y = top; y < bottom; y++) {
        const row = y * width * 4;
        for (let x = startX; x < endX; x++) {
          const i = row + x * 4;
          data[i] = color[0];
          data[i + 1] = color[1];
          data[i + 2] = color[2];
        }
      }
      continue;
    }

    const shift = Math.round((rng() * 2 - 1) * width * (0.05 + 0.35 * intensity));

    for (let y = top; y < bottom; y++) {
      const row = y * width * 4;
      const cell = Math.floor(y / ditherBlock);
      for (let x = startX; x < endX; x++) {
        const i = row + x * 4;
        const from = row + clamp(x + shift, 0, width - 1) * 4;
        const luma = src[from] * 0.299 + src[from + 1] * 0.587 + src[from + 2] * 0.114;

        if (style < 0.72) {
          // Hard black-and-white checkerboard, like a corrupted dither pass.
          const checker = (Math.floor(x / ditherBlock) + cell) % 2 === 0;
          const on = luma > 150 ? true : luma > 60 ? checker : false;
          const value = on ? 255 : 0;
          data[i] = value;
          data[i + 1] = value;
          data[i + 2] = value;
        } else {
          // Chromatic split of the source row.
          const blue = row + clamp(x - shift, 0, width - 1) * 4;
          data[i] = src[from];
          data[i + 1] = Math.min(255, luma * 0.85 + 30);
          data[i + 2] = src[blue + 2];
        }
      }
    }
  }

  // Narrow vertical strips, like broken column timing.
  const strips = 1 + Math.round(intensity * 3);
  for (let strip = 0; strip < strips; strip++) {
    const stripWidth = 1 + Math.round(rng() * (2 + intensity * 6));
    const left = Math.floor(rng() * width);
    const right = Math.min(width, left + stripWidth);
    const color = SIGNAL_COLORS[Math.floor(rng() * SIGNAL_COLORS.length)];

    for (let y = 0; y < height; y++) {
      if (rng() < 0.35) continue;
      const row = y * width * 4;
      for (let x = left; x < right; x++) {
        const i = row + x * 4;
        data[i] = color[0];
        data[i + 1] = color[1];
        data[i + 2] = color[2];
      }
    }
  }
}

/**
 * Apply every enabled effect inside the given region only.
 * The rest of the canvas is left untouched.
 */
export function applyGlitch(
  ctx: CanvasRenderingContext2D,
  region: Region,
  settings: GlitchSettings,
  timeMs: number,
): void {
  const intensity = clamp(settings.intensity, 0, 100) / 100;
  if (intensity <= 0) return;

  const pixelRegion = toPixelRegion(region, ctx.canvas.width, ctx.canvas.height);
  if (!pixelRegion) return;

  const needsPixels =
    settings.rgbShift ||
    settings.blocks ||
    settings.noise ||
    settings.staticNoise ||
    settings.digital ||
    settings.pixelSort;

  if (needsPixels) {
    const { x, y, width, height } = pixelRegion;
    let frame: ImageData;
    try {
      frame = ctx.getImageData(x, y, width, height);
    } catch {
      return;
    }

    const data = frame.data;
    const snapshot = new Uint8ClampedArray(data);

    if (settings.blocks) {
      applyBlockDisplacement(snapshot, data, width, height, intensity, timeMs);
    }
    if (settings.pixelSort) {
      applyPixelSort(snapshot, data, width, height, intensity, timeMs);
    }
    if (settings.rgbShift) {
      const current = new Uint8ClampedArray(data);
      applyRgbShift(current, data, width, height, 2 + intensity * 16);
    }
    if (settings.staticNoise) {
      applyStaticNoise(data, width, height, intensity, timeMs);
    }
    if (settings.digital) {
      applyDigitalGlitch(snapshot, data, width, height, intensity, timeMs);
    }
    if (settings.noise) {
      applyNoise(data, width, height, intensity);
    }

    ctx.putImageData(frame, x, y);
  }

  if (settings.scanlines) {
    drawScanlines(ctx, pixelRegion, intensity, timeMs);
  }
}
