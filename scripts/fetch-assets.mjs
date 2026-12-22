/**
 * Makes the app self-contained:
 * - copies the MediaPipe wasm runtime into public/mediapipe
 * - downloads the face landmark and depth models into public/models (once)
 * - copies the ONNX Runtime wasm into public/ort
 *
 * Runs after `npm install`. Failures only warn, so an install never breaks.
 */
import { access, copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const wasmSource = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmTarget = path.join(root, "public", "mediapipe");
const modelDirectory = path.join(root, "public", "models");
const modelPath = path.join(modelDirectory, "face_landmarker.task");
const depthModelPath = path.join(modelDirectory, "midas_small.onnx");
const depthModelUrl = "https://github.com/isl-org/MiDaS/releases/download/v2_1/model-small.onnx";
const ortSource = path.join(root, "node_modules", "onnxruntime-web", "dist");
const ortTarget = path.join(root, "public", "ort");
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function copyWasm() {
  const files = await readdir(wasmSource);
  await mkdir(wasmTarget, { recursive: true });
  await Promise.all(
    files.map((file) => copyFile(path.join(wasmSource, file), path.join(wasmTarget, file))),
  );
}

async function downloadModel() {
  if (await exists(modelPath)) return;
  console.log("Glitch Cam: downloading the face landmark model...");
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await mkdir(modelDirectory, { recursive: true });
  await writeFile(modelPath, Buffer.from(await response.arrayBuffer()));
}

async function copyOrt() {
  await mkdir(ortTarget, { recursive: true });
  for (const file of ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) {
    await copyFile(path.join(ortSource, file), path.join(ortTarget, file));
  }
}

async function downloadDepthModel() {
  if (await exists(depthModelPath)) return;
  console.log("Glitch Cam: downloading the depth model (67 MB)...");
  const response = await fetch(depthModelUrl);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await mkdir(modelDirectory, { recursive: true });
  await writeFile(depthModelPath, Buffer.from(await response.arrayBuffer()));
}

try {
  await copyWasm();
  await copyOrt();
  await downloadDepthModel();
  await downloadModel();
  console.log("Glitch Cam: local model and wasm assets are ready.");
} catch (error) {
  console.warn(
    "Glitch Cam: could not prepare the local model assets.",
    error instanceof Error ? error.message : error,
  );
  console.warn("Run `npm run setup:assets` once you are online.");
}
