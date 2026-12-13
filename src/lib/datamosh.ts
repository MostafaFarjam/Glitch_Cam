/**
 * Live datamosh. Like a video whose keyframes were removed, stale pixels are
 * dragged around by the motion of new frames. The stale picture starts as a
 * scrambled mosaic, so the clean face is never copied into the output.
 */
const BLOCK = 16;
const RANGE = 12;
const KEYFRAME_EVERY = 90;

export class Datamosh {
  private width = 0;
  private frame = 0;
  private ref = new Uint8ClampedArray(0);
  private luma = new Uint8Array(0);
  private seen = new Map<number, { frame: number; born: number; dx: number; dy: number }>();

  /** `data` holds the clean pixels of the region at (ox, oy) and is overwritten in place. */
  apply(data: Uint8ClampedArray, w: number, h: number, ox: number, oy: number, fw: number, fh: number, intensity: number): void {
    if (this.width !== fw || this.luma.length !== fw * fh) {
      this.width = fw;
      this.ref = new Uint8ClampedArray(fw * fh * 4);
      this.luma = new Uint8Array(fw * fh);
      this.seen.clear();
    }
    const frame = ++this.frame;
    const now = new Uint8Array(w * h);
    for (let i = 0; i < now.length; i++) now[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
    const out = new Uint8ClampedArray(data);
    const gain = 1 + intensity * 1.5;

    for (let by = Math.floor(oy / BLOCK) * BLOCK; by < oy + h; by += BLOCK) {
      for (let bx = Math.floor(ox / BLOCK) * BLOCK; bx < ox + w; bx += BLOCK) {
        const x0 = Math.max(bx, ox), x1 = Math.min(bx + BLOCK, ox + w);
        const y0 = Math.max(by, oy), y1 = Math.min(by + BLOCK, oy + h);
        const key = by * fw + bx;
        let state = this.seen.get(key);
        const fresh = !state || state.frame !== frame - 1 || frame - state.born > KEYFRAME_EVERY;
        if (fresh) state = { frame, born: frame - ((bx * 7 + by * 13) % 45), dx: 0, dy: 0 };
        const s = state!;

        if (!fresh) {
          const cost = (dx: number, dy: number) => {
            let sum = (Math.abs(dx) + Math.abs(dy)) * 4; // prefer no motion on flat areas
            for (let y = y0; y < y1; y += 4) {
              for (let x = x0; x < x1; x += 4) {
                const px = Math.min(fw - 1, Math.max(0, x + dx)), py = Math.min(fh - 1, Math.max(0, y + dy));
                sum += Math.abs(now[(y - oy) * w + (x - ox)] - this.luma[py * fw + px]);
              }
            }
            return sum;
          };
          let mx = 0, my = 0, best = cost(0, 0);
          for (let step = RANGE / 2; step >= 1; step = Math.floor(step / 2)) {
            const cx = mx, cy = my;
            for (const sy of [-step, 0, step]) {
              for (const sx of [-step, 0, step]) {
                const c = cost(cx + sx, cy + sy);
                if (c < best) { best = c; mx = cx + sx; my = cy + sy; }
              }
            }
          }
          // Keep smearing for a while after movement stops ("bloom").
          s.dx = mx || my ? mx : s.dx * 0.9;
          s.dy = mx || my ? my : s.dy * 0.9;
        }
        s.frame = frame;
        this.seen.set(key, s);

        const jumpX = (((bx * 31 + by * 17 + s.born) >>> 0) % 5 - 2) * BLOCK;
        const jumpY = (((bx * 13 + by * 29 + s.born) >>> 0) % 5 - 2) * BLOCK;
        const vx = Math.round(s.dx * gain), vy = Math.round(s.dy * gain);
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const to = ((y - oy) * w + (x - ox)) * 4;
            // New blocks: coarse 8px cells taken from elsewhere. Old blocks: dragged stale pixels.
            const sx = Math.min(ox + w - 1, Math.max(ox, fresh ? (x & ~7) + jumpX : x + vx));
            const sy = Math.min(oy + h - 1, Math.max(oy, fresh ? (y & ~7) + jumpY : y + vy));
            const from = ((sy - oy) * w + (sx - ox)) * 4;
            const stale = !fresh && this.ref[(sy * fw + sx) * 4 + 3] === 255;
            const source = stale ? this.ref : data;
            const i = stale ? (sy * fw + sx) * 4 : from;
            out[to] = source[i];
            out[to + 1] = source[i + 1];
            out[to + 2] = source[i + 2];
          }
        }
      }
    }

    for (let y = 0; y < h; y++) {
      const row = (y + oy) * fw + ox;
      this.ref.set(out.subarray(y * w * 4, (y + 1) * w * 4), row * 4);
      this.luma.set(now.subarray(y * w, (y + 1) * w), row);
    }
    data.set(out);
  }
}
