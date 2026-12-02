import { isNativeApk, nativeHaptic } from "@/lib/native-bridge";

let ctx: AudioContext | null = null;
let muted = false;

if (typeof window !== "undefined") {
  muted = localStorage.getItem("system-muted") === "true";
}

export type HapticKind = "tick" | "set" | "seal" | "quest" | "levelup";

const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  tick: 12,
  set: 30,
  seal: [35, 40, 80],
  quest: [35, 30, 55],
  levelup: [55, 35, 55, 35, 130],
};

export function haptic(kind: HapticKind) {
  if (isNativeApk() && nativeHaptic(kind)) {
    return;
  }
  if (typeof navigator === "undefined") return;
  try {
    navigator.vibrate?.(HAPTIC_PATTERNS[kind]);
  } catch {
    // haptics optional
  }
}

export function toggleMute(): boolean {
  muted = !muted;
  if (typeof window !== "undefined") {
    localStorage.setItem("system-muted", String(muted));
    window.dispatchEvent(new Event("monarch-mute-change"));
  }
  return muted;
}

export function isMuted(): boolean {
  return muted;
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtor) return null;
  if (!ctx) {
    ctx = new AudioCtor();
  }
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function scheduleTone(
  ac: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    startOffset?: number;
    duration: number;
    peakGain: number;
    attack?: number;
  }
) {
  const start = ac.currentTime + (opts.startOffset ?? 0);
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(opts.freq, start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(opts.endFreq, start + opts.duration);
  }
  const attack = Math.min(opts.attack ?? 0.012, opts.duration * 0.4);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(opts.peakGain, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + opts.duration);
  osc.connect(gain).connect(ac.destination);
  osc.start(start);
  osc.stop(start + opts.duration + 0.01);
}

export function playSystemPing() {
  haptic("tick");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    scheduleTone(ac, { freq: 880, type: "triangle", duration: 0.13, peakGain: 0.14 });
    scheduleTone(ac, { freq: 1320, type: "sine", duration: 0.14, peakGain: 0.08, startOffset: 0.015 });
  } catch {
    // audio optional
  }
}

export function playSetLock() {
  haptic("set");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    scheduleTone(ac, { freq: 180, endFreq: 110, type: "triangle", duration: 0.085, peakGain: 0.22, attack: 0.005 });
    scheduleTone(ac, { freq: 987.77, type: "sine", duration: 0.09, peakGain: 0.1, startOffset: 0.012, attack: 0.005 });
  } catch {
    // audio optional
  }
}

export function playQuestComplete() {
  haptic("quest");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    scheduleTone(ac, { freq: 1046.5, type: "triangle", duration: 0.14, peakGain: 0.18 });
    scheduleTone(ac, { freq: 1318.51, type: "sine", duration: 0.24, peakGain: 0.18, startOffset: 0.07 });
    scheduleTone(ac, { freq: 2093, type: "sine", duration: 0.18, peakGain: 0.05, startOffset: 0.07 });
  } catch {
    // audio optional
  }
}

export function playPrCrit() {
  haptic("levelup");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    const notes = [587.33, 880, 1174.66];
    notes.forEach((f, idx) => {
      scheduleTone(ac, {
        freq: f,
        type: idx === 0 ? "triangle" : "sine",
        duration: 0.26,
        peakGain: 0.16,
        startOffset: idx * 0.055,
      });
    });
  } catch {
    // audio optional
  }
}

export function playLevelUp() {
  haptic("levelup");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      scheduleTone(ac, {
        freq: f,
        type: idx === 3 ? "triangle" : "sine",
        duration: idx === 3 ? 0.55 : 0.22,
        peakGain: idx === 3 ? 0.2 : 0.15,
        startOffset: idx * 0.075,
      });
    });
  } catch {
    // audio optional
  }
}

export function playRankUp() {
  haptic("levelup");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    const chord = [440, 554.37, 659.25, 880];
    chord.forEach((f, idx) => {
      scheduleTone(ac, {
        freq: f,
        type: idx === 0 ? "triangle" : "sine",
        duration: 1.05,
        peakGain: 0.14 / (1 + idx * 0.15),
        attack: 0.12,
        startOffset: idx * 0.04,
      });
    });
  } catch {
    // audio optional
  }
}

export function playShadowArise() {
  haptic("seal");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    scheduleTone(ac, { freq: 110, endFreq: 65, type: "triangle", duration: 0.55, peakGain: 0.22, attack: 0.02 });
    const pad = [220, 261.63, 329.63, 493.88];
    pad.forEach((f, idx) => {
      scheduleTone(ac, {
        freq: f * 0.94,
        endFreq: f,
        type: "sine",
        duration: 0.72,
        peakGain: 0.11 / (idx * 0.4 + 1),
        attack: 0.09,
        startOffset: 0.04 + idx * 0.055,
      });
    });
  } catch {
    // audio optional
  }
}

export function playDailyQuestOpen() {
  haptic("tick");
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    scheduleTone(ac, { freq: 660, type: "sine", duration: 0.14, peakGain: 0.12 });
    scheduleTone(ac, { freq: 990, type: "triangle", duration: 0.2, peakGain: 0.11, startOffset: 0.05 });
  } catch {
    // audio optional
  }
}

export function playQuestFailed() {
  if (muted) return;
  try {
    const ac = getContext();
    if (!ac) return;
    scheduleTone(ac, { freq: 220, endFreq: 165, type: "sine", duration: 0.16, peakGain: 0.2 });
  } catch {
    // audio optional
  }
}
