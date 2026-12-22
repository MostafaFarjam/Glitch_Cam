import { formatDuration } from "../lib/format";
import type { CameraStatus, DetectionStatus, EffectKey, GlitchSettings } from "../types";

interface ControlPanelProps {
  settings: GlitchSettings;
  onIntensityChange: (value: number) => void;
  onEffectToggle: (key: EffectKey) => void;
  depthStatus: "idle" | "loading" | "ready" | "error";
  onMoshStrengthChange: (value: number) => void;
  motionMode: boolean;
  onMotionToggle: () => void;
  single: boolean;
  onSingleToggle: () => void;
  selected: boolean;
  onClearSelection: () => void;
  onMirrorToggle: () => void;
  mirrored: boolean;
  cameraStatus: CameraStatus;
  detectionStatus: DetectionStatus;
  onStart: () => void;
  onStop: () => void;
  onSnapshot: () => void;
  snapshotFlash: boolean;
  recording: boolean;
  recordSeconds: number;
  canRecord: boolean;
  onRecordToggle: () => void;
  micOn: boolean;
  micBlocked: boolean;
  onMicToggle: () => void;
  fps: number;
  facePresent: boolean;
  resolution: string | null;
}

const EFFECTS: ReadonlyArray<{ key: EffectKey; label: string; hint: string }> = [
  { key: "rgbShift", label: "RGB Shift", hint: "Chromatic split" },
  { key: "scanlines", label: "Scanlines", hint: "CRT raster" },
  { key: "blocks", label: "Blocks", hint: "Displaced slices" },
  { key: "noise", label: "Noise", hint: "Signal grain" },
  { key: "blackHole", label: "Black Hole", hint: "Solid black" },
  { key: "depthMap", label: "Face Depth", hint: "Faces only" },
  { key: "datamosh", label: "Datamosh", hint: "Melting motion" },
  { key: "pixelSort", label: "Pixel Sort", hint: "Datamosh runs" },
];

const PANEL = "border-b border-line";

function SnapshotIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 20h16" />
    </svg>
  );
}

function MicIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}

function Icon({ name, className }: { name: "play" | "stop"; className?: string }) {
  return name === "play" ? (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M8 5.5v13l11-6.5-11-6.5Z" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
    </svg>
  );
}

function Readout({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "cyan" | "pink" }) {
  const valueTone =
    tone === "cyan" ? "text-neon-cyan" : tone === "pink" ? "text-neon-pink" : "text-slate-200";

  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-1.5 last:border-b-0">
      <dt className="text-[10px] uppercase tracking-[0.22em] text-slate-500">{label}</dt>
      <dd className={`font-mono text-xs tracking-wide ${valueTone}`}>{value}</dd>
    </div>
  );
}

export default function ControlPanel({
  settings,
  onIntensityChange,
  onEffectToggle,
  depthStatus,
  onMoshStrengthChange,
  motionMode,
  onMotionToggle,
  single,
  onSingleToggle,
  selected,
  onClearSelection,
  onMirrorToggle,
  mirrored,
  cameraStatus,
  detectionStatus,
  onStart,
  onStop,
  onSnapshot,
  snapshotFlash,
  recording,
  recordSeconds,
  canRecord,
  onRecordToggle,
  micOn,
  micBlocked,
  onMicToggle,
  fps,
  facePresent,
  resolution,
}: ControlPanelProps) {
  const running = cameraStatus === "ready";
  const requesting = cameraStatus === "requesting";
  const recordDisabled = !canRecord || (!running && !recording);

  const aiLabel =
    detectionStatus === "ready"
      ? "ONLINE"
      : detectionStatus === "loading"
        ? "LOADING"
        : detectionStatus === "error"
          ? "OFFLINE"
          : "STANDBY";

  return (
    <aside className="flex flex-col border-line bg-void lg:fixed lg:inset-y-0 lg:left-0 lg:w-[290px] lg:overflow-y-auto lg:border-r" aria-label="Glitch controls">
      <section className={`${PANEL} p-4 sm:p-5`}>
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400">Effects</h2>
        <p className="mb-2 text-xs text-slate-500">Applied to the whole picture.</p>
        <button type="button" role="switch" aria-checked={settings.depthFull} onClick={() => onEffectToggle("depthFull")}
          className={`w-full rounded-lg border px-3 py-2.5 text-left font-mono text-[11px] uppercase ${settings.depthFull ? "border-ink bg-white/10" : "border-line text-slate-500"}`}>
          Depth map: {settings.depthFull ? "on" : "off"}
        </button>
        {settings.depthFull && (
          <>
            <button type="button" role="switch" aria-checked={settings.depthColour} onClick={() => onEffectToggle("depthColour")}
              className={`mt-2 w-full rounded-lg border px-3 py-2.5 text-left font-mono text-[11px] uppercase ${settings.depthColour ? "border-ink bg-white/10" : "border-line text-slate-500"}`}>
              Colour: {settings.depthColour ? "on" : "off"}
            </button>
            <p className="mt-2 text-xs text-slate-500">
              {depthStatus === "loading" && "Loading the depth model (67 MB, once)…"}
              {depthStatus === "ready" && "Near is bright, far is dark. Updates a few times a second."}
              {depthStatus === "error" && "The depth model could not run on this device."}
            </p>
          </>
        )}
      </section>

      <section className={`${PANEL} p-4 sm:p-5`}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400">Signal</h2>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                running
                  ? "bg-neon-cyan"
                  : requesting
                    ? "animate-pulse bg-amber-300"
                    : cameraStatus === "error"
                      ? "bg-red-400"
                      : "bg-slate-600"
              }`}
            />
            {running ? "LIVE" : requesting ? "AUTH" : cameraStatus === "error" ? "FAULT" : "OFFLINE"}
          </span>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
          <button
            type="button"
            onClick={running ? onStop : onStart}
            disabled={requesting}
            className={`group inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.2em] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/70 focus-visible:ring-offset-2 focus-visible:ring-offset-void disabled:cursor-wait disabled:opacity-70 ${
              running
                ? "border-neon-pink/50 bg-neon-pink/10 text-neon-pink hover:bg-neon-pink/20"
                : "border-neon-cyan/60 bg-neon-cyan/15 text-neon-cyan hover:bg-neon-cyan/25"
            }`}
          >
            <Icon name={running ? "stop" : "play"} className="h-3 w-3" />
            {requesting ? "Requesting…" : running ? "Stop camera" : cameraStatus === "error" ? "Retry camera" : "Start camera"}
          </button>

          <button
            type="button"
            onClick={onSnapshot}
            disabled={!running}
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3.5 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.16em] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-pink/70 disabled:cursor-not-allowed disabled:border-white/10 disabled:text-slate-600 ${
              snapshotFlash
                ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-300"
                : "border-white/15 bg-white/[0.03] text-slate-300 hover:border-neon-pink/50 hover:text-neon-pink"
            }`}
            aria-label="Download snapshot as PNG"
          >
            <SnapshotIcon className="h-4 w-4" />
            {snapshotFlash ? "Saved" : "Snap"}
          </button>
        </div>

        <button
          type="button"
          onClick={onRecordToggle}
          disabled={recordDisabled}
          aria-pressed={recording}
          className={`mt-2.5 inline-flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.2em] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-pink/70 disabled:cursor-not-allowed disabled:border-white/10 disabled:text-slate-600 ${
            recording
              ? "border-red-400/60 bg-red-500/15 text-red-200 hover:bg-red-500/25"
              : "border-white/15 bg-white/[0.03] text-slate-300 hover:border-neon-pink/50 hover:text-neon-pink"
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              recording
                ? "animate-pulse bg-red-400"
                : "bg-slate-600"
            }`}
          />
          {recording ? `Stop · ${formatDuration(recordSeconds)}` : "Record video"}
        </button>

        <div className="mt-2.5 flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5">
          <span className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-slate-300">
              <MicIcon className="h-3.5 w-3.5 text-slate-400" />
              Sound
            </span>
            <span className="text-[10px] text-slate-600">Microphone in the video</span>
          </span>
          <button
            type="button"
            onClick={onMicToggle}
            role="switch"
            aria-checked={micOn}
            aria-label="Record sound from the microphone"
            className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/60 ${
              micOn ? "border-neon-cyan/60 bg-neon-cyan/25" : "border-white/15 bg-white/5"
            }`}
          >
            <span
              className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-all duration-200 ${
                micOn
                  ? "left-[22px] bg-neon-cyan"
                  : "left-[3px] bg-slate-400"
              }`}
            />
          </button>
        </div>

        {micBlocked && (
          <p className="mt-2 font-mono text-[10px] leading-relaxed tracking-wide text-amber-300/80">
            Microphone is blocked. The video records without sound.
          </p>
        )}

        <p className="mt-2.5 font-mono text-[10px] leading-relaxed tracking-wide text-slate-500">
          {canRecord
            ? "Record saves the glitched preview as an MP4 video (WebM on unsupported browsers)."
            : "Video recording is not available in this browser."}
        </p>
        <p className="mt-1 font-mono text-[10px] leading-relaxed tracking-wide text-slate-500">
          Snapshot downloads the current glitched frame as a PNG.
        </p>
      </section>

      <section className={`${PANEL} p-4 sm:p-5`}>
        <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400">Target</h2>
        <button type="button" role="switch" aria-checked={motionMode} onClick={onMotionToggle}
          className={`mb-2 w-full rounded-lg border px-3 py-2.5 text-left font-mono text-[11px] uppercase ${motionMode ? "border-ink bg-white/10" : "border-line text-slate-500"}`}>
          All moving things: {motionMode ? "on" : "off"}
        </button>
        {motionMode && <p className="mb-2 text-xs text-slate-500">Glitching motion, not faces. A face that stays still is left visible.</p>}
        <button type="button" role="switch" aria-checked={single} onClick={onSingleToggle}
          className={`w-full rounded-lg border px-3 py-2.5 text-left font-mono text-[11px] uppercase ${single ? "border-ink bg-white/10" : "border-line text-slate-500"}`}>
          One face only: {single ? "on" : "off"}
        </button>
        <p className="mt-2 text-xs text-slate-500">
          {selected ? "Locked on your chosen face. Other faces stay clean." : "Tap a face in the video to glitch only that person."}
        </p>
        {selected && (
          <button type="button" onClick={onClearSelection} className="mt-2 w-full rounded-lg border border-line px-3 py-2 font-mono text-[11px] uppercase">
            Clear chosen face
          </button>
        )}
      </section>

      <section className={`${PANEL} p-4 sm:p-5`}>
        <div className="flex items-end justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400">Intensity</h2>
          <span className="font-mono text-2xl font-bold leading-none text-neon-cyan tabular-nums">
            {String(settings.intensity).padStart(2, "0")}
            <span className="ml-0.5 text-xs text-neon-cyan/60">%</span>
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={settings.intensity}
          onChange={(event) => onIntensityChange(Number(event.target.value))}
          className="range-neon mt-4"
          aria-label="Glitch intensity"
        />

        <div className="mt-1 flex justify-between font-mono text-[10px] tracking-[0.2em] text-slate-600">
          <span>OFF</span>
          <span>MID</span>
          <span>MAX</span>
        </div>
      </section>

      <section className={`${PANEL} p-4 sm:p-5`}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400">Glitch</h2>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-600">
            {EFFECTS.filter((effect) => settings[effect.key]).length}/{EFFECTS.length} on
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {EFFECTS.map((effect) => {
            const enabled = settings[effect.key];
            return (
              <button
                key={effect.key}
                type="button"
                onClick={() => onEffectToggle(effect.key)}
                aria-pressed={enabled}
                title={effect.hint}
                className={`group flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/60 ${
                  effect.key === "pixelSort" ? "col-span-2" : ""
                } ${
                  enabled
                    ? "border-neon-cyan/35 bg-neon-cyan/[0.07] text-slate-100"
                    : "border-white/10 bg-white/[0.015] text-slate-500 hover:border-white/20 hover:text-slate-300"
                }`}
              >
                <span className="flex flex-col gap-0.5">
                  <span className="font-mono text-[11px] uppercase tracking-[0.1em]">{effect.label}</span>
                  <span className="text-[10px] text-slate-600">{effect.hint}</span>
                </span>
                <span
                  className={`h-2 w-2 shrink-0 rounded-full transition-all ${
                    enabled
                      ? "bg-neon-cyan"
                      : "bg-slate-700 group-hover:bg-slate-600"
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5">
          <span className="flex flex-col gap-0.5">
            <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-300">Mirror</span>
            <span className="text-[10px] text-slate-600">Selfie view</span>
          </span>
          <button
            type="button"
            onClick={onMirrorToggle}
            role="switch"
            aria-checked={mirrored}
            aria-label="Mirror the camera"
            className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan/60 ${
              mirrored ? "border-neon-cyan/60 bg-neon-cyan/25" : "border-white/15 bg-white/5"
            }`}
          >
            <span
              className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-all duration-200 ${
                mirrored
                  ? "left-[22px] bg-neon-cyan"
                  : "left-[3px] bg-slate-400"
              }`}
            />
          </button>
        </div>
        {settings.datamosh && (
          <div className="mt-4">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] uppercase">
              <label htmlFor="mosh-strength">Datamosh strength</label>
              <input type="number" min={0} max={100} value={settings.moshStrength} aria-label="Datamosh strength value"
                onChange={(event) => onMoshStrengthChange(Math.min(100, Math.max(0, Math.round(Number(event.target.value)))))}
                className="w-16 rounded border border-line bg-void px-2 py-1 text-right" />
            </div>
            <input id="mosh-strength" type="range" min={0} max={100} value={settings.moshStrength}
              onChange={(event) => onMoshStrengthChange(Number(event.target.value))} className="range-neon w-full" />
          </div>
        )}
      </section>

      <section className={`${PANEL} p-4 sm:p-5`}>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-400">Telemetry</h2>
        <dl className="font-mono">
          <Readout label="FPS" value={running ? `${fps}` : "—"} tone="cyan" />
          <Readout label="Face" value={running ? (facePresent ? "LOCKED" : "SCANNING") : "—"} tone={facePresent && running ? "cyan" : "default"} />
          <Readout label="AI engine" value={aiLabel} tone={detectionStatus === "error" ? "pink" : "default"} />
          <Readout label="Resolution" value={resolution ?? "—"} />
        </dl>
      </section>

      <section className="mt-auto p-4">
        <div className="flex items-start gap-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-4 w-4 shrink-0 text-neon-cyan/80" aria-hidden="true">
            <rect x="4" y="10" width="16" height="10" rx="2" />
            <path d="M8 10V7a4 4 0 1 1 8 0v3" />
          </svg>
          <div>
            <p className="text-xs font-medium text-slate-200">All processing happens locally in your browser.</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Camera frames never leave this device. No uploads, no backend, no tracking.
            </p>
          </div>
        </div>
      </section>
    </aside>
  );
}
