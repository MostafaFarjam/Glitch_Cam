import { describe, expect, it } from "vitest";
import { matchContours } from "../src/lib/contours";
import { formatDuration } from "../src/lib/format";
import { applyRgbShift, toPixelRegion } from "../src/lib/glitchEffects";
import { withWebmDuration } from "../src/lib/webmDuration";

const face = (x: number, y: number) => [{ x, y }];

describe("formatDuration", () => {
  it("formats m:ss and clamps negatives", () => {
    expect(formatDuration(65.9)).toBe("1:05");
    expect(formatDuration(-3)).toBe("0:00");
  });
});

describe("matchContours", () => {
  it("keeps identities when the detector reorders faces", () => {
    const a = face(0.2, 0.5);
    const b = face(0.8, 0.5);
    expect(matchContours([a, b], [face(0.79, 0.5), face(0.21, 0.5)])).toEqual([b, a]);
  });

  it("does not match a face that is too far away", () => {
    expect(matchContours([face(0, 0)], [face(1, 1)])).toEqual([null]);
  });
});

describe("glitch effects", () => {
  it("keeps regions inside the canvas", () => {
    expect(toPixelRegion({ x: -10, y: -10, width: 500, height: 500 }, 100, 80)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
  });

  it("shifts red and blue in opposite directions", () => {
    const src = new Uint8ClampedArray([10, 11, 12, 255, 20, 21, 22, 255, 30, 31, 32, 255]);
    const out = new Uint8ClampedArray(src);
    applyRgbShift(src, out, 3, 1, 1);
    expect(Array.from(out.slice(4, 7))).toEqual([30, 21, 12]);
  });
});

describe("withWebmDuration", () => {
  it("returns unrecognised input unchanged", () => {
    const input = new Uint8Array([1, 2, 3, 4]);
    expect(withWebmDuration(input.buffer, 1000)).toEqual(input);
  });

  it("adds a Duration element to the Info block", () => {
    const input = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x80, // empty EBML header
      0x18, 0x53, 0x80, 0x67, 0xff, // Segment of unknown size
      0x15, 0x49, 0xa9, 0x66, 0x80, // empty Info
    ]);
    const out = withWebmDuration(input.buffer, 1500);
    expect(out.length).toBe(input.length + 11);
    expect(new DataView(out.buffer).getFloat64(out.length - 8)).toBe(1500);
  });
});
