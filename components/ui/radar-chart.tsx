"use client";

import { motion, useReducedMotion } from "framer-motion";

interface RadarChartProps {
  stats: {
    label: string;
    value: number;
    max: number;
    displayValue?: number | string;
    color?: string;
  }[];
  size?: number;
}

export function RadarChart({ stats, size = 220 }: RadarChartProps) {
  const reducedMotion = useReducedMotion();
  const cx = size / 2;
  const cy = size / 2;
  const radius = Math.max(24, size / 2 - 30);
  const n = Math.max(1, stats.length);

  function angle(i: number) {
    return (Math.PI * 2 * i) / n - Math.PI / 2;
  }

  function point(i: number, fraction: number) {
    const a = angle(i);
    return {
      x: cx + radius * fraction * Math.cos(a),
      y: cy + radius * fraction * Math.sin(a),
    };
  }

  function polygonPath(fraction: number) {
    return stats
      .map((_, i) => {
        const p = point(i, fraction);
        return `${p.x},${p.y}`;
      })
      .join(" ");
  }

  const dataPath = stats
    .map((s, i) => {
      const rawFrac = s.max > 0 ? s.value / s.max : 0;
      const frac = Number.isFinite(rawFrac) ? Math.max(0, Math.min(rawFrac, 1)) : 0;
      const p = point(i, frac);
      return `${p.x},${p.y}`;
    })
    .join(" ");

  const gridLevels = [0.33, 0.66, 1];
  const labelOffset = 16;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Monarch 5-stat radar"
      className="overflow-visible"
    >
      <title>Monarch 5-stat radar</title>
      {gridLevels.map((level) => (
        <polygon
          key={level}
          points={polygonPath(level)}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth={1}
        />
      ))}

      {stats.map((_, i) => {
        const p = point(i, 1);
        return (
          <line
            key={`axis-${i}`}
            x1={cx}
            y1={cy}
            x2={p.x}
            y2={p.y}
            stroke="var(--surface-3)"
            strokeWidth={1}
          />
        );
      })}

      <motion.polygon
        points={dataPath}
        fill="var(--sys-accent)"
        fillOpacity={0.16}
        stroke="var(--sys-accent-text, var(--sys-accent))"
        strokeOpacity={0.72}
        strokeWidth={1.5}
        initial={reducedMotion ? false : { opacity: 0, scale: 0.72 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={
          reducedMotion
            ? { duration: 0.14 }
            : { duration: 0.52, ease: [0.25, 1, 0.5, 1] }
        }
        style={{ transformOrigin: `${cx}px ${cy}px` }}
      />

      {stats.map((s, i) => {
        const a = angle(i);
        const lx = cx + (radius + labelOffset) * Math.cos(a);
        const ly = cy + (radius + labelOffset) * Math.sin(a);
        const textAnchor =
          Math.abs(Math.cos(a)) < 0.1
            ? "middle"
            : Math.cos(a) > 0
              ? "start"
              : "end";
        const dy = Math.sin(a) > 0.3 ? 14 : Math.sin(a) < -0.3 ? -4 : 4;

        return (
          <g key={s.label}>
            <text
              x={lx}
              y={ly + dy - 5}
              textAnchor={textAnchor}
              className={s.color ? undefined : "fill-[var(--text-muted)]"}
              style={{
                fill: s.color ?? undefined,
                fontSize: "10px",
                fontFamily: "var(--font-rajdhani)",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.05em",
              }}
            >
              {s.label}
            </text>
            <text
              x={lx}
              y={ly + dy + 8}
              textAnchor={textAnchor}
              className="fill-[var(--text-secondary)]"
              style={{
                fontSize: "11px",
                fontFamily: "var(--font-geist-mono)",
                fontWeight: 600,
                fontVariantNumeric: "tabular-nums",
                fontFeatureSettings: '"tnum" 1, "liga" 0, "calt" 0',
              }}
            >
              {s.displayValue ?? s.value}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
