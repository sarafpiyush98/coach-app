"use client";

import { useId, useState, type MouseEvent } from "react";
import type { WeightSeriesPoint } from "@/lib/weight-engine";

interface WeightTrendChartProps {
  series: WeightSeriesPoint[];
  height?: number;
  compact?: boolean;
}

export function WeightTrendChart({
  series,
  height = 148,
  compact = false,
}: WeightTrendChartProps) {
  const gradientId = useId();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (!series || series.length === 0) return null;

  const width = 360;
  const padL = compact ? 10 : 34;
  const padR = 12;
  const padT = 14;
  const padB = compact ? 14 : 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const vals: number[] = [];
  for (const pt of series) {
    vals.push(pt.ema);
    if (pt.raw !== null) vals.push(pt.raw);
  }
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(rawMax - rawMin, 2.0);
  const minY = Math.floor((rawMin - span * 0.18) * 10) / 10;
  const maxY = Math.ceil((rawMax + span * 0.18) * 10) / 10;
  const yRange = Math.max(maxY - minY, 1);

  const xForIdx = (i: number) =>
    series.length === 1
      ? padL + plotW / 2
      : padL + (i / (series.length - 1)) * plotW;

  const yForVal = (v: number) =>
    padT + plotH - ((v - minY) / yRange) * plotH;

  const emaPoints = series
    .map((pt, i) => `${xForIdx(i).toFixed(1)},${yForVal(pt.ema).toFixed(1)}`)
    .join(" ");

  const midY = Math.round(((minY + maxY) / 2) * 10) / 10;
  const gridVals = [maxY, midY, minY];

  const firstLabel = series[0]?.date.slice(5) ?? "";
  const midLabel = series[Math.floor(series.length / 2)]?.date.slice(5) ?? "";
  const lastLabel = series[series.length - 1]?.date.slice(5) ?? "";

  const activeIdx =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < series.length
      ? selectedIdx
      : null;
  const activePt = activeIdx !== null ? series[activeIdx] : null;

  const handlePlotClick = (e: MouseEvent<SVGSVGElement>) => {
    if (compact || series.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const viewX = ((e.clientX - rect.left) / rect.width) * width;
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < series.length; i++) {
      const dist = Math.abs(xForIdx(i) - viewX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setSelectedIdx((prev) => (prev === bestIdx ? null : bestIdx));
  };

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`w-full h-auto block ${!compact ? "cursor-pointer select-none" : ""}`}
        role="img"
        aria-label="14-day raw vs trend weight chart"
        onClick={handlePlotClick}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--sys-accent)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--sys-accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {gridVals.map((gv, i) => {
          const y = yForVal(gv);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
              />
              {!compact && (
                <text
                  x={padL - 5}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--text-muted)"
                  fontSize="9"
                  fontFamily="var(--font-geist-mono)"
                >
                  {gv.toFixed(1)}
                </text>
              )}
            </g>
          );
        })}

        {/* Subtle area fill under EMA */}
        {series.length > 1 && (
          <polygon
            points={`${xForIdx(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${emaPoints} ${xForIdx(
              series.length - 1
            ).toFixed(1)},${(padT + plotH).toFixed(1)}`}
            fill={`url(#${gradientId})`}
          />
        )}

        {/* Continuous EMA Trend Line */}
        <polyline
          fill="none"
          stroke="var(--sys-accent)"
          strokeWidth={2.2}
          strokeLinejoin="round"
          strokeLinecap="round"
          points={emaPoints}
        />

        {/* Selected crosshair guide */}
        {activeIdx !== null && activePt && (
          <line
            x1={xForIdx(activeIdx)}
            y1={padT}
            x2={xForIdx(activeIdx)}
            y2={padT + plotH}
            stroke="var(--sys-accent)"
            strokeOpacity={0.45}
            strokeWidth={1.2}
            strokeDasharray="2 2"
          />
        )}

        {/* Raw weigh-in dots (highlighting swings vs trend) */}
        {series.map((pt, i) => {
          if (pt.raw === null) return null;
          const x = xForIdx(i);
          const y = yForVal(pt.raw);
          const diff = pt.raw - pt.ema;
          const dotColor =
            diff >= 1.2
              ? "var(--warning)"
              : diff <= -1.0
                ? "var(--success)"
                : "var(--text-primary)";
          const isSelected = activeIdx === i;
          return (
            <g key={pt.date}>
              <line
                x1={x}
                y1={y}
                x2={x}
                y2={yForVal(pt.ema)}
                stroke="var(--border-subtle)"
                strokeWidth={1}
              />
              <circle
                cx={x}
                cy={y}
                r={compact ? 3 : isSelected ? 4.8 : 3.5}
                fill={dotColor}
                stroke="var(--surface-0)"
                strokeWidth={1.4}
              />
            </g>
          );
        })}

        {activeIdx !== null && activePt && (
          <circle
            cx={xForIdx(activeIdx)}
            cy={yForVal(activePt.ema)}
            r={4}
            fill="var(--sys-accent)"
            stroke="var(--surface-0)"
            strokeWidth={1.4}
          />
        )}

        {!compact && (
          <>
            <text
              x={padL}
              y={height - 5}
              textAnchor="start"
              fill="var(--text-muted)"
              fontSize="9"
              fontFamily="var(--font-geist-mono)"
            >
              {firstLabel}
            </text>
            <text
              x={padL + plotW / 2}
              y={height - 5}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="9"
              fontFamily="var(--font-geist-mono)"
            >
              {midLabel}
            </text>
            <text
              x={width - padR}
              y={height - 5}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize="9"
              fontFamily="var(--font-geist-mono)"
            >
              {lastLabel}
            </text>
          </>
        )}
      </svg>

      {!compact && activePt && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-1)]/80 px-2.5 py-1 text-[11px] font-mono">
          <div className="min-w-0 truncate text-[var(--text-secondary)]">
            <span className="font-bold text-[var(--text-primary)]">{activePt.date}</span>
            {" - "}EMA{" "}
            <span className="text-[var(--sys-accent-text,var(--sys-accent))] font-bold">
              {activePt.ema.toFixed(1)} kg
            </span>
            {" | "}Scale{" "}
            <span className="font-semibold text-[var(--text-primary)]">
              {activePt.raw !== null ? `${activePt.raw.toFixed(1)} kg` : "--"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedIdx(null)}
            className="min-h-[44px] min-w-[44px] shrink-0 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
