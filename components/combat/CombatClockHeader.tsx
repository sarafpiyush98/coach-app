"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Pause, Play, Plus, RotateCcw, Timer, X } from "lucide-react";
import {
  computeWorkoutClock,
  formatRestDuration,
  type ActiveWorkoutSession,
} from "@/lib/monarch-store";
import { isNativeApk, nativeHaptic } from "@/lib/native-bridge";
import { playSystemPing } from "@/lib/sounds";

export interface CombatClockHeaderProps {
  splitTitle: string;
  showBlockBadge: boolean;
  blockLabel: string;
  wakeActive: boolean;
  doneSets: number;
  totalSets: number;
  arenaLabel: string;
  rankTag: string;
  activeSession: ActiveWorkoutSession | null;
  activeSessionHasProgress: boolean;
  upNextLabel: string | null;
  targetSec: number;
  onUpdateRestTarget: (sec: number) => void;
  onAdjustRest: (deltaSec: number) => void;
  onResetRest: () => void;
  onTogglePause: () => void;
  onResetSession: () => void;
  onClose: () => void;
}

export const CombatClockHeader = memo(function CombatClockHeader({
  splitTitle,
  showBlockBadge,
  blockLabel,
  wakeActive,
  doneSets,
  totalSets,
  arenaLabel,
  rankTag,
  activeSession,
  activeSessionHasProgress,
  upNextLabel,
  targetSec,
  onUpdateRestTarget,
  onAdjustRest,
  onResetRest,
  onTogglePause,
  onResetSession,
  onClose,
}: CombatClockHeaderProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmReset, setConfirmReset] = useState(false);
  const pingedKeyRef = useRef<string | null>(null);

  const lastSetAtMs = activeSession?.lastSetAtMs ?? null;
  const sessionPaused = Boolean(activeSession?.pausedAtMs);

  useEffect(() => {
    if (!confirmReset) return;
    const t = setTimeout(() => setConfirmReset(false), 3000);
    return () => clearTimeout(t);
  }, [confirmReset]);

  useEffect(() => {
    if (sessionPaused) return;
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (lastSetAtMs) {
        const sec = Math.floor((now - lastSetAtMs) / 1000);
        const restKey = `${lastSetAtMs}:${targetSec}`;
        if (targetSec > 0 && sec >= targetSec && pingedKeyRef.current !== restKey) {
          pingedKeyRef.current = restKey;
          try {
            if (isNativeApk()) {
              nativeHaptic("quest");
            } else {
              navigator.vibrate?.([120, 60, 120]);
            }
          } catch {
            // ignore
          }
          playSystemPing();
        }
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sessionPaused, lastSetAtMs, targetSec]);

  const clock = activeSession
    ? computeWorkoutClock(activeSession, nowMs)
    : {
        elapsedWorkoutSec: 0,
        elapsedRestSec: null,
        totalRestSec: 0,
        avgRestSec: null,
        isPaused: false,
      };

  const elapsedRestSec = clock.elapsedRestSec;
  const restRemainingSec =
    elapsedRestSec !== null ? targetSec - elapsedRestSec : null;
  const restProgressPct =
    elapsedRestSec !== null ? Math.min(100, Math.round((elapsedRestSec / targetSec) * 100)) : 0;

  const workoutElapsedSec = clock.elapsedWorkoutSec;
  const totalRestSec = clock.totalRestSec;
  const avgRestSec = clock.avgRestSec;

  const restPhase =
    elapsedRestSec === null
      ? null
      : elapsedRestSec < targetSec
        ? {
            label: `Rest (${formatRestDuration(targetSec)})`,
            color: "text-[var(--text-secondary)]",
            border: "border-[var(--border-subtle)] bg-[var(--surface-2)]",
          }
        : elapsedRestSec < targetSec + 90
          ? {
              label: "Ready",
              color: "text-[var(--sys-accent)]",
              border: "border-[var(--border-accent)] bg-[var(--surface-2)]",
            }
          : {
              label: "Long rest",
              color: "text-[#fbbf24]",
              border: "border-[#f59e0b]/45 bg-[#f59e0b]/10",
            };

  return (
    <>
      {/* Clean Top Bar */}
      <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)] truncate">
              {splitTitle}
            </h2>
            {showBlockBadge && (
              <span
                className="px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold shrink-0"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.35)",
                  color: "var(--sys-accent)",
                }}
              >
                {blockLabel}
              </span>
            )}
            {wakeActive && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#22c55e] shrink-0"
                title="Screen wake lock active"
              />
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
            {doneSets} of {totalSets} sets · {arenaLabel} · {rankTag}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {elapsedRestSec !== null && restPhase && (
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border font-mono text-xs font-medium ${restPhase.border} ${restPhase.color}`}
            >
              <Timer size={12} />
              <span>{formatRestDuration(elapsedRestSec)}</span>
              <span className="text-[11px] font-sans hidden sm:inline">{restPhase.label}</span>
              <button
                onClick={() => {
                  setNowMs(Date.now());
                  onResetRest();
                }}
                className="ml-0.5 opacity-70 hover:opacity-100"
                aria-label="Clear rest timer"
              >
                <X size={11} />
              </button>
            </div>
          )}
          {activeSessionHasProgress && (
            <button
              onClick={() => {
                if (!confirmReset) {
                  setConfirmReset(true);
                  return;
                }
                setConfirmReset(false);
                onResetSession();
              }}
              className={`h-9 px-2.5 rounded-full text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                confirmReset
                  ? "bg-[#ef4444]/20 border border-[#ef4444]/50 text-[#fca5a5]"
                  : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
              }`}
              title={confirmReset ? "Tap again to confirm session reset" : "Reset checked sets"}
            >
              <RotateCcw size={12} /> {confirmReset ? "Confirm?" : "Reset"}
            </button>
          )}
          <button
            onClick={onClose}
            className="h-9 w-9 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-white"
            aria-label="Close workout"
          >
            <X size={17} />
          </button>
        </div>
      </div>

      {/* Sticky Live Workout & Inter-Set Rest Tracker Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-0)]/95 backdrop-blur-sm">
        <div className="max-w-lg mx-auto space-y-2">
          {/* Row 1: Session Clock + Pause/Resume + Avg Rest */}
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => {
                  setNowMs(Date.now());
                  onTogglePause();
                }}
                className="h-6 px-2 rounded-md bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] font-semibold inline-flex items-center gap-1"
                aria-label={clock.isPaused ? "Resume workout clock" : "Pause workout clock"}
              >
                {clock.isPaused ? (
                  <Play size={10} className="text-[#4ade80]" />
                ) : (
                  <Pause size={10} style={{ color: "var(--sys-accent)" }} />
                )}
                <span>{formatRestDuration(workoutElapsedSec)}</span>
              </button>
              <span>
                {doneSets}/{totalSets} sets
              </span>
              <span className="hidden sm:inline">
                Rest {formatRestDuration(totalRestSec)}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-[var(--text-muted)]">
                Avg rest: {avgRestSec !== null ? formatRestDuration(avgRestSec) : "--"}
              </span>
              {restRemainingSec !== null ? (
                <span
                  className={`font-semibold ${
                    clock.isPaused
                      ? "text-[#fbbf24]"
                      : restRemainingSec <= 0
                        ? "text-[#4ade80]"
                        : "text-[var(--sys-accent)]"
                  }`}
                >
                  {clock.isPaused
                    ? "PAUSED"
                    : restRemainingSec > 0
                      ? `${formatRestDuration(restRemainingSec)} left`
                      : `READY +${formatRestDuration(Math.abs(restRemainingSec))}`}
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">
                  {clock.isPaused ? "PAUSED" : "Rest idle"}
                </span>
              )}
            </div>
          </div>

          {/* Row 2: Elevated Mana Recovery Rest HUD + Up Next Cue */}
          {(elapsedRestSec !== null || upNextLabel) && (
            <div className="space-y-1.5">
              {elapsedRestSec !== null && (
                <div
                  className={`p-2.5 rounded-xl border transition-colors ${
                    (restRemainingSec ?? 0) <= 0 && !clock.isPaused
                      ? "bg-[#22c55e]/12 border-[#22c55e]/55 ready-pulse"
                      : "bg-[var(--surface-1)] border-[var(--border-accent)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-widest ${
                          (restRemainingSec ?? 0) <= 0 ? "text-[#4ade80]" : "text-[var(--sys-accent)]"
                        }`}
                      >
                        {(restRemainingSec ?? 0) <= 0 ? "READY TO STRIKE" : "MANA RECOVERY"}
                      </span>
                      {upNextLabel && (
                        <span className="text-[11px] text-[var(--text-secondary)] truncate">
                          · {upNextLabel}
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono tabular-nums text-lg font-bold leading-none shrink-0 ${
                        clock.isPaused
                          ? "text-[#fbbf24]"
                          : (restRemainingSec ?? 0) <= 0
                            ? "text-[#4ade80]"
                            : "text-white"
                      }`}
                    >
                      {clock.isPaused
                        ? "PAUSED"
                        : (restRemainingSec ?? 0) > 0
                          ? formatRestDuration(restRemainingSec ?? 0)
                          : `+${formatRestDuration(Math.abs(restRemainingSec ?? 0))}`}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-[var(--surface-0)] overflow-hidden">
                    <div
                      className={`h-full mana-bar-fill transition-all duration-300 ${
                        (restRemainingSec ?? 0) <= 0 ? "progress-green" : "progress-blue"
                      }`}
                      style={{ width: `${restProgressPct}%` }}
                    />
                  </div>
                </div>
              )}
              {elapsedRestSec === null && upNextLabel && (
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  <span className="text-[var(--text-muted)] mr-1">Up next:</span>
                  <span className="font-medium text-[var(--text-primary)]">{upNextLabel}</span>
                </p>
              )}
            </div>
          )}

          {/* Row 3: Presets + Adjust + Start / Reset / End Rest */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1">
              {[60, 90, 120, 180].map((sec) => (
                <button
                  key={sec}
                  onClick={() => {
                    setNowMs(Date.now());
                    onUpdateRestTarget(sec);
                  }}
                  className={`h-7 px-2 rounded-lg font-mono text-[11px] border transition-colors ${
                    elapsedRestSec !== null && targetSec === sec
                      ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)] font-semibold"
                      : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {sec < 120 ? `${sec}s` : `${sec / 60}m`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  setNowMs(Date.now());
                  onUpdateRestTarget(targetSec);
                }}
                className="h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.42)",
                  color: "var(--sys-accent)",
                }}
              >
                <Timer size={10} />
                <span>{elapsedRestSec !== null ? "Reset" : "Start Rest"}</span>
              </button>
              <button
                onClick={() => {
                  setNowMs(Date.now());
                  onAdjustRest(-15);
                }}
                className="h-7 px-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-mono text-[11px]"
              >
                -15s
              </button>
              <button
                onClick={() => {
                  setNowMs(Date.now());
                  onAdjustRest(30);
                }}
                className="h-7 px-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-mono text-[11px] inline-flex items-center gap-0.5"
              >
                <Plus size={10} />30s
              </button>
              {elapsedRestSec !== null && (
                <button
                  onClick={() => {
                    setNowMs(Date.now());
                    onResetRest();
                  }}
                  className="h-7 px-2 rounded-lg bg-[#22c55e]/15 border border-[#22c55e]/35 text-[#4ade80] text-[11px] font-medium"
                >
                  End Rest
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
});
