import { FaceLandmarker } from "@mediapipe/tasks-vision";

/** Face landmarks as x, y, z triples (x and y 0 – 1, z in the same scale; smaller z is closer). */
export interface DepthMesh {
  points: Float32Array;
  dx: number;
  dy: number;
}

let triangles: Uint16Array | null = null;

/** The tessellation is a triangle mesh, so its triangles are the triples of points that are all linked. */
function getTriangles(): Uint16Array {
  if (triangles) return triangles;
  const next = new Map<number, Set<number>>();
  for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
    if (!next.has(start)) next.set(start, new Set());
    if (!next.has(end)) next.set(end, new Set());
    next.get(start)!.add(end);
    next.get(end)!.add(start);
  }
  const found: number[] = [];
  for (const [a, neighbours] of next) {
    for (const b of neighbours) {
      if (b <= a) continue;
      for (const c of neighbours) if (c > b && next.get(b)?.has(c)) found.push(a, b, c);
    }
  }
  return (triangles = Uint16Array.from(found));
}

/** Draw one face as a grey depth map: near is bright, far is dark. */
export function drawDepthMesh(
  ctx: CanvasRenderingContext2D,
  mesh: DepthMesh,
  originX: number,
  originY: number,
  width: number,
  height: number,
  mirrored: boolean,
): void {
  const p = mesh.points;
  const count = p.length / 3;
  let near = Infinity, far = -Infinity;
  for (let i = 0; i < count; i++) {
    near = Math.min(near, p[i * 3 + 2]);
    far = Math.max(far, p[i * 3 + 2]);
  }
  const span = Math.max(far - near, 1e-4);
  const sx = (i: number) => ((mirrored ? 1 - (p[i * 3] + mesh.dx) : p[i * 3] + mesh.dx) * width) - originX;
  const sy = (i: number) => (p[i * 3 + 1] + mesh.dy) * height - originY;

  const tri = getTriangles();
  const order: { index: number; z: number }[] = [];
  for (let t = 0; t < tri.length; t += 3) {
    order.push({ index: t, z: p[tri[t] * 3 + 2] + p[tri[t + 1] * 3 + 2] + p[tri[t + 2] * 3 + 2] });
  }
  order.sort((a, b) => b.z - a.z); // far first
  ctx.lineWidth = 1;
  ctx.lineJoin = "round";
  for (const { index, z } of order) {
    const brightness = Math.round(18 + 237 * Math.pow(1 - (z / 3 - near) / span, 1.6));
    const colour = `rgb(${brightness},${brightness},${brightness})`;
    ctx.fillStyle = ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(sx(tri[index]), sy(tri[index]));
    ctx.lineTo(sx(tri[index + 1]), sy(tri[index + 1]));
    ctx.lineTo(sx(tri[index + 2]), sy(tri[index + 2]));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
