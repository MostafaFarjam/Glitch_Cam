import type { FaceContour } from "../types";
import type { DepthMesh } from "./depthMesh";

export interface Detection { contour: FaceContour; signature: number[]; mesh?: Float32Array }
export interface Track extends Detection {
  mesh?: Float32Array; id: number; x: number; y: number; size: number; vx: number; vy: number; seenAt: number;
}

const HOLD_MS = 500; // keep the glitch on a briefly lost face
const MATCH_MS = 1200; // position matching must survive slow devices
const FORGET_MS = 1500;

function measure(contour: FaceContour) {
  const xs = contour.map((p) => p.x), ys = contour.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
}

/** 0 – 1 histogram overlap. */
export const similarity = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.min(v, b[i] ?? 0), 0);

/** Gives every face a stable id and remembers the chosen one. */
export class FaceTracker {
  tracks: Track[] = [];
  selected: number | null = null;
  private primary: number | null = null;
  private nextId = 1;

  reset() { this.tracks = []; this.selected = this.primary = null; }

  update(found: Detection[], now: number) {
    const pairs: { t: Track; i: number; cost: number }[] = [];
    const info = found.map((f) => measure(f.contour));
    for (const t of this.tracks) {
      const age = now - t.seenAt;
      const ahead = Math.min(age, 200);
      info.forEach((m, i) => {
        const distance = Math.hypot(t.x + t.vx * ahead - m.x, t.y + t.vy * ahead - m.y);
        const ratio = m.size / t.size;
        const look = similarity(t.signature, found[i].signature);
        const near = age < MATCH_MS && distance < Math.max(t.size, 0.1) && ratio > 0.6 && ratio < 1.6;
        // A face that was gone for a while must look like the same person.
        const back = age >= MATCH_MS && look > 0.75;
        if (near || back) pairs.push({ t, i, cost: (near ? distance : 1 + distance) + (1 - look) * 0.15 });
      });
    }

    const usedTracks = new Set<Track>(), usedFaces = new Set<number>();
    for (const { t, i } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (usedTracks.has(t) || usedFaces.has(i)) continue;
      usedTracks.add(t);
      usedFaces.add(i);
      const m = info[i], old = t.contour, dt = Math.max(now - t.seenAt, 1);
      // Smooth jitter when still, follow almost instantly when moving.
      const alpha = Math.min(1, 0.4 + (Math.hypot(m.x - t.x, m.y - t.y) / m.size) * 8);
      t.contour = found[i].contour.map((p, k) => ({
        x: old[k].x + (p.x - old[k].x) * alpha,
        y: old[k].y + (p.y - old[k].y) * alpha,
      }));
      if (found[i].mesh && t.mesh?.length === found[i].mesh!.length) {
        const next = found[i].mesh!, mesh = t.mesh;
        for (let k = 0; k < mesh.length; k++) mesh[k] += (next[k] - mesh[k]) * alpha;
      } else t.mesh = found[i].mesh;
      t.vx = dt < HOLD_MS ? (m.x - t.x) / dt : 0;
      t.vy = dt < HOLD_MS ? (m.y - t.y) / dt : 0;
      // Adapt slowly to lighting changes.
      t.signature = t.signature.map((v, k) => v * 0.95 + found[i].signature[k] * 0.05);
      Object.assign(t, m, { seenAt: now });
    }

    found.forEach((f, i) => {
      if (!usedFaces.has(i)) this.tracks.push({ ...f, ...info[i], id: this.nextId++, vx: 0, vy: 0, seenAt: now });
    });
    // The chosen face is never forgotten until the user clears it.
    this.tracks = this.tracks.filter(
      (t) => now - t.seenAt < FORGET_MS || t.id === this.selected,
    );
  }

  /** Call when the video jumps: faces are then matched by looks, not by position. */
  rewind() {
    for (const t of this.tracks) t.seenAt = -Infinity;
  }

  /** Select the face under a point in video coordinates. */
  selectAt(x: number, y: number, now: number): number | null {
    const hit = this.tracks.find((t) => now - t.seenAt < HOLD_MS && Math.hypot(t.x - x, t.y - y) < t.size * 0.7);
    if (hit) this.selected = hit.id;
    return this.selected;
  }

  /** The faces that should be glitched right now. */
  private pick(single: boolean, now: number): Track[] {
    let live = this.tracks.filter((t) => now - t.seenAt < HOLD_MS);
    if (this.selected !== null) live = live.filter((t) => t.id === this.selected);
    else if (single && live.length > 0) {
      const current = live.find((t) => t.id === this.primary) ?? live.reduce((a, b) => (b.size > a.size ? b : a));
      this.primary = current.id;
      live = [current];
    }
    return live;
  }

  visible(single: boolean, now: number): FaceContour[] {
    return this.pick(single, now).map((t) => {
      const ahead = Math.min(now - t.seenAt, 120);
      return t.contour.map((p) => ({ x: p.x + t.vx * ahead, y: p.y + t.vy * ahead }));
    });
  }

  /** 3D landmarks of the same faces, moved like `visible` moves the outlines. */
  meshes(single: boolean, now: number): DepthMesh[] {
    return this.pick(single, now).flatMap((t) => {
      const ahead = Math.min(now - t.seenAt, 120);
      return t.mesh ? [{ points: t.mesh, dx: t.vx * ahead, dy: t.vy * ahead }] : [];
    });
  }
}
