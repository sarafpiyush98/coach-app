import { isNativeApk, nativeHaptic, setNativeAudioPrefs } from "@/lib/native-bridge";
import type { HapticMode } from "@/lib/store/types";

export type HapticKind =
  | "tick"
  | "tap"
  | "set"
  | "medium"
  | "seal"
  | "omad_seal"
  | "quest"
  | "victory"
  | "crit"
  | "pr_crit"
  | "heavy"
  | "boss_shatter"
  | "arise"
  | "levelup"
  | "rankup"
  | "fail";

export type AudioCueKind =
  | "system_ping"
  | "set_lock"
  | "quest_complete"
  | "omad_seal"
  | "pr_crit"
  | "boss_shatter"
  | "level_up"
  | "rank_up"
  | "shadow_arise"
  | "daily_quest_open"
  | "quest_failed"
  | "urge_pulse";

export interface AudioPrefsState {
  muted: boolean;
  hapticMode: HapticMode;
  masterVolume: number;
}

export interface CueDispatchOptions {
  fromAriseQueue?: boolean;
}

const MAX_VOICES = 12;
const NOISE_DURATION_SEC = 1.2;
const CUE_COALESCE_MS = 25;
const CUE_PRIORITY_LOCK_MS = 180;

let ctx: AudioContext | null = null;
let masterGainNode: GainNode | null = null;
let compressorNode: DynamicsCompressorNode | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;
let softClipCurve: Float32Array<ArrayBuffer> | null = null;
let activeVoices = 0;
let listenersInstalled = false;
let audioUnlocked = false;
let nativePrefsBootSynced = false;

let muted = false;
let hapticMode: HapticMode = "full";
let masterVolume = 0.85;

// Priority Cue Arbiter state
let pendingTimer: number | null = null;
let pendingBestKind: AudioCueKind | null = null;
let pendingBestOpts: CueDispatchOptions | undefined;
let activeLockUntilMs = 0;
let activePriority = -1;
const lastPlayedAt: Partial<Record<AudioCueKind, number>> = {};

function safeReadStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage quota or privacy mode optional
  }
}

if (typeof window !== "undefined") {
  muted = safeReadStorage("system-muted") === "true";
  const savedHaptic = safeReadStorage("system-haptic-mode");
  if (savedHaptic === "full" || savedHaptic === "subtle" || savedHaptic === "off") {
    hapticMode = savedHaptic;
  }
  const savedVol = Number(safeReadStorage("system-master-volume"));
  if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
    masterVolume = savedVol;
  }
}

function getIstHour(nowMs = Date.now()): number {
  return new Date(nowMs + 5.5 * 3_600_000).getUTCHours();
}

function isNightGuardHour(nowMs = Date.now()): boolean {
  const hr = getIstHour(nowMs);
  return hr >= 22 || hr < 4;
}

const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 12,
  tap: 12,
  set: [28, 18, 16],
  medium: [28, 18, 16],
  heavy: [36, 18, 24],
  seal: [14, 42, 18],
  omad_seal: [14, 42, 18],
  quest: [20, 45, 35],
  victory: [20, 45, 35],
  crit: [22, 25, 32, 35, 24],
  pr_crit: [22, 25, 32, 35, 24],
  boss_shatter: [40, 20, 32, 28, 22, 32, 16],
  arise: [60, 35, 45, 55, 25],
  levelup: [18, 40, 24, 40, 45],
  rankup: [50, 45, 42, 50, 55],
  fail: [22, 65, 26],
};

function canonicalHapticKind(kind: HapticKind): string {
  switch (kind) {
    case "tap":
      return "tick";
    case "medium":
      return "set";
    case "victory":
      return "quest";
    case "seal":
      return "omad_seal";
    case "heavy":
      return "set";
    case "crit":
      return "pr_crit";
    default:
      return kind;
  }
}

export function haptic(kind: HapticKind): void {
  if (hapticMode === "off") return;
  if (isNativeApk() && nativeHaptic(canonicalHapticKind(kind))) {
    return;
  }
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    const raw = HAPTIC_PATTERNS[kind];
    if (hapticMode === "subtle") {
      if (Array.isArray(raw)) {
        navigator.vibrate(raw.map((ms) => Math.max(8, Math.round(ms * 0.45))));
      } else {
        navigator.vibrate(Math.max(8, Math.round(raw * 0.6)));
      }
      return;
    }
    navigator.vibrate(raw);
  } catch {
    // haptics optional
  }
}

export function getHapticMode(): HapticMode {
  return hapticMode;
}

export function setHapticMode(next: HapticMode): void {
  hapticMode = next;
  safeWriteStorage("system-haptic-mode", next);
  setNativeAudioPrefs(muted, hapticMode);
}

export function getMasterVolume(): number {
  return masterVolume;
}

export function setMasterVolume(vol: number): void {
  masterVolume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 0.85;
  safeWriteStorage("system-master-volume", String(masterVolume));
  if (masterGainNode && ctx && ctx.state === "running") {
    try {
      masterGainNode.gain.setValueAtTime(masterVolume, ctx.currentTime);
    } catch {
      masterGainNode.gain.value = masterVolume;
    }
  }
}

export function setAudioMuted(next: boolean): void {
  muted = Boolean(next);
  safeWriteStorage("system-muted", String(muted));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("monarch-mute-change"));
  }
  setNativeAudioPrefs(muted, hapticMode);
}

export function getAudioPrefs(): AudioPrefsState {
  return { muted, hapticMode, masterVolume };
}

export function toggleMute(): boolean {
  setAudioMuted(!muted);
  return muted;
}

export function isMuted(): boolean {
  return muted;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getSoftClipCurve(): Float32Array<ArrayBuffer> {
  if (softClipCurve) return softClipCurve;
  const len = 256;
  const buf = new ArrayBuffer(len * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < len; i++) {
    const x = (i * 2) / (len - 1) - 1;
    curve[i] = Math.tanh(2.2 * x);
  }
  softClipCurve = curve;
  return curve;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtor) return null;

  try {
    const ac = new AudioCtor();
    const master = ac.createGain();
    master.gain.value = masterVolume;

    const comp = ac.createDynamicsCompressor();
    if (comp.threshold) comp.threshold.value = -10;
    if (comp.knee) comp.knee.value = 12;
    if (comp.ratio) comp.ratio.value = 8;
    if (comp.attack) comp.attack.value = 0.002;
    if (comp.release) comp.release.value = 0.12;

    master.connect(comp);
    comp.connect(ac.destination);

    // Pre-bake 1.2s stereo noise buffer once per AudioContext
    const sampleRate = ac.sampleRate || 44100;
    const frameCount = Math.max(1024, Math.floor(sampleRate * NOISE_DURATION_SEC));
    const noise = ac.createBuffer(2, frameCount, sampleRate);
    const rand = createMulberry32(0x5a014000);
    for (let ch = 0; ch < 2; ch++) {
      const data = noise.getChannelData(ch);
      for (let i = 0; i < frameCount; i++) {
        data[i] = rand() * 2 - 1;
      }
    }

    ac.onstatechange = () => {
      if (ac.state !== "running") {
        audioUnlocked = false;
      }
    };

    ctx = ac;
    masterGainNode = master;
    compressorNode = comp;
    cachedNoiseBuffer = noise;
    return ac;
  } catch {
    return null;
  }
}

export function unlockAudio(): void {
  if (typeof window === "undefined") return;
  if (!nativePrefsBootSynced) {
    nativePrefsBootSynced = true;
    setNativeAudioPrefs(muted, hapticMode);
  }
  const ac = getOrCreateAudioContext();
  if (!ac) return;
  if (ac.state === "running") {
    audioUnlocked = true;
    return;
  }
  ac.resume()
    .then(() => {
      if (ac.state === "running") {
        audioUnlocked = true;
        try {
          const silentBuf = ac.createBuffer(1, 1, ac.sampleRate || 44100);
          const src = ac.createBufferSource();
          src.buffer = silentBuf;
          src.connect(masterGainNode ?? ac.destination);
          src.onended = () => {
            try {
              src.disconnect();
            } catch {
              // ignore
            }
          };
          src.start(0);
        } catch {
          // ignore
        }
      }
    })
    .catch(() => {
      audioUnlocked = false;
    });
}

function installAudioUnlockers(): void {
  if (listenersInstalled || typeof window === "undefined") return;
  listenersInstalled = true;

  if (!nativePrefsBootSynced) {
    nativePrefsBootSynced = true;
    setNativeAudioPrefs(muted, hapticMode);
  }

  const handleGesture = () => {
    if (!audioUnlocked || !ctx || ctx.state !== "running") {
      unlockAudio();
    }
  };

  const handleVisibility = () => {
    if (document.hidden || (ctx && ctx.state !== "running")) {
      audioUnlocked = false;
    }
  };

  const handleNativeResume = () => {
    if (ctx && ctx.state === "suspended") {
      audioUnlocked = false;
      ctx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", handleGesture, { capture: true, passive: true });
  window.addEventListener("touchstart", handleGesture, { capture: true, passive: true });
  window.addEventListener("keydown", handleGesture, { capture: true, passive: true });
  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("pageshow", handleVisibility);
  window.addEventListener("monarch:resume", handleNativeResume);
}

if (typeof window !== "undefined") {
  installAudioUnlockers();
}

function getRunningContext(): AudioContext | null {
  if (muted) return null;
  if (typeof document !== "undefined" && document.hidden) return null;
  const ac = getOrCreateAudioContext();
  if (!ac || ac.state !== "running" || !masterGainNode) {
    return null;
  }
  if (masterGainNode.gain.value !== masterVolume) {
    try {
      masterGainNode.gain.setValueAtTime(masterVolume, ac.currentTime);
    } catch {
      masterGainNode.gain.value = masterVolume;
    }
  }
  return ac;
}

export function isAudioRunning(): boolean {
  return Boolean(ctx && ctx.state === "running");
}

function connectDestination(ac: AudioContext): AudioNode {
  return masterGainNode ?? compressorNode ?? ac.destination;
}

function createPanNode(ac: AudioContext, pan: number | undefined, target: AudioNode): AudioNode {
  if (
    typeof pan !== "number" ||
    pan === 0 ||
    typeof ac.createStereoPanner !== "function"
  ) {
    return target;
  }
  const panner = ac.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  panner.connect(target);
  return panner;
}

function trackVoiceLifecycle(
  source: AudioScheduledSourceNode,
  nodesToDisconnect: AudioNode[]
): boolean {
  if (activeVoices >= MAX_VOICES) {
    return false;
  }
  activeVoices += 1;
  source.onended = () => {
    activeVoices = Math.max(0, activeVoices - 1);
    for (const node of nodesToDisconnect) {
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
  };
  return true;
}

interface ToneOptions {
  freq: number;
  endFreq?: number;
  type?: OscillatorType;
  startOffset?: number;
  duration: number;
  peakGain: number;
  attack?: number;
  pan?: number;
  filterType?: BiquadFilterType;
  filterFreq?: number;
  filterEndFreq?: number;
  filterQ?: number;
  fmRatio?: number;
  fmModGainStart?: number;
  fmModGainEnd?: number;
  useSoftClip?: boolean;
}

function scheduleTone(ac: AudioContext, opts: ToneOptions): void {
  if (ac.state !== "running") return;
  if (activeVoices >= MAX_VOICES) return;

  const start = ac.currentTime + (opts.startOffset ?? 0);
  const dur = Math.max(0.02, opts.duration);
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const cleanup: AudioNode[] = [osc, gain];

  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(Math.max(20, opts.freq), start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + dur);
  }

  let modOsc: OscillatorNode | null = null;
  let modGain: GainNode | null = null;
  if (opts.fmRatio && opts.fmModGainStart && opts.fmModGainStart > 0 && activeVoices + 1 < MAX_VOICES) {
    modOsc = ac.createOscillator();
    modGain = ac.createGain();
    modOsc.type = "sine";
    modOsc.frequency.setValueAtTime(Math.max(20, opts.freq * opts.fmRatio), start);
    if (opts.endFreq && opts.endFreq !== opts.freq) {
      modOsc.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.endFreq * opts.fmRatio),
        start + dur
      );
    }
    modGain.gain.setValueAtTime(opts.fmModGainStart, start);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(0.5, opts.fmModGainEnd ?? 5),
      start + dur * 0.85
    );
    modOsc.connect(modGain);
    modGain.connect(osc.frequency);
    cleanup.push(modOsc, modGain);
  }

  const attack = Math.min(opts.attack ?? 0.008, dur * 0.4);
  const safePeak = Math.max(0.0002, Math.min(0.35, opts.peakGain));
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(safePeak, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

  let tail: AudioNode = gain;
  osc.connect(gain);

  if (opts.useSoftClip && typeof ac.createWaveShaper === "function") {
    const shaper = ac.createWaveShaper();
    shaper.curve = getSoftClipCurve();
    shaper.oversample = "2x";
    tail.connect(shaper);
    tail = shaper;
    cleanup.push(shaper);
  }

  if (opts.filterType && opts.filterFreq) {
    const filter = ac.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(opts.filterFreq, start);
    if (opts.filterEndFreq && opts.filterEndFreq !== opts.filterFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.filterEndFreq),
        start + dur * 0.8
      );
    }
    if (typeof opts.filterQ === "number") {
      filter.Q.value = opts.filterQ;
    }
    tail.connect(filter);
    tail = filter;
    cleanup.push(filter);
  }

  const out = createPanNode(ac, opts.pan, connectDestination(ac));
  if (out !== connectDestination(ac)) cleanup.push(out);
  tail.connect(out);

  if (!trackVoiceLifecycle(osc, cleanup)) {
    for (const n of cleanup) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    return;
  }

  osc.start(start);
  osc.stop(start + dur + 0.015);
  if (modOsc) {
    if (trackVoiceLifecycle(modOsc, [modOsc])) {
      modOsc.start(start);
      modOsc.stop(start + dur + 0.015);
    }
  }
}

interface NoiseOptions {
  startOffset?: number;
  duration: number;
  peakGain: number;
  attack?: number;
  filterType: BiquadFilterType;
  filterFreq: number;
  filterMidFreq?: number;
  filterEndFreq?: number;
  filterQ?: number;
  pan?: number;
  endPan?: number;
  hardGate?: boolean;
}

function scheduleNoise(ac: AudioContext, opts: NoiseOptions): void {
  if (ac.state !== "running" || !cachedNoiseBuffer) return;
  if (activeVoices >= MAX_VOICES) return;

  const start = ac.currentTime + (opts.startOffset ?? 0);
  const dur = Math.max(0.012, Math.min(NOISE_DURATION_SEC, opts.duration));
  const src = ac.createBufferSource();
  src.buffer = cachedNoiseBuffer;

  const filter = ac.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.setValueAtTime(Math.max(40, opts.filterFreq), start);
  if (opts.filterMidFreq) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.filterMidFreq),
      start + dur * 0.45
    );
  }
  if (opts.filterEndFreq) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.filterEndFreq),
      start + dur
    );
  }
  if (typeof opts.filterQ === "number") {
    filter.Q.value = opts.filterQ;
  }

  const gain = ac.createGain();
  const safePeak = Math.max(0.0002, Math.min(0.3, opts.peakGain));
  const attack = Math.min(opts.attack ?? 0.004, dur * 0.5);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(safePeak, start + attack);
  if (opts.hardGate) {
    gain.gain.setValueAtTime(safePeak, start + dur * 0.85);
    gain.gain.linearRampToValueAtTime(0.0001, start + dur);
  } else {
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  }

  const cleanup: AudioNode[] = [src, filter, gain];
  src.connect(filter);
  filter.connect(gain);

  let out: AudioNode = connectDestination(ac);
  if (typeof ac.createStereoPanner === "function" && (opts.pan !== undefined || opts.endPan !== undefined)) {
    const panner = ac.createStereoPanner();
    panner.pan.setValueAtTime(opts.pan ?? 0, start);
    if (opts.endPan !== undefined && opts.endPan !== opts.pan) {
      panner.pan.linearRampToValueAtTime(opts.endPan, start + dur);
    }
    panner.connect(out);
    out = panner;
    cleanup.push(panner);
  }

  gain.connect(out);

  if (!trackVoiceLifecycle(src, cleanup)) {
    for (const n of cleanup) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    return;
  }

  src.start(start, 0, dur + 0.01);
}

// --- 10+ S25-Speaker-Tuned Procedural Cues ---

export function playSystemPing(): void {
  haptic("tick");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Op1: C6 FM Glass Bell (ratio 2.756)
    scheduleTone(ac, {
      freq: 1046.5,
      type: "sine",
      duration: 0.24,
      peakGain: 0.14,
      attack: 0.002,
      fmRatio: 2.756,
      fmModGainStart: 420,
      fmModGainEnd: 10,
    });
    // Op2: +18ms G6/G7 shimmer through HPF 700 Hz
    scheduleTone(ac, {
      freq: 1567.98,
      type: "sine",
      startOffset: 0.018,
      duration: 0.28,
      peakGain: 0.08,
      attack: 0.004,
      pan: 0.18,
      filterType: "highpass",
      filterFreq: 700,
    });
    scheduleTone(ac, {
      freq: 3135.96,
      type: "sine",
      startOffset: 0.018,
      duration: 0.22,
      peakGain: 0.035,
      attack: 0.004,
      pan: 0.18,
      filterType: "highpass",
      filterFreq: 700,
    });
  } catch {
    // audio optional
  }
}

export function playDailyQuestOpen(): void {
  haptic("tick");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // 3-step E5-B5-F#6 crystalline FM chime
    const notes = [659.25, 987.77, 1479.98];
    notes.forEach((freq, idx) => {
      scheduleTone(ac, {
        freq,
        type: "sine",
        startOffset: idx * 0.045,
        duration: 0.24,
        peakGain: 0.11,
        attack: 0.003,
        fmRatio: 2.756,
        fmModGainStart: 260,
        fmModGainEnd: 8,
      });
    });
  } catch {
    // audio optional
  }
}

export function playSetLock(): void {
  haptic("set");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Layer A: 165 -> 52 Hz pitch drop through tanh(2.2x) soft-clip for S25 speaker punch
    scheduleTone(ac, {
      freq: 165,
      endFreq: 52,
      type: "sine",
      duration: 0.13,
      peakGain: 0.24,
      attack: 0.002,
      useSoftClip: true,
    });
    // Layer B: Iron latch noise transient (BPF 1150 Hz, Q 3.5)
    scheduleNoise(ac, {
      duration: 0.025,
      peakGain: 0.11,
      attack: 0.001,
      filterType: "bandpass",
      filterFreq: 1150,
      filterQ: 3.5,
    });
    // Layer C: Crisp D6 lock confirm (+16ms)
    scheduleTone(ac, {
      freq: 1174.66,
      type: "sine",
      startOffset: 0.016,
      duration: 0.07,
      peakGain: 0.08,
      attack: 0.002,
    });
  } catch {
    // audio optional
  }
}

export function playOmadSeal(): void {
  haptic("omad_seal");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    const night = isNightGuardHour();
    const lpfHz = night ? 720 : 950;
    const gainScale = night ? 0.6 : 1.0;

    // Layer A: Obsidian detent (<= 0.10 peak gain, <= 200ms total)
    scheduleTone(ac, {
      freq: 240,
      endFreq: 95,
      type: "triangle",
      duration: 0.032,
      peakGain: 0.09 * gainScale,
      attack: 0.002,
      filterType: "lowpass",
      filterFreq: lpfHz,
    });
    scheduleNoise(ac, {
      duration: 0.015,
      peakGain: 0.05 * gainScale,
      attack: 0.001,
      filterType: "bandpass",
      filterFreq: 850,
      filterQ: 5.0,
    });
    // Layer B: Warm restrained fifth G4 + D5 through LPF <= 950 Hz
    scheduleTone(ac, {
      freq: 392.0,
      type: "sine",
      startOffset: 0.038,
      duration: 0.16,
      peakGain: 0.065 * gainScale,
      attack: 0.008,
      filterType: "lowpass",
      filterFreq: lpfHz,
    });
    scheduleTone(ac, {
      freq: 587.33,
      type: "sine",
      startOffset: 0.038,
      duration: 0.15,
      peakGain: 0.045 * gainScale,
      attack: 0.008,
      filterType: "lowpass",
      filterFreq: lpfHz,
    });
  } catch {
    // audio optional
  }
}

export function playQuestComplete(): void {
  haptic("quest");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    const scale = isNightGuardHour() ? 0.72 : 1.0;
    const notes = [659.25, 987.77, 1479.98];
    notes.forEach((freq, idx) => {
      scheduleTone(ac, {
        freq,
        type: "sine",
        startOffset: idx * 0.05,
        duration: idx === 2 ? 0.3 : 0.18,
        peakGain: (idx === 2 ? 0.16 : 0.13) * scale,
        attack: 0.004,
        fmRatio: 2.756,
        fmModGainStart: 300,
        fmModGainEnd: 8,
      });
    });
  } catch {
    // audio optional
  }
}

export function playQuestFailed(): void {
  haptic("fail");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Calm damped LPF 520 Hz drop (zero alarm harshness)
    scheduleTone(ac, {
      freq: 196.0,
      endFreq: 138.59,
      type: "triangle",
      duration: 0.19,
      peakGain: 0.14,
      attack: 0.008,
      filterType: "lowpass",
      filterFreq: 520,
    });
  } catch {
    // audio optional
  }
}

export function playPrCrit(): void {
  haptic("pr_crit");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Layer A: Air cleave sweeping BPF + pan
    scheduleNoise(ac, {
      duration: 0.095,
      peakGain: 0.18,
      attack: 0.004,
      filterType: "bandpass",
      filterFreq: 450,
      filterMidFreq: 5400,
      filterEndFreq: 1400,
      filterQ: 4.2,
      pan: -0.45,
      endPan: 0.45,
    });
    // Layer B: Dual saw edge bite (+24ms, filtered through BPF 2800 Hz)
    scheduleTone(ac, {
      freq: 740.0,
      type: "sawtooth",
      startOffset: 0.024,
      duration: 0.11,
      peakGain: 0.11,
      attack: 0.003,
      filterType: "bandpass",
      filterFreq: 2800,
      filterQ: 6.0,
    });
    scheduleTone(ac, {
      freq: 1046.5,
      type: "sawtooth",
      startOffset: 0.024,
      duration: 0.11,
      peakGain: 0.09,
      attack: 0.003,
      filterType: "bandpass",
      filterFreq: 2800,
      filterQ: 6.0,
    });
    // Layer C: Steel ring FM 1.618 + shimmer (+48ms)
    scheduleTone(ac, {
      freq: 587.33,
      type: "sine",
      startOffset: 0.048,
      duration: 0.38,
      peakGain: 0.15,
      attack: 0.003,
      fmRatio: 1.618,
      fmModGainStart: 320,
      fmModGainEnd: 5,
    });
    scheduleTone(ac, {
      freq: 1760.0,
      type: "sine",
      startOffset: 0.048,
      duration: 0.34,
      peakGain: 0.07,
      attack: 0.004,
    });
  } catch {
    // audio optional
  }
}

export function playLevelUp(): void {
  haptic("levelup");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      scheduleTone(ac, {
        freq,
        type: idx === 3 ? "triangle" : "sine",
        startOffset: idx * 0.068,
        duration: idx === 3 ? 0.48 : 0.22,
        peakGain: idx === 3 ? 0.17 : 0.13,
        attack: 0.006,
        fmRatio: idx === 3 ? 2.0 : undefined,
        fmModGainStart: idx === 3 ? 180 : undefined,
        fmModGainEnd: 6,
      });
    });
    scheduleTone(ac, {
      freq: 2093.0,
      type: "sine",
      startOffset: 0.204,
      duration: 0.38,
      peakGain: 0.055,
      attack: 0.01,
    });
  } catch {
    // audio optional
  }
}

export function playBossShatter(): void {
  haptic("boss_shatter");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Layer A: Crater drop + low-pass noise punch
    scheduleTone(ac, {
      freq: 190,
      endFreq: 42,
      type: "sine",
      duration: 0.18,
      peakGain: 0.28,
      attack: 0.003,
      useSoftClip: true,
    });
    scheduleNoise(ac, {
      duration: 0.14,
      peakGain: 0.18,
      attack: 0.002,
      filterType: "lowpass",
      filterFreq: 320,
    });
    // Layer B: Splinter crackles (+10 / +45 / +90ms)
    [0.01, 0.045, 0.09].forEach((offset) => {
      scheduleNoise(ac, {
        startOffset: offset,
        duration: 0.03,
        peakGain: 0.11,
        attack: 0.001,
        filterType: "highpass",
        filterFreq: 2400,
      });
    });
    // Layer C: 5 Crystal FM Shards alternating stereo pans
    const shards = [1864.66, 2489.02, 3135.96, 2793.83, 4186.01];
    const pans = [-0.6, 0.55, -0.35, 0.7, 0.0];
    shards.forEach((freq, idx) => {
      scheduleTone(ac, {
        freq,
        type: "sine",
        startOffset: 0.012 + idx * 0.034,
        duration: 0.16 + idx * 0.04,
        peakGain: 0.09,
        attack: 0.002,
        pan: pans[idx],
        fmRatio: 2.41,
        fmModGainStart: 240,
        fmModGainEnd: 6,
      });
    });
  } catch {
    // audio optional
  }
}

/**
 * Restricted strictly to ariseQueue extraction ceremony ({ fromAriseQueue: true }).
 * Non-ariseQueue legacy callers are ignored safely so sub-bass ARISE never spams habits.
 */
export function playShadowArise(opts?: CueDispatchOptions): void {
  if (opts?.fromAriseQueue !== true) {
    return;
  }
  haptic("arise");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Layer A: 110ms inhale vacuum pull
    scheduleNoise(ac, {
      duration: 0.11,
      peakGain: 0.11,
      attack: 0.015,
      filterType: "bandpass",
      filterFreq: 220,
      filterEndFreq: 900,
      filterQ: 2.5,
      hardGate: true,
    });
    // Layer B: +110ms speaker-safe stacked sub anchor (55 + 110 + 165 Hz)
    scheduleTone(ac, {
      freq: 55 * 1.06,
      endFreq: 55,
      type: "sine",
      startOffset: 0.11,
      duration: 0.55,
      peakGain: 0.22,
      attack: 0.012,
    });
    scheduleTone(ac, {
      freq: 110 * 1.06,
      endFreq: 110,
      type: "triangle",
      startOffset: 0.11,
      duration: 0.48,
      peakGain: 0.16,
      attack: 0.012,
      filterType: "lowpass",
      filterFreq: 360,
    });
    scheduleTone(ac, {
      freq: 165 * 1.06,
      endFreq: 165,
      type: "sine",
      startOffset: 0.11,
      duration: 0.4,
      peakGain: 0.07,
      attack: 0.012,
    });
    // Layer C: +140ms Am9 Pad with subtle +-4 cent detune
    const pad = [220, 261.63, 329.63, 493.88];
    pad.forEach((freq, idx) => {
      scheduleTone(ac, {
        freq: freq * 0.9977,
        type: "sine",
        startOffset: 0.14 + idx * 0.025,
        duration: 0.82,
        peakGain: 0.065 / (1 + idx * 0.2),
        attack: 0.12,
        filterType: "lowpass",
        filterFreq: 420,
        filterEndFreq: 1650,
      });
    });
  } catch {
    // audio optional
  }
}

export function playRankUp(): void {
  haptic("rankup");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    const chord = [440, 554.37, 659.25, 880, 1318.51];
    chord.forEach((freq, idx) => {
      scheduleTone(ac, {
        freq,
        type: idx === 0 ? "triangle" : "sine",
        startOffset: idx * 0.045,
        duration: 0.9,
        peakGain: 0.12 / (1 + idx * 0.15),
        attack: 0.08,
        fmRatio: idx >= 3 ? 2.0 : undefined,
        fmModGainStart: idx >= 3 ? 140 : undefined,
        fmModGainEnd: 5,
      });
    });
  } catch {
    // audio optional
  }
}

export function playUrgePulse(): void {
  haptic("tick");
  const ac = getRunningContext();
  if (!ac) return;
  try {
    // Calm low-arousal breath cadence pulse (safe past 22:00 IST)
    scheduleTone(ac, {
      freq: 220,
      endFreq: 264,
      type: "sine",
      duration: 0.28,
      peakGain: 0.04,
      attack: 0.06,
      filterType: "lowpass",
      filterFreq: 550,
    });
  } catch {
    // audio optional
  }
}

// --- 25ms / 180ms Priority Cue Arbiter ---

const CUE_PRIORITY: Record<AudioCueKind, number> = {
  rank_up: 5,
  boss_shatter: 4,
  shadow_arise: 4,
  pr_crit: 3,
  level_up: 3,
  quest_complete: 2,
  omad_seal: 2,
  quest_failed: 2,
  set_lock: 1,
  system_ping: 0,
  daily_quest_open: 0,
  urge_pulse: 0,
};

function getCueCooldownMs(kind: AudioCueKind): number {
  const prio = CUE_PRIORITY[kind];
  if (prio >= 3) return 250;
  if (prio === 2) return 180;
  if (prio === 1) return 90;
  return 45;
}

function executeCueNow(kind: AudioCueKind, opts?: CueDispatchOptions): void {
  switch (kind) {
    case "system_ping":
      playSystemPing();
      return;
    case "set_lock":
      playSetLock();
      return;
    case "quest_complete":
      playQuestComplete();
      return;
    case "omad_seal":
      playOmadSeal();
      return;
    case "pr_crit":
      playPrCrit();
      return;
    case "boss_shatter":
      playBossShatter();
      return;
    case "level_up":
      playLevelUp();
      return;
    case "rank_up":
      playRankUp();
      return;
    case "shadow_arise":
      playShadowArise(opts);
      return;
    case "daily_quest_open":
      playDailyQuestOpen();
      return;
    case "quest_failed":
      playQuestFailed();
      return;
    case "urge_pulse":
      playUrgePulse();
      return;
  }
}

export function dispatchCue(kind: AudioCueKind, opts?: CueDispatchOptions): void {
  if (kind === "shadow_arise" && opts?.fromAriseQueue !== true) {
    return;
  }

  const now = Date.now();
  const prio = CUE_PRIORITY[kind];
  const lastAt = lastPlayedAt[kind] ?? 0;
  if (now - lastAt < getCueCooldownMs(kind)) {
    return;
  }

  if (now < activeLockUntilMs && prio <= activePriority) {
    return;
  }

  if (
    pendingBestKind === null ||
    prio > CUE_PRIORITY[pendingBestKind]
  ) {
    pendingBestKind = kind;
    pendingBestOpts = opts;
  }

  if (typeof window === "undefined") {
    const winner = pendingBestKind;
    const winnerOpts = pendingBestOpts;
    pendingBestKind = null;
    pendingBestOpts = undefined;
    if (winner) {
      activePriority = CUE_PRIORITY[winner];
      activeLockUntilMs = now + CUE_PRIORITY_LOCK_MS;
      lastPlayedAt[winner] = now;
      executeCueNow(winner, winnerOpts);
    }
    return;
  }

  if (pendingTimer !== null) {
    return;
  }

  pendingTimer = window.setTimeout(() => {
    pendingTimer = null;
    const winner = pendingBestKind;
    const winnerOpts = pendingBestOpts;
    pendingBestKind = null;
    pendingBestOpts = undefined;
    if (!winner) return;

    const flushNow = Date.now();
    const winnerPrio = CUE_PRIORITY[winner];
    if (flushNow < activeLockUntilMs && winnerPrio <= activePriority) {
      return;
    }
    activePriority = winnerPrio;
    activeLockUntilMs = flushNow + CUE_PRIORITY_LOCK_MS;
    lastPlayedAt[winner] = flushNow;
    executeCueNow(winner, winnerOpts);
  }, CUE_COALESCE_MS);
}
