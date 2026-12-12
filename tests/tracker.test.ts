import { describe, expect, it } from "vitest";
import { FaceTracker } from "../src/lib/tracker";

const face = (x: number, colour: number) => ({
  contour: [{ x: x - 0.1, y: 0.4 }, { x: x + 0.1, y: 0.4 }, { x, y: 0.6 }],
  signature: colour === 0 ? [1, 0] : [0, 1],
});
const centre = (c: { x: number }[]) => (c[0].x + c[1].x) / 2;

describe("FaceTracker", () => {
  it("shows one face in single mode", () => {
    const t = new FaceTracker();
    t.update([face(0.2, 0), face(0.8, 1)], 0);
    expect(t.visible(false, 0)).toHaveLength(2);
    expect(t.visible(true, 0)).toHaveLength(1);
  });

  it("stays on the chosen person after they leave and return elsewhere", () => {
    const t = new FaceTracker();
    t.update([face(0.2, 0), face(0.8, 1)], 0);
    t.selectAt(0.8, 0.5, 0);
    t.update([face(0.2, 0)], 2000);
    expect(t.visible(false, 2000)).toHaveLength(0);
    t.update([face(0.2, 0), face(0.5, 1)], 5000);
    const shown = t.visible(false, 5000);
    expect(shown).toHaveLength(1);
    expect(centre(shown[0])).toBeCloseTo(0.5);
  });
});
