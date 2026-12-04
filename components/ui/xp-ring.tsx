"use client";

import { motion, useReducedMotion } from "framer-motion";

interface XPRingProps {
  level: number;
  xpProgress: number; // 0-1
  rank: string;
  size?: number;
}

export function XPRing({ level, xpProgress, rank, size = 140 }: XPRingProps) {
  const reducedMotion = useReducedMotion();
  const clamped = Number.isFinite(xpProgress) ? Math.max(0, Math.min(1, xpProgress)) : 0;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped);
  const center = size / 2;

  return (
    <div
      role="img"
      aria-label={`Level ${level} ${rank}, ${Math.round(clamped * 100)}% progress`}
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--sys-accent)"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={reducedMotion ? false : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={
            reducedMotion
              ? { duration: 0.14 }
              : { duration: 0.85, ease: [0.16, 1, 0.3, 1] }
          }
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <span className="font-[family-name:var(--font-geist-mono)] num-tabular text-2xl font-semibold text-[var(--text-primary)]">
          {level}
        </span>
        <span className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
          {rank}
        </span>
      </div>
    </div>
  );
}
