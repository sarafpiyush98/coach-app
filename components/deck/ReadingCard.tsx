"use client";

import { useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Plus,
  RotateCcw,
  KeyRound,
  Sparkles,
  Check,
} from "lucide-react";
import type {
  BookItem,
  ReadingLogEntry,
  RedGateKeyState,
} from "@/lib/store/types";
import { haptic, playOmadSeal, playSystemPing } from "@/lib/sounds";
import { emitVfx } from "@/lib/vfx-bus";

export interface ReadingCardProps {
  todayKey: string;
  activeBook: BookItem | null;
  todayPages: number;
  readingMin: number;
  todayLogs: ReadingLogEntry[];
  readingStreak: number;
  redGateChallenge?: RedGateKeyState | null;
  currentHour: number;
  onLogPagesDelta: (bookId: string, delta: number) => {
    floorJustCleared?: boolean;
    finishedBook?: boolean;
  };
  onRemoveReadingEntry: (dateKey: string, entryId: string) => void;
  onOpenReadingSheet: (mode: "log" | "books" | "add") => void;
}

export function ReadingCard({
  todayKey,
  activeBook,
  todayPages,
  readingMin,
  todayLogs,
  readingStreak,
  redGateChallenge,
  currentHour,
  onLogPagesDelta,
  onRemoveReadingEntry,
  onOpenReadingSheet,
}: ReadingCardProps) {
  const [expanded, setExpanded] = useState(false);

  const floorCleared = todayPages >= readingMin;
  const isFinished = activeBook?.status === "finished";
  const isLateNight = currentHour >= 22 || currentHour < 4;

  const bookPct =
    activeBook && activeBook.totalPages && activeBook.totalPages > 0
      ? Math.max(
          0,
          Math.min(1, activeBook.currentPage / activeBook.totalPages)
        )
      : Math.max(0, Math.min(1, todayPages / Math.max(1, readingMin)));

  const arcaneDmg = floorCleared
    ? Math.min(1000, 500 + Math.max(0, todayPages - readingMin) * 25)
    : 500;

  const latestLog =
    todayLogs.length > 0 ? todayLogs[todayLogs.length - 1] : null;

  const handleDelta = (delta: number) => {
    if (!activeBook || isFinished) return;
    haptic("tap");
    const res = onLogPagesDelta(activeBook.id, delta);
    if (res.floorJustCleared) {
      if (isLateNight) {
        playOmadSeal();
      } else {
        playSystemPing();
      }
      emitVfx({ kind: "set_lock_spark", tone: "violet", intensity: 0.6 });
    }
  };

  const handleUndoLatest = () => {
    if (!latestLog) return;
    haptic("tap");
    onRemoveReadingEntry(todayKey, latestLog.id);
  };

  const redGateActive = Boolean(
    redGateChallenge &&
      !redGateChallenge.expired &&
      !redGateChallenge.cleared
  );

  return (
    <section
      data-testid="reading-card"
      className="sys-panel rounded-2xl p-3 space-y-2.5"
    >
      {/* Collapsed & Top Header Row */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenReadingSheet(activeBook ? "log" : "add");
          }}
          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[var(--sys-accent-text,var(--sys-accent))]">
            <BookOpen className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-bold text-[var(--text-1)]">
                {activeBook ? activeBook.title : "Add Active Reading Tome"}
              </span>
              {floorCleared && (
                <span className="pointer-events-none shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                  <Check className="mr-0.5 inline h-2.5 w-2.5" />
                  +{arcaneDmg} DMG
                </span>
              )}
            </div>
            <div className="truncate font-mono text-[10px] text-[var(--text-3)]">
              {activeBook
                ? `p.${activeBook.currentPage}${
                    activeBook.totalPages ? `/${activeBook.totalPages}` : ""
                  } · Today ${todayPages}/${readingMin}p · +${arcaneDmg} DMG · +15 G · +5% Focus`
                : `Min floor ${readingMin}p/day · Unlocks +500..+1,000 Arcane Surge & +15 G`}
            </div>
          </div>
        </button>

        {/* Collapsed Controls: 44px Undo + 44px Expand */}
        <div className="flex shrink-0 items-center gap-2">
          {!expanded && latestLog && (
            <button
              type="button"
              onClick={handleUndoLatest}
              aria-label={`Undo +${latestLog.pagesDelta}p reading log`}
              className="flex min-h-[44px] min-w-[56px] items-center justify-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/12 px-2.5 font-mono text-[10px] font-bold text-amber-200 transition hover:border-amber-400/60"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Undo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              setExpanded((v) => !v);
            }}
            aria-label={expanded ? "Collapse reading card" : "Expand reading card"}
            className="flex min-h-[44px] min-w-[68px] items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 font-mono text-[10px] font-bold uppercase text-[var(--text-2)] hover:border-white/25"
          >
            <span>{expanded ? "Hide" : "Expand"}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Red Gate Key / Reading Streak Badges */}
      {(readingStreak > 0 || redGateActive) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {readingStreak > 0 && (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-[var(--border-accent)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--sys-accent-text,var(--sys-accent))]">
              <Sparkles className="h-3 w-3" />
              Reading Streak: {readingStreak}d
            </span>
          )}
          {redGateActive && redGateChallenge && (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-rose-400/35 bg-rose-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-200">
              <KeyRound className="h-3 w-3" />
              Red Gate Key: {redGateChallenge.completedWorkouts}/
              {redGateChallenge.setsRequired}
            </span>
          )}
        </div>
      )}

      {/* Expanded Reading Controls */}
      {expanded && (
        <div className="space-y-2.5 border-t border-white/10 pt-2.5">
          {activeBook ? (
            <>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
                  style={{
                    transform: `scaleX(${bookPct})`,
                    background: isFinished
                      ? "var(--success, #10b981)"
                      : "var(--sys-accent-text, var(--sys-accent))",
                  }}
                />
              </div>

              {isFinished ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/12 p-2.5">
                  <span className="font-mono text-[11px] font-bold text-emerald-200">
                    Tome Completed (+4 INT)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      onOpenReadingSheet("books");
                    }}
                    className="min-h-[44px] rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-3 font-mono text-[11px] font-bold uppercase text-emerald-100"
                  >
                    Switch / Add Tome
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleDelta(5)}
                    className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[12px] font-bold text-[var(--text-1)] hover:border-white/25"
                  >
                    +5p
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelta(10)}
                    className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[12px] font-bold text-[var(--text-1)] hover:border-white/25"
                  >
                    +10p
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      onOpenReadingSheet("log");
                    }}
                    className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] font-mono text-[11px] font-bold uppercase text-[var(--sys-accent-text,var(--sys-accent))]"
                  >
                    Update
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onOpenReadingSheet("books");
                  }}
                  className="min-h-[44px] flex-1 rounded-xl border border-white/12 bg-white/[0.03] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-2)]"
                >
                  Books
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onOpenReadingSheet("add");
                  }}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl border border-white/12 bg-white/[0.03] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-2)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Book
                </button>
                {latestLog && (
                  <button
                    type="button"
                    onClick={handleUndoLatest}
                    className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3 font-mono text-[11px] font-bold text-amber-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Undo (+{latestLog.pagesDelta}p)
                  </button>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onOpenReadingSheet("add");
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border px-3 font-mono text-[11px] font-bold uppercase"
              style={{
                background:
                  "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.9), rgba(var(--sys-rgb), 0.85)))",
                color: "var(--sys-cta-fg, #ffffff)",
              }}
            >
              <Plus className="h-4 w-4" />
              Add Your First Tome
            </button>
          )}
        </div>
      )}
    </section>
  );
}
