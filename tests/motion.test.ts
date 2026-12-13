import { describe, expect, it } from "vitest";
import { MotionMask } from "../src/lib/motion";

describe("MotionMask", () => {
  it("marks only what changed", () => {
    const motion = new MotionMask();
    const still = new Uint8ClampedArray(20 * 20 * 4);
    const mask = new Uint8ClampedArray(still.length);
    expect(motion.update(still, mask, 20, 20)).toBeNull();
    expect(motion.update(still, mask, 20, 20)).toBeNull();
    const next = still.slice();
    next.fill(255, (10 * 20 + 10) * 4, (10 * 20 + 11) * 4);
    expect(motion.update(next, mask, 20, 20)).toEqual({ x: 8, y: 8, width: 5, height: 5 });
    expect(mask[3]).toBe(0);
    expect(mask[(10 * 20 + 10) * 4 + 3]).toBe(255);
  });
});
