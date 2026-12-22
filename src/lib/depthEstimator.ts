/**
 * Whole-image depth estimation with MiDaS small (MIT licence), run in the browser by
 * ONNX Runtime Web: WebGPU where available, WebAssembly otherwise. Nothing leaves the device.
 */
const SIZE = 256;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
// Colour map stops, from far to near.
const STOPS = [[20, 24, 90], [30, 120, 200], [40, 190, 120], [240, 220, 60], [235, 70, 40]];

type Session = { run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>>; inputNames: string[] };

export class DepthEstimator {
  /** The latest depth picture, 256 × 256. */
  readonly canvas = document.createElement("canvas");
  ready = false;
  colour = false;
  private busy = false;
  private low = 0;
  private high = 1;
  private readonly input = document.createElement("canvas");
  private readonly inputCtx: CanvasRenderingContext2D;
  private readonly outputCtx: CanvasRenderingContext2D;
  private readonly image: ImageData;

  private constructor(
    private readonly session: Session,
    private readonly tensor: new (type: "float32", data: Float32Array, dims: number[]) => unknown,
  ) {
    this.canvas.width = this.canvas.height = this.input.width = this.input.height = SIZE;
    this.inputCtx = this.input.getContext("2d", { willReadFrequently: true })!;
    this.outputCtx = this.canvas.getContext("2d")!;
    this.image = this.outputCtx.createImageData(SIZE, SIZE);
  }

  static async create(): Promise<DepthEstimator> {
    const base = import.meta.env.BASE_URL;
    const ort = await import("onnxruntime-web/webgpu");
    ort.env.wasm.wasmPaths = `${base}ort/`;
    ort.env.wasm.numThreads = 1; // multi-threading needs cross-origin isolation, which static hosts lack
    const session = await ort.InferenceSession.create(`${base}models/midas_small.onnx`, {
      executionProviders: ["webgpu", "wasm"],
    });
    return new DepthEstimator(session as unknown as Session, ort.Tensor as never);
  }

  /** Estimate depth for what `source` shows right now. Does nothing while the last frame is still running. */
  async run(source: CanvasImageSource): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.inputCtx.drawImage(source, 0, 0, SIZE, SIZE);
      const pixels = this.inputCtx.getImageData(0, 0, SIZE, SIZE).data;
      const data = new Float32Array(3 * SIZE * SIZE);
      for (let i = 0; i < SIZE * SIZE; i++) {
        for (let c = 0; c < 3; c++) data[c * SIZE * SIZE + i] = (pixels[i * 4 + c] / 255 - MEAN[c]) / STD[c];
      }
      const output = await this.session.run({ [this.session.inputNames[0]]: new this.tensor("float32", data, [1, 3, SIZE, SIZE]) });
      this.paint(Object.values(output)[0].data);
    } finally {
      this.busy = false;
    }
  }

  private paint(depth: Float32Array): void {
    let low = Infinity, high = -Infinity;
    for (const v of depth) { if (v < low) low = v; if (v > high) high = v; }
    // Smooth the scale, so the picture does not flash when something new enters.
    this.low = this.ready ? this.low * 0.8 + low * 0.2 : low;
    this.high = this.ready ? this.high * 0.8 + high * 0.2 : high;
    const span = Math.max(this.high - this.low, 1e-3);
    const out = this.image.data;
    for (let i = 0; i < SIZE * SIZE; i++) {
      const t = Math.min(1, Math.max(0, (depth[i] - this.low) / span)); // 1 = near
      if (this.colour) {
        const f = t * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(f)), m = f - k;
        for (let c = 0; c < 3; c++) out[i * 4 + c] = STOPS[k][c] + (STOPS[k + 1][c] - STOPS[k][c]) * m;
      } else {
        out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255 * t;
      }
      out[i * 4 + 3] = 255;
    }
    this.outputCtx.putImageData(this.image, 0, 0);
    this.ready = true;
  }
}
