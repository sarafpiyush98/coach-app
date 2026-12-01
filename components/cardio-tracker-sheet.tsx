"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Trash2,
  Waves,
  Wind,
  X,
} from "lucide-react";
import {
  computeCardioTiming,
  MOVEMENT_PRESETS,
  useMonarchStore,
  type CardioActivityType,
  type CardioPhase,
  type MovementKind,
} from "@/lib/monarch-store";
import { useToastStore } from "@/components/ui/system-toast";
import { playQuestComplete, playSystemPing } from "@/lib/sounds";

interface CardioTrackerSheetProps {
  open: boolean;
  initialActivity: CardioActivityType;
  onClose: () => void;
}

function formatClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getActivityMeta(activity: CardioActivityType): {
  title: string;
  activePhaseLabel: string;
  restPhaseLabel: string;
  kind: MovementKind;
} {
  if (activity === "jog") {
    return {
      title: "Zone-2 Jog & Intervals",
      activePhaseLabel: "Run / Pace",
      restPhaseLabel: "Rest / Walk",
      kind: "zone2_jog",
    };
  }
  if (activity === "pool") {
    return {
      title: "CG Pool Swim & Rest",
      activePhaseLabel: "Swim / Laps",
      restPhaseLabel: "Wall Rest",
      kind: "cg_swim",
    };
  }
  return {
    title: "Brisk Walk & Intervals",
    activePhaseLabel: "Brisk Pace",
    restPhaseLabel: "Recovery",
    kind: "brisk_walk",
  };
}

function phaseBadgeStyle(phase: CardioPhase): string {
  if (phase === "warmup") return "bg-[#f59e0b]/20 text-[#fbbf24] border-[#f59e0b]/40";
  if (phase === "active") return "bg-[#22c55e]/20 text-[#4ade80] border-[#22c55e]/40";
  if (phase === "rest") return "bg-[#3b6cf6]/20 text-[#93c5fd] border-[#3b6cf6]/40";
  return "bg-[#8b5cf6]/20 text-[#c4b5fd] border-[#8b5cf6]/40";
}

function phaseLabel(phase: CardioPhase, activity: CardioActivityType): string {
  const meta = getActivityMeta(activity);
  if (phase === "warmup") return "Warm-Up";
  if (phase === "active") return meta.activePhaseLabel;
  if (phase === "rest") return meta.restPhaseLabel;
  return "Cool-Down";
}

export function CardioTrackerSheet({
  open,
  initialActivity,
  onClose,
}: CardioTrackerSheetProps) {
  const activeCardio = useMonarchStore((s) => s.activeCardio ?? null);
  const startCardioSession = useMonarchStore((s) => s.startCardioSession);
  const switchCardioPhase = useMonarchStore((s) => s.switchCardioPhase);
  const toggleCardioPause = useMonarchStore((s) => s.toggleCardioPause);
  const recordCardioLap = useMonarchStore((s) => s.recordCardioLap);
  const setCardioDistance = useMonarchStore((s) => s.setCardioDistance);
  const finishCardioSession = useMonarchStore((s) => s.finishCardioSession);
  const discardCardioSession = useMonarchStore((s) => s.discardCardioSession);
  const logQuickMovement = useMonarchStore((s) => s.logQuickMovement);
  const addToast = useToastStore((s) => s.add);

  const [mode, setMode] = useState<"live" | "quick">("live");
  const [overrideActivity, setOverrideActivity] = useState<CardioActivityType | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const selectedActivity = activeCardio?.activity ?? overrideActivity ?? initialActivity;

  const handleClose = useCallback(() => {
    setOverrideActivity(null);
    setMode("live");
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open || !activeCardio || activeCardio.pausedAtMs !== null) return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [open, activeCardio]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") handleClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  if (!open) return null;

  const displayActivity = selectedActivity;
  const meta = getActivityMeta(displayActivity);
  const timing = activeCardio ? computeCardioTiming(activeCardio, nowMs) : null;

  function handleStartLive() {
    setNowMs(Date.now());
    startCardioSession(displayActivity);
    playSystemPing();
  }

  function handleFinishLive() {
    const res = finishCardioSession();
    playQuestComplete();
    addToast({
      title: `+${res.verticalGainM}m VERTICAL · +${res.xpAwarded} XP`,
      message: `${meta.title} logged (${formatClock(res.totalElapsedSec)}, rest ${formatClock(res.totalRestSec)})`,
      variant: "success",
    });
    handleClose();
  }

  function handleQuickTap(minutes: number) {
    const res = logQuickMovement(meta.kind);
    playQuestComplete();
    addToast({
      title: `+${res.verticalGainM}m KILI · +${res.xpAwarded} XP`,
      message: `${minutes}m ${MOVEMENT_PRESETS[meta.kind].label} logged`,
      variant: "success",
    });
    handleClose();
  }

  const phases: CardioPhase[] = ["warmup", "active", "rest", "cooldown"];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cardio & Rest Tracker"
        className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] flex flex-col max-h-[88vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 pt-5 pb-3 border-b border-[var(--border-subtle)] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {displayActivity === "pool" ? (
                  <Waves size={16} className="text-[#60a5fa] shrink-0" />
                ) : (
                  <Wind size={16} className="text-[#4ade80] shrink-0" />
                )}
                <h3 className="text-base font-semibold text-[var(--text-primary)] truncate">
                  {meta.title}
                </h3>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Track warm-up, run/active pace, rest intervals &amp; lap splits
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-white"
              aria-label="Close cardio tracker"
            >
              <X size={16} />
            </button>
          </div>

          {/* Mode Toggle: Live Tracker vs Quick Log */}
          <div className="grid grid-cols-2 gap-1.5 bg-[var(--surface-0)] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMode("live")}
              className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                mode === "live"
                  ? "bg-[#3b6cf6] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Live Tracker
            </button>
            <button
              type="button"
              onClick={() => setMode("quick")}
              className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                mode === "quick"
                  ? "bg-[#3b6cf6] text-white"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Quick Log
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {mode === "live" ? (
            !activeCardio ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "jog", label: "Jog" },
                      { id: "walk", label: "Walk" },
                      { id: "pool", label: "Pool" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOverrideActivity(opt.id)}
                      className={`h-10 rounded-xl border text-xs font-semibold transition-colors ${
                        selectedActivity === opt.id
                          ? "bg-[#3b6cf6]/18 border-[#3b6cf6]/55 text-[#93c5fd]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="p-4 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
                    <span>4-Phase Interval Flow</span>
                    <span className="font-mono text-[#4ade80]">
                      +{MOVEMENT_PRESETS[meta.kind].verticalGainM}m Kili
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    Starts on Warm-Up, then tap Run / Rest / Cool-Down anytime to time intervals, rest recovery, laps, and pace.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleStartLive}
                  className="w-full h-12 rounded-xl bg-[#3b6cf6] hover:bg-[#2a5be6] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Play size={15} />
                  <span>Start Live {selectedActivity === "jog" ? "Jog" : selectedActivity === "pool" ? "Pool Session" : "Walk"}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Main Live Clock Card */}
                <div className="p-4 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${phaseBadgeStyle(
                        activeCardio.phase
                      )}`}
                    >
                      {phaseLabel(activeCardio.phase, activeCardio.activity)}
                      {activeCardio.pausedAtMs !== null ? " (Paused)" : ""}
                    </span>
                    <span className="font-mono tabular-nums text-xs text-[var(--text-muted)]">
                      Phase: {formatClock(timing?.currentPhaseElapsedSec ?? 0)}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between">
                    <div className="font-mono tabular-nums text-4xl font-bold tracking-tight text-[var(--text-primary)]">
                      {formatClock(timing?.totalElapsedSec ?? 0)}
                    </div>
                    <div className="text-right font-mono tabular-nums text-xs text-[var(--text-secondary)] space-y-0.5">
                      <div>Active: {formatClock(timing?.totalActiveSec ?? 0)}</div>
                      <div className="text-[#93c5fd]">
                        Rest: {formatClock(timing?.totalRestSec ?? 0)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 1-Tap Phase Switcher */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    Switch phase (auto-saves lap split)
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {phases.map((ph) => {
                      const active = activeCardio.phase === ph;
                      return (
                        <button
                          key={ph}
                          type="button"
                          onClick={() => {
                            setNowMs(Date.now());
                            switchCardioPhase(ph);
                            playSystemPing();
                          }}
                          className={`h-10 px-1 rounded-xl border text-[11px] font-semibold transition-colors truncate ${
                            active
                              ? phaseBadgeStyle(ph)
                              : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {ph === "warmup"
                            ? "Warm-Up"
                            : ph === "active"
                              ? activeCardio.activity === "pool"
                                ? "Swim"
                                : activeCardio.activity === "walk"
                                  ? "Brisk"
                                  : "Run"
                              : ph === "rest"
                                ? "Rest"
                                : "Cool-Dn"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Pause / + Lap / Distance Row */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNowMs(Date.now());
                      toggleCardioPause();
                    }}
                    className="h-10 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5"
                  >
                    {activeCardio.pausedAtMs !== null ? (
                      <>
                        <Play size={13} />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause size={13} />
                        <span>Pause</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNowMs(Date.now());
                      recordCardioLap();
                      playSystemPing();
                    }}
                    className="h-10 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5"
                  >
                    <Flag size={13} className="text-[#4ade80]" />
                    <span>+ Lap Split ({activeCardio.laps.length})</span>
                  </button>
                </div>

                {/* Optional Distance + Live Pace */}
                <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      Distance (km)
                    </p>
                    <p className="text-[11px] font-mono text-[var(--text-muted)]">
                      {timing?.paceMinPerKm
                        ? `Pace ${timing.paceMinPerKm.toFixed(1)} min/km`
                        : "Optional distance for pace"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => setCardioDistance(activeCardio.distanceKm - 0.25)}
                      className="h-8 px-2 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
                    >
                      -0.25
                    </button>
                    <span className="min-w-[46px] text-center font-semibold tabular-nums text-[var(--text-primary)]">
                      {activeCardio.distanceKm.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCardioDistance(activeCardio.distanceKm + 0.25)}
                      className="h-8 px-2 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
                    >
                      +0.25
                    </button>
                  </div>
                </div>

                {/* Lap Splits History */}
                {activeCardio.laps.length > 0 && (
                  <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1.5 max-h-36 overflow-y-auto">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      Recorded splits
                    </p>
                    {activeCardio.laps.map((lap, idx) => (
                      <div
                        key={lap.id}
                        className="flex items-center justify-between text-xs font-mono tabular-nums"
                      >
                        <span className="text-[var(--text-secondary)]">
                          #{idx + 1} · {phaseLabel(lap.phase, activeCardio.activity)}
                        </span>
                        <span className="text-[var(--text-primary)] font-semibold">
                          {formatClock(lap.durationSec)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Finish & Discard */}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      discardCardioSession();
                      addToast({
                        title: "Session discarded",
                        message: "Cardio timer cleared without logging.",
                        variant: "info",
                      });
                    }}
                    className="h-11 px-4 rounded-xl bg-[var(--surface-2)] text-xs font-medium text-[var(--text-secondary)] hover:text-white inline-flex items-center gap-1.5"
                  >
                    <Trash2 size={13} />
                    <span>Discard</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFinishLive}
                    className="flex-1 h-11 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] text-[#0b0c10] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Check size={15} />
                    <span>Finish &amp; Log</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                Already finished your {displayActivity} without the live timer? Log it in 1 tap:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {[15, 25, 30, 45].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleQuickTap(mins)}
                    className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] hover:border-[#3b6cf6]/50 text-left transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                      <span>{mins}m {displayActivity === "jog" ? "Jog" : displayActivity === "pool" ? "Pool" : "Walk"}</span>
                      <Timer size={13} className="text-[#60a5fa]" />
                    </div>
                    <p className="text-[11px] font-mono text-[#4ade80] mt-1">
                      +{MOVEMENT_PRESETS[meta.kind].verticalGainM}m · +{MOVEMENT_PRESETS[meta.kind].xp} XP
                    </p>
                  </button>
                ))}
              </div>
              {activeCardio && (
                <button
                  type="button"
                  onClick={() => setMode("live")}
                  className="w-full h-9 rounded-xl bg-[var(--surface-2)] text-xs text-[var(--text-secondary)] inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCcw size={12} />
                  <span>Return to live running timer</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
