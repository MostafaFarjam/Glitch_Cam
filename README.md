# Glitch Cam

Real-time glitch effects that lock onto your face. Face tracking and rendering run entirely in your browser: no backend, no uploads.

![Glitch Cam with the glitch locked onto a face, controls in the left sidebar](docs/screenshot.png)

<sub>Demo input: NASA portrait of astronaut Eileen Collins (public domain).</sub>

**[Try it live](https://mostafafarjam.github.io/Glitch_Cam/)** (works in the browser, nothing to install)

## Features

- **Video files:** open a video, apply the same effects and modes, then export it with its original sound. Export runs in real time, so keep the tab visible

- **All moving things** mode: glitches whatever moves instead of faces. Keep the camera still; a face that does not move stays visible

- **One face only** mode: glitches a single face (the largest at first) instead of everyone
- **Tap to choose a face:** only that person stays glitched until you clear it or stop the camera. A returning face is recognised by its colours, which can fail with similar clothing or changed lighting

- **Clean dark interface** with a control sidebar on desktop and a stacked layout on phones, inspired by [LearnHarness](https://github.com/amosblomqvist/learnharness)

- **Face-locked effects** for up to 4 faces at once, with smoothed tracking and soft mask edges
- **7 effects:** RGB Shift, Scanlines, Blocks, Noise, Static, Datamosh and Pixel Sort
- **Intensity slider** and mirror (selfie) view
- **PNG snapshots** and **video recording** in MP4 (H.264), or WebM where the browser cannot encode MP4, with optional microphone audio
- **Live telemetry:** FPS, resolution and detection status
- **Private by design:** camera frames are processed on your device

## Quick start

Requires Node.js (`^22.12.0 || ^24.0.0 || >=26.0.0`) and a webcam.

```bash
git clone https://github.com/MostafaFarjam/Glitch_Cam.git
cd Glitch_Cam
npm install
npm run dev
```

Open <http://127.0.0.1:5173>, click **Start camera** and allow access.

`npm install` copies the MediaPipe WASM runtime into `public/` and downloads the face landmark model (about 3.6 MB). If that step fails, for example when offline, run `npm run setup:assets` later. After setup the app loads these files from its own server.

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

1. `useWebcam` opens the camera stream.
2. `useFaceDetection` runs MediaPipe Face Landmarker (GPU, with CPU fallback) and extracts each face outline. Detection is throttled according to the frame rate.
3. `GlitchCanvas` draws the frame on a 2D canvas, applies the effects to the face region and blends it through a feathered mask.
4. `useRecording` captures the canvas with `MediaRecorder` and saves MP4, or WebM with its missing duration added so it is seekable.

```
src/
├── components/   UI controls and render loop
├── hooks/        Camera, face detection, recording
├── lib/          Effects, face matching, WebM fix
└── App.tsx
```

## Deployment

Every push to `main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`. For another host, run `npm run build` and serve `dist/` over HTTPS (set `BASE_PATH` if it is not at the domain root).

## Limitations

- The effects are visual and are **not a guaranteed anonymisation tool**. A face can show through at low intensity, or when detection is late or misses it.
- Recording depends on browser support for `MediaRecorder`.
- Effects run on the CPU, so frame rate depends on your device and on the number of faces.

## Built with

React 19, TypeScript, Vite, Tailwind CSS 4 and [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker).

## License

The code is [MIT](LICENSE). The bundled CMU Serif font is licensed under the [SIL OFL](src/fonts/OFL.txt).
