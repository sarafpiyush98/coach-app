"use client";

import type { BossAuraCanvasProps } from "./vfx-types";

// Zero-idle-RAF SVG + CSS opacity aura & one-shot burst shell (Cut Room S1).
const PHASE_STYLES: Record<
  NonNullable<BossAuraCanvasProps["phase"]>,
  { glow: string; ring: string; tick: string }
> = {
  ARMORED: {
    glow: "rgba(var(--sys-rgb), 0.24)",
    ring: "rgba(var(--sys-rgb), 0.45)",
    tick: "rgba(var(--sys-rgb), 0.32)",
  },
  ENRAGED: {
    glow: "rgba(244, 63, 94, 0.24)",
    ring: "rgba(251, 113, 133, 0.68)",
    tick: "rgba(251, 113, 133, 0.42)",
  },
  EXECUTION_WINDOW: {
    glow: "rgba(250, 204, 21, 0.30)",
    ring: "rgba(253, 224, 71, 0.82)",
    tick: "rgba(253, 224, 71, 0.52)",
  },
};

const TICK_ANGLES = Array.from({ length: 24 }, (_, idx) => idx * 15);

export function BossAuraCanvas({
  sigil,
  phase = "ARMORED",
  armorTier = "INTACT",
  armorBroken = false,
  burstKey = 0,
  size = 112,
  className = "",
}: BossAuraCanvasProps) {
  const broken = armorBroken || armorTier === "CRACKED" || armorTier === "SHATTERED";
  const palette = PHASE_STYLES[phase] ?? PHASE_STYLES.ARMORED;
  const outerStroke = broken ? "rgba(74, 222, 128, 0.65)" : palette.ring;

  const posClass = /\b(absolute|fixed|sticky)\b/.test(className) ? "" : "relative";

  return (
    <div
      aria-hidden="true"
      data-boss-sigil={sigil}
      data-boss-phase={phase}
      data-armor-broken={broken ? "1" : "0"}
      style={{
        width: size,
        height: size,
      }}
      className={`pointer-events-none ${posClass} inline-flex items-center justify-center ${className}`}
    >
      {/* Static / opacity-transition radial aura (0% idle RAF) */}
      <span
        className="absolute inset-0 rounded-full transition-opacity duration-500"
        style={{
          background: `radial-gradient(circle, ${palette.glow} 0%, transparent 72%)`,
        }}
      />

      {/* Crisp static SVG containment reticle */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        className="relative w-full h-full"
      >
        <circle
          cx="50"
          cy="50"
          r="45"
          stroke={outerStroke}
          strokeWidth={broken ? "1.35" : "1.1"}
          strokeDasharray={broken ? "9 4 5 4" : undefined}
        />
        <circle
          cx="50"
          cy="50"
          r="37"
          stroke={palette.tick}
          strokeWidth="0.8"
          strokeDasharray="3 5"
        />
        {TICK_ANGLES.map((deg) => {
          const rad = (deg * Math.PI) / 180;
          const r1 = deg % 90 === 0 ? 39 : 41.5;
          const r2 = 45;
          const x1 = (50 + r1 * Math.cos(rad)).toFixed(2);
          const y1 = (50 + r1 * Math.sin(rad)).toFixed(2);
          const x2 = (50 + r2 * Math.cos(rad)).toFixed(2);
          const y2 = (50 + r2 * Math.sin(rad)).toFixed(2);
          return (
            <line
              key={deg}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={outerStroke}
              strokeWidth={deg % 90 === 0 ? "1.3" : "0.75"}
            />
          );
        })}
      </svg>

      {/* One-shot CSS burst ring keyed by burstKey (GPU scale + opacity only) */}
      {burstKey > 0 && (
        <span
          key={burstKey}
          className="boss-aura-burst-ring motion-reduce:animate-none absolute inset-1 rounded-full border pointer-events-none"
          style={{
            borderColor: broken ? "rgba(74, 222, 128, 0.85)" : palette.ring,
          }}
        />
      )}
    </div>
  );
}
