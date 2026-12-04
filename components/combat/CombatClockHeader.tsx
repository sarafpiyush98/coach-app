"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Pause, Play, Timer, Wind, X } from "lucide-react";
import type { ActiveWorkoutSession } from "@/lib/monarch-store";
import { computeWorkoutClock, formatRestDuration } from "@/lib/monarch-store";
import {
  canScheduleNativeExactAlarms,
  isNativeApk,
  nativeHaptic,
  openNativeExactAlarmSettings,
} from "@/lib/native-bridge";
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
  activeSessionHasProgress?: boolean;
  upNextLabel: string | null;
  targetSec: number;
  breathGuardActive?: boolean;
  breathGuardReason?: string;
  onToggleBreathGuard?: () => void;
  onUpdateRestTarget: (sec: number) => void;
  onSelectRestTarget?: (sec: number) => void;
  onRestartRest?: () => void;
  onAdjustRest?: (deltaSec: number) => void;
  onResetRest?: () => void;
  onTogglePause: () => void;
  onResetSession?: () => void;
  onClose: () => void;
}

function subscribeExactAlarms(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onFocusOrVisibility = () => {
    callback();
  };
  window.addEventListener("focus", onFocusOrVisibility);
  document.addEventListener("visibilitychange", onFocusOrVisibility);
  return () => {
    window.removeEventListener("focus", onFocusOrVisibility);
    document.removeEventListener("visibilitychange", onFocusOrVisibility);
  };
}

function getExactAlarmSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  if (!isNativeApk()) return true;
  return canScheduleNativeExactAlarms();
}

export const CombatClockHeader = React.memo(function CombatClockHeader({
  splitTitle,
  showBlockBadge,
  blockLabel,
  wakeActive,
  doneSets,
  totalSets,
  arenaLabel,
  rankTag,
  activeSession,
  targetSec,
  breathGuardActive = false,
  breathGuardReason,
  onToggleBreathGuard,
  onUpdateRestTarget,
  onRestartRest,
  onTogglePause,
  onClose,
}: CombatClockHeaderProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const pingedKeyRef = useRef<string | null>(null);
  const exactAlarmsAllowed = useSyncExternalStore(
    subscribeExactAlarms,
    getExactAlarmSnapshot,
    () => true
  );

  const lastSetAtMs = activeSession?.lastSetAtMs ?? null;
  const sessionPaused = Boolean(activeSession?.pausedAtMs);

  useEffect(() => {
    if (!lastSetAtMs) {
      pingedKeyRef.current = null;
    }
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
  const restRatio =
    elapsedRestSec !== null && targetSec > 0
      ? Math.max(0, Math.min(1, elapsedRestSec / targetSec))
      : 0;
  const restReady = restRemainingSec !== null && restRemainingSec <= 0;

  const handleStartRest = () => {
    setNowMs(Date.now());
    if (onRestartRest) {
      onRestartRest();
    } else {
      onUpdateRestTarget(targetSec);
    }
  };

  return (
    <header className="shrink-0">
      {/* Row 1: 52px Compact Top Bar */}
      <div className="h-[52px] px-3.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate">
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
          <p className="text-[11px] text-[var(--text-secondary)] truncate leading-tight">
            {doneSets}/{totalSets} sets · {arenaLabel} · {rankTag}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!exactAlarmsAllowed && (
            <button
              type="button"
              onClick={() => openNativeExactAlarmSettings()}
              className="h-11 min-w-[44px] px-2.5 rounded-xl border border-[#f59e0b]/50 bg-[#f59e0b]/14 text-[#fbbf24] text-[11px] font-mono font-semibold inline-flex items-center gap-1 shrink-0"
              title="Exact alarms disabled - tap to enable rest timer alarms"
              aria-label="Enable exact alarms in settings"
            >
              <AlertTriangle size={13} />
              <span>Alarm</span>
            </button>
          )}

          {onToggleBreathGuard && (
            <button
              type="button"
              onClick={onToggleBreathGuard}
              className={`h-11 min-w-[44px] px-2.5 rounded-xl border text-[11px] font-mono font-semibold inline-flex items-center gap-1 shrink-0 transition-colors ${
                breathGuardActive
                  ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#4ade80]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
              title={
                breathGuardActive
                  ? `Breath guard active${breathGuardReason ? ` (${breathGuardReason})` : ""} - 90s+ min rest`
                  : "Enable breath guard (locks rest >= 90s)"
              }
              aria-label={
                breathGuardActive ? "Disable breath guard" : "Enable breath guard"
              }
              aria-pressed={breathGuardActive}
            >
              <Wind size={13} />
              <span>{breathGuardActive ? "90s+" : "Breath"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="h-11 w-11 rounded-full bg-[var(--surface-2)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
            aria-label="Close workout"
          >
            <X size={17} />
          </button>
        </div>
      </div>

      {/* Row 2: 52px Live Telemetry Strip (48px row + 4px GPU scaleX progress bar) */}
      <div className="bg-[var(--surface-0)] border-b border-[var(--border-subtle)]">
        <div className="h-[48px] px-3.5 max-w-lg mx-auto flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <div className="flex items-center gap-2 min-w-0 text-[var(--text-secondary)]">
            <button
              type="button"
              onClick={() => {
                setNowMs(Date.now());
                onTogglePause();
              }}
              className="h-11 min-w-[44px] px-2.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold inline-flex items-center gap-1.5 shrink-0"
              aria-label={clock.isPaused ? "Resume workout clock" : "Pause workout clock"}
            >
              {clock.isPaused ? (
                <Play size={12} className="text-[#4ade80]" />
              ) : (
                <Pause size={12} style={{ color: "var(--sys-accent)" }} />
              )}
              <span>{formatRestDuration(clock.elapsedWorkoutSec)}</span>
            </button>

            <span className="truncate">
              Rest {formatRestDuration(clock.totalRestSec)} · Avg{" "}
              {clock.avgRestSec !== null ? formatRestDuration(clock.avgRestSec) : "--"}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {elapsedRestSec !== null ? (
              <div
                className={`h-9 px-2.5 rounded-lg border inline-flex items-center gap-1.5 font-semibold ${
                  clock.isPaused
                    ? "border-[#f59e0b]/40 bg-[#f59e0b]/10 text-[#fbbf24]"
                    : restReady
                      ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#4ade80]"
                      : "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--sys-accent)]"
                }`}
              >
                <Timer size={12} />
                <span>
                  {clock.isPaused
                    ? "PAUSED"
                    : (restRemainingSec ?? 0) > 0
                      ? `REST ${formatRestDuration(restRemainingSec ?? 0)}`
                      : `READY +${formatRestDuration(Math.abs(restRemainingSec ?? 0))}`}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartRest}
                className="h-11 min-w-[44px] px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.38)",
                  color: "var(--sys-accent)",
                }}
                aria-label="Start rest timer"
              >
                <Timer size={13} />
                <span>{clock.isPaused ? "Paused" : "Rest"}</span>
              </button>
            )}
          </div>
        </div>

        {/* 4px GPU scaleX Rest Progress Track */}
        <div className="h-1 w-full bg-[var(--surface-2)] overflow-hidden">
          <div
            className={`h-full w-full origin-left transition-transform duration-300 ${
              elapsedRestSec === null
                ? "opacity-0"
                : restReady
                  ? "bg-[#22c55e]"
                  : "bg-[var(--sys-accent)]"
            }`}
            style={{
              transform: `scaleX(${restRatio})`,
            }}
          />
        </div>
      </div>
    </header>
  );
});
