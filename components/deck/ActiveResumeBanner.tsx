"use client";

import Link from "next/link";
import { Play, Pause, Flame } from "lucide-react";
import { formatSplitTitle } from "@/components/deck/GateCard";
import { type ActiveWorkoutSession } from "@/lib/monarch-store";
import { SPLITS } from "@/lib/catalog/workouts";

export interface ActiveResumeBannerProps {
  activeSession: ActiveWorkoutSession;
  onDiscard?: () => void;
  onResume?: () => void;
}

export function ActiveResumeBanner({ activeSession, onResume }: ActiveResumeBannerProps) {
  const splitLabel =
    SPLITS.find((s) => s.id === activeSession.split)?.shortLabel ??
    formatSplitTitle(activeSession.split);
  const doneSets = Object.values(activeSession.completedSets ?? {}).reduce(
    (acc, arr) => acc + arr.filter(Boolean).length,
    0
  );
  const totalSets = Object.values(activeSession.completedSets ?? {}).reduce(
    (acc, arr) => acc + arr.length,
    0
  );
  const isPaused = Boolean(activeSession.pausedAtMs);

  const inner = (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="pointer-events-none flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
          {isPaused ? <Pause className="h-4 w-4" /> : <Flame className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[10px] font-bold tracking-[0.12em] uppercase text-emerald-300">
            {isPaused ? "ACTIVE RAID PAUSED" : "GATE IN PROGRESS"}
          </div>
          <div className="truncate text-[13px] font-bold text-[var(--text-1)]">
            {splitLabel} - {doneSets}/{Math.max(1, totalSets)} sets locked
          </div>
        </div>
      </div>
      <span className="pointer-events-none inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 font-mono text-[11px] font-bold tracking-wider uppercase text-emerald-200">
        <Play className="h-3.5 w-3.5" />
        RESUME
      </span>
    </>
  );

  if (onResume) {
    return (
      <button
        type="button"
        onClick={onResume}
        className="sys-panel flex min-h-[48px] w-full items-center justify-between gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-950/25 px-3 py-2 text-left transition active:scale-[0.99]"
      >
        {inner}
      </button>
    );
  }

  return (
    <Link
      href="/?sheet=gate"
      className="sys-panel flex min-h-[48px] items-center justify-between gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-950/25 px-3 py-2 text-left transition active:scale-[0.99]"
    >
      {inner}
    </Link>
  );
}
