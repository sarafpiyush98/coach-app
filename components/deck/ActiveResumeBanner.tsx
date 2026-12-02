"use client";

import { useEffect, useMemo, useState } from "react";
import { Timer } from "lucide-react";
import { formatSplitTitle } from "@/components/deck/GateCard";
import {
  getPrescribedWorkout,
  normalizeGateRankInput,
  type ArenaId,
  type GateRankId,
  type MesocycleBlockId,
  type SplitId,
} from "@/lib/monarch-catalog";
import {
  computeWorkoutClock,
  formatRestDuration,
  isActiveSessionAliveForDate,
  type ActiveWorkoutSession,
} from "@/lib/monarch-store";

interface ActiveResumeBannerProps {
  activeSession: ActiveWorkoutSession | null;
  swappedExercises: Record<string, boolean>;
  mesocycleBlock: MesocycleBlockId;
  todayKey: string;
  onResume: (split: SplitId, arena: ArenaId, gateRank: GateRankId) => void;
}

export function ActiveResumeBanner({
  activeSession,
  swappedExercises,
  mesocycleBlock,
  todayKey,
  onResume,
}: ActiveResumeBannerProps) {
  const summary = useMemo(() => {
    if (!activeSession || !isActiveSessionAliveForDate(activeSession, todayKey)) return null;
    const exercises = getPrescribedWorkout(
      activeSession.arena,
      activeSession.split,
      activeSession.gateRank,
      mesocycleBlock
    );
    const extraSetsByEx = activeSession.extraSetsByEx ?? {};
    const bonusList = activeSession.bonusExercises ?? [];
    const totalSets =
      exercises.reduce((acc, ex) => {
        const base = swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
        return acc + Math.max(1, Math.min(6, base + (extraSetsByEx[ex.id] ?? 0)));
      }, 0) + bonusList.reduce((acc, b) => acc + b.sets.length, 0);
    const checkedSets =
      exercises.reduce((acc, ex) => {
        const base = swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
        const c = Math.max(1, Math.min(6, base + (extraSetsByEx[ex.id] ?? 0)));
        return acc + (activeSession.completedSets[ex.id] ?? []).slice(0, c).filter(Boolean).length;
      }, 0) + bonusList.reduce((acc, b) => acc + b.sets.filter((s) => s.done).length, 0);

    if (checkedSets === 0) return null;

    return {
      split: activeSession.split,
      arena: activeSession.arena,
      gateRank: normalizeGateRankInput(activeSession.gateRank as string),
      checkedSets,
      totalSets,
      isPaused: Boolean(activeSession.pausedAtMs),
    };
  }, [activeSession, swappedExercises, mesocycleBlock, todayKey]);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const shouldTick = Boolean(summary && !summary.isPaused);

  useEffect(() => {
    if (!shouldTick) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [shouldTick]);

  if (!summary || !activeSession) return null;

  const clock = computeWorkoutClock(activeSession, nowMs);

  return (
    <button
      onClick={() => onResume(summary.split, summary.arena, summary.gateRank)}
      className="w-full rounded-2xl px-4 py-3 bg-[var(--surface-1)] border border-[var(--border-accent)] flex items-center justify-between text-left"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Timer size={15} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
        <span className="text-xs font-medium text-[var(--text-primary)] truncate">
          {formatSplitTitle(summary.split)} · {formatRestDuration(clock.elapsedWorkoutSec)} ·{" "}
          {summary.checkedSets}/{summary.totalSets} sets
          {clock.elapsedRestSec !== null
            ? ` · Rest ${formatRestDuration(clock.elapsedRestSec)}`
            : ""}
          {clock.isPaused ? " (Paused)" : ""}
        </span>
      </div>
      <span className="text-xs font-semibold shrink-0" style={{ color: "var(--sys-accent)" }}>
        Resume
      </span>
    </button>
  );
}
