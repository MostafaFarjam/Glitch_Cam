# Glitch Cam

Real-time glitch effects that lock onto your face. Face tracking and rendering run entirely in your browser: no backend, no uploads.

![Glitch Cam with the glitch locked onto a face, controls in the left sidebar](docs/screenshot.png)

<sub>Demo input: NASA portrait of astronaut Eileen Collins (public domain).</sub>

**[Try it live](https://mostafafarjam.github.io/Glitch_Cam/)** (works in the browser, nothing to install)

## Features

**Sources**
- Live webcam, or your own video file exported with its original sound

**What gets glitched**
- **Faces** (default): up to 4 at once, with stable tracking and soft mask edges
- **One face only:** a single face, the largest at first
- **Tap to choose:** only the person you tap. A returning face is recognised by its colours, which can fail with similar clothing or changed lighting
- **All moving things:** whatever moves instead of faces. Keep the camera still; anything motionless stays visible

**Whole-image effect**
- **Depth map:** an AI depth estimate of the entire picture, grey or colour (near is bright or warm). The model (67 MB) downloads the first time you switch it on and then runs on your device, on WebGPU where available. It updates a few times a second, so fast motion lags a little

**Glitch effects** (on faces, or on motion)
- RGB Shift, Scanlines, Blocks, Noise, **Black Hole** (solid black that overrides the other effects), **Face Depth** (faces shown as a grey 3D depth map, not in motion mode), **Datamosh** (stale pixels melt and drag with motion) and Pixel Sort
- Intensity slider, a separate **Datamosh strength** slider with a number box, and mirror view

**Output**
- PNG snapshots
- MP4 (H.264) video, or WebM where the browser cannot encode MP4, with optional microphone audio

**Private by design:** everything is processed on your device. Nothing is uploaded.

The interface is inspired by [LearnHarness](https://github.com/amosblomqvist/learnharness), and the Datamosh effect by [Supermosh](https://github.com/supermosh/supermosh.github.io) (written from scratch here).

## How to use

1. Click **Start camera**, or **Open video file** below the picture.
2. Choose a target and effects in the sidebar.
3. For the camera, use **Snap** or **Record video**. For a file, use **Export glitched video**. Export runs in real time, so keep the tab visible.

## Quick start

Requires Node.js (`^22.12.0 || ^24.0.0 || >=26.0.0`) and, for live mode, a webcam.

```bash
git clone https://github.com/MostafaFarjam/Glitch_Cam.git
cd Glitch_Cam
npm install
npm run dev
```

`npm install` copies the MediaPipe and ONNX Runtime WASM files into `public/` and downloads the face landmark model (3.6 MB) and the depth model (67 MB). If that step fails, for example when offline, run `npm run setup:assets` later. After setup the app loads these files from its own server.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run unit tests |
| `npm run typecheck` | Type-check the project |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run setup:assets` | Fetch the model and WASM files |

## How it works

1. `useWebcam` feeds a `<video>` element from the camera or from your file.
2. `useFaceDetection` runs MediaPipe Face Landmarker (GPU, with CPU fallback) and extracts each face outline; `FaceTracker` gives each face a stable ID. Detection is throttled according to the frame rate.
3. `GlitchCanvas` draws the frame on a 2D canvas, applies the effects to the faces (or, in motion mode, to whatever moved) and blends them through a mask.
4. `useRecording` captures the canvas with `MediaRecorder` and saves MP4, or WebM with its missing duration added so it is seekable.

```
src/
├── components/   UI controls and render loop
├── hooks/        Camera, face detection, recording
├── lib/          Effects, datamosh, face tracker, motion mask, WebM fix
└── App.tsx
```

## Deployment

Every push to `main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`. For another host, run `npm run build` and serve `dist/` over HTTPS (set `BASE_PATH` if it is not at the domain root).

## Limitations

- The effects are visual and are **not a guaranteed anonymisation tool**. A face can show through at low intensity, or when detection is late or misses it.
- Recording depends on browser support for `MediaRecorder`.
- Effects run on the CPU, so frame rate depends on your device and on the number of faces.

## Built with

React 19, TypeScript, Vite, Tailwind CSS 4, [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker), and [MiDaS](https://github.com/isl-org/MiDaS) small (MIT) with [ONNX Runtime Web](https://onnxruntime.ai/) for depth.

## License

The code is [MIT](LICENSE). The bundled CMU Serif font is licensed under the [SIL OFL](src/fonts/OFL.txt).
