"use client";

import { useEffect, useState } from "react";
import { Check, Flame, Footprints, Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import { SheetModal } from "@/components/deck/DeckModals";
import { FIVE_MIN_FLOOR_TRACKS } from "@/lib/catalog/workouts";
import type { FiveMinFloorTrackId } from "@/lib/store/types";
import { haptic, playQuestComplete } from "@/lib/sounds";

export interface FiveMinFloorModalProps {
  open: boolean;
  isRestDay: boolean;
  alreadyCleared: boolean;
  initialTrack?: FiveMinFloorTrackId;
  onClose: () => void;
  onComplete: (track: FiveMinFloorTrackId) => void;
}

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function FiveMinFloorInner({
  isRestDay,
  alreadyCleared,
  initialTrack,
  onClose,
  onComplete,
}: Omit<FiveMinFloorModalProps, "open">) {
  const defaultTrack: FiveMinFloorTrackId =
    initialTrack ?? (isRestDay ? "mobility_5m" : "bw_circuit");
  const [selectedTrack, setSelectedTrack] = useState<FiveMinFloorTrackId>(defaultTrack);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  const trackSpec =
    FIVE_MIN_FLOOR_TRACKS.find((t) => t.id === selectedTrack) ??
    FIVE_MIN_FLOOR_TRACKS[0];

  const totalTimerSec = trackSpec.durationMin * 60;
  const [secondsLeft, setSecondsLeft] = useState<number>(totalTimerSec);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          haptic("victory");
          playQuestComplete();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  const handleSelectTrack = (nextId: FiveMinFloorTrackId) => {
    haptic("tap");
    const nextSpec =
      FIVE_MIN_FLOOR_TRACKS.find((t) => t.id === nextId) ??
      FIVE_MIN_FLOOR_TRACKS[0];
    setSelectedTrack(nextId);
    setRunning(false);
    setSecondsLeft(nextSpec.durationMin * 60);
  };

  const toggleMove = (moveId: string) => {
    haptic("tap");
    setCheckedIds((prev) => ({ ...prev, [moveId]: !prev[moveId] }));
  };

  const checkedCount = trackSpec.moves.filter((m) => Boolean(checkedIds[m.id])).length;

  return (
    <div className="space-y-3">
      {/* Track Selector */}
      <div className="grid grid-cols-3 gap-1.5">
        {FIVE_MIN_FLOOR_TRACKS.map((t) => {
          const active = t.id === selectedTrack;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectTrack(t.id)}
              className={`min-h-[44px] rounded-xl border px-2 py-1.5 font-mono text-[10px] font-bold uppercase transition ${
                active
                  ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.18)] text-[var(--text-1)]"
                  : "border-white/12 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
              }`}
            >
              {t.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Rest Day Preservation Notice */}
      {isRestDay && (
        <div className="flex items-center gap-2 rounded-xl border border-violet-400/35 bg-violet-500/12 px-3 py-2 text-[11px] text-violet-100">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-300" />
          <span>
            Rest Day stays active - this adds light blood flow without taxing recovery.
          </span>
        </div>
      )}

      {/* Track Summary + Interactive 5:00 Countdown */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-[var(--surface-0)] px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {trackSpec.id === "walk_5m" ? (
              <Footprints className="h-3.5 w-3.5 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
            ) : (
              <Flame className="h-3.5 w-3.5 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
            )}
            <span className="truncate text-[12px] font-bold text-[var(--text-1)]">
              {trackSpec.label}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-3)]">
            {trackSpec.subtitle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="min-w-[48px] text-right font-mono text-[14px] font-extrabold tabular-nums text-[var(--sys-accent-text,var(--sys-accent))]">
            {formatCountdown(secondsLeft)}
          </span>
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              setRunning((v) => !v);
            }}
            aria-label={running ? "Pause timer" : "Start timer"}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] text-[var(--text-1)]"
          >
            {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              setRunning(false);
              setSecondsLeft(trackSpec.durationMin * 60);
            }}
            aria-label="Reset timer"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-[var(--text-2)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Tap-to-Check Movement Checklist */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-0.5 font-mono text-[10px] uppercase text-[var(--text-3)]">
          <span>Tap Moves as You Go ({checkedCount}/{trackSpec.moves.length})</span>
          <span>113 kg Joint-Safe</span>
        </div>
        {trackSpec.moves.map((mv) => {
          const checked = Boolean(checkedIds[mv.id]);
          return (
            <button
              key={mv.id}
              type="button"
              onClick={() => toggleMove(mv.id)}
              className={`flex min-h-[52px] w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                checked
                  ? "border-emerald-400/45 bg-emerald-500/14"
                  : "border-white/10 bg-white/[0.02] hover:border-white/25"
              }`}
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                  checked
                    ? "border-emerald-400 bg-emerald-500 text-black"
                    : "border-white/25 bg-black/30"
                }`}
              >
                {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[var(--text-1)]">
                    {mv.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[var(--sys-accent-text,var(--sys-accent))]">
                    {mv.target}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-3)]">
                  {mv.cue}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Complete CTA */}
      <button
        type="button"
        onClick={() => {
          haptic("victory");
          onComplete(selectedTrack);
          onClose();
        }}
        className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 font-mono text-[12px] font-extrabold tracking-wider uppercase transition active:scale-[0.99]"
        style={{
          background:
            "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
          color: "var(--sys-cta-fg, #ffffff)",
          borderColor: "rgba(var(--sys-rgb), 0.55)",
        }}
      >
        <Check className="h-4 w-4 shrink-0" />
        {alreadyCleared
          ? "FLOOR ALREADY GREEN - DONE"
          : `COMPLETE ${trackSpec.shortLabel.toUpperCase()} (+50 XP)`}
      </button>
    </div>
  );
}

export function FiveMinFloorModal({
  open,
  isRestDay,
  alreadyCleared,
  initialTrack,
  onClose,
  onComplete,
}: FiveMinFloorModalProps) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title="5-Minute Home Floor"
      subtitle="Zero gym commute · Keep the physical identity alive"
    >
      {open && (
        <FiveMinFloorInner
          isRestDay={isRestDay}
          alreadyCleared={alreadyCleared}
          initialTrack={initialTrack}
          onClose={onClose}
          onComplete={onComplete}
        />
      )}
    </SheetModal>
  );
}
