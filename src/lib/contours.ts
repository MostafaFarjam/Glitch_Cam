import type { FaceContour, FacePoint } from "../types";

/**
 * Largest jump between two frames, in normalised units. A face further than this
 * counts as a new face, so it never inherits the outline of someone who left.
 */
const MAX_MATCH_DISTANCE = 0.35;

function centerOf(points: readonly FacePoint[]): FacePoint {
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/**
 * Pair each new contour with the closest previous contour that is not used yet
 * and not too far away. Returns null for a face that has no partner. This keeps smoothing and easing
 * on the same person when the detector changes the order of the faces.
 */
export function matchContours(
  previous: FaceContour[] | null,
  next: FaceContour[],
): Array<FaceContour | null> {
  if (!previous || previous.length === 0) return next.map(() => null);

  const centers = previous.map(centerOf);
  const taken = new Set<number>();

  return next.map((contour) => {
    const center = centerOf(contour);
    let best = -1;
    let bestDistance = Infinity;

    for (let index = 0; index < centers.length; index++) {
      if (taken.has(index)) continue;
      const distance = Math.hypot(centers[index].x - center.x, centers[index].y - center.y);
      if (distance > MAX_MATCH_DISTANCE) continue;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }

    if (best < 0) return null;
    taken.add(best);
    return previous[best];
  });
}
