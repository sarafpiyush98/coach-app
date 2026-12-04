/**
 * System Dual-Voice Registry & Banned-Pattern Guard (Monarch v4.0)
 * Register 1: Cool clinical System messages ("[SYSTEM] ...", "[ ! ... ]", objective stats)
 * Register 2: Dry Shadow whispers (60-80 char lines, zero bloat, zero fluff)
 */

import type { ShadowId } from "./store/types";

export const VOICE_BANNED_PATTERNS: RegExp[] = [
  /\u2014/, // Unicode em-dash
  /\u2013/, // Unicode en-dash
  /\u2190|\u2192|\u2194/, // Unicode arrows
  /\bguilt\b/i,
  /\bTank\b/,
  /\bIgris Shield\b/i,
  /\bKnight Slayer\b/i,
  /\bTitan of CG\b/i,
  /\bShadow Poison\b/i,
  /HOW DID THAT FEEL\?/i,
];

export function containsBannedVoicePattern(text: string): boolean {
  if (!text) return false;
  return VOICE_BANNED_PATTERNS.some((re) => re.test(text));
}

export function sanitizeToAsciiSystemText(raw: string): string {
  return String(raw || "")
    .replace(/\u2014/g, " - ")
    .replace(/\u2013/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u2194/g, "<->")
    .replace(/guilt-free/gi, "low-stress")
    .replace(/guilt/gi, "stress")
    .trim();
}

export const SHADOW_QUOTES: Record<ShadowId, string[]> = {
  igris: [
    "Steel discipline holds your line when travel bends the clock.",
    "One missed dusk does not break a clean sovereign week.",
  ],
  iron: [
    "Heavy iron answers only clean form and patient progression.",
    "Rack steady. Lock each rep before adding the next jump.",
  ],
  greed: [
    "Clean window sealed. Every surplus rupee and kcal accounted.",
    "Precision fuel builds armor that late-night impulse never buys.",
  ],
  kaisel: [
    "...",
    "*wings fold silent above the track*",
  ],
  vulcan: [
    "Compound metal rewards braced ribs, straps, and honest reps.",
    "Forge output across every primary hinge, push, and pull.",
  ],
  bellion: [
    "Sovereign standards accept only verified compound breakthroughs.",
    "Earned strength cuts through fatigue without sacrificing form.",
  ],
};

export function pickShadowQuote(id: ShadowId, seed = 0): string {
  const pool = SHADOW_QUOTES[id] ?? SHADOW_QUOTES.igris;
  return pool[Math.abs(seed) % pool.length] ?? pool[0];
}
