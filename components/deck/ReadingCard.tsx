"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { BookOpen, ChevronDown, ChevronUp, Plus } from "lucide-react";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";
import { useMonarchStore, type BookItem, type DayRecord } from "@/lib/monarch-store";
import { haptic, playQuestComplete, playShadowArise } from "@/lib/sounds";

/** Reading card with active book progress, quick +5/+10 page logging, and latest log. */
export function ReadingCard({
  today,
  activeBook,
  todayPages,
  readingMin,
  readingDone,
  readingStreak,
  onOpenReadingSheet,
}: {
  today: DayRecord;
  activeBook: BookItem | null;
  todayPages: number;
  readingMin: number;
  readingDone: boolean;
  readingStreak: number;
  onOpenReadingSheet: (mode: "update" | "add") => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const spawnFloat = useSystemFxStore((s) => s.spawnFloat);
  const [expandedWhenDone, setExpandedWhenDone] = useState(false);

  const isCollapsed = readingDone && !expandedWhenDone;

  function handleQuickPages(delta: number, coords?: { x?: number; y?: number }) {
    if (!activeBook) return;
    const targetPage = activeBook.currentPage + delta;
    const res = store.logBookPagesDelta(activeBook.id, delta);
    if (res.floorJustCleared) {
      playShadowArise();
      spawnFloat({
        text: `+${delta}p · +${res.xpAwarded} XP`,
        tone: "violet",
        x: coords?.x,
        y: coords?.y,
      });
      addToast({
        title: `DAILY READING FLOOR CLEARED (+${res.xpAwarded} XP)`,
        message: `${activeBook.title} · now p. ${targetPage} (${res.todayPages}/${readingMin}p today)`,
        variant: "quest",
        duration: 2400,
      });
    } else if (res.finishedBook) {
      playShadowArise();
      spawnFloat({ text: "TOME CLEARED!", tone: "gold", x: coords?.x, y: coords?.y });
      addToast({
        title: `FINISHED: ${activeBook.title.toUpperCase()}`,
        message: `Reached p. ${targetPage}`,
        variant: "success",
      });
    } else {
      playQuestComplete();
      spawnFloat({ text: `+${delta}p`, tone: "blue", x: coords?.x, y: coords?.y });
      addToast({
        title: `+${delta} PAGES LOGGED`,
        message: `${activeBook.title} · now p. ${targetPage} (${res.todayPages}/${readingMin}p today)`,
        variant: "success",
        duration: 2000,
      });
    }
  }

  if (isCollapsed) {
    return (
      <section className="rounded-2xl sys-panel px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen size={14} className="text-[#4ade80] shrink-0" />
          <span className="text-xs font-medium text-[var(--text-primary)] truncate">
            Reading · {todayPages}/{readingMin} pages ✓
          </span>
          {activeBook && (
            <span className="text-[11px] text-[var(--text-muted)] truncate hidden sm:inline">
              · {activeBook.title}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setExpandedWhenDone(true)}
          className="shrink-0 h-7 px-2.5 rounded-lg bg-[var(--surface-0)]/80 hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
          aria-label="Expand reading card"
        >
          <span>Expand</span>
          <ChevronDown size={13} />
        </button>
      </section>
    );
  }

  return (
    <section className="rounded-2xl sys-panel p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen size={14} style={{ color: "var(--sys-accent)" }} />
          <h2 className="sys-eyebrow">READING · INT</h2>
          {readingStreak > 0 && (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              · {readingStreak}d
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-medium border ${
              readingDone
                ? "bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/35"
                : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)]"
            }`}
          >
            {todayPages} / {readingMin} pages
          </span>
          <button
            onClick={() => onOpenReadingSheet(activeBook ? "update" : "add")}
            className="px-2.5 py-1 rounded-full bg-[var(--surface-0)]/80 hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            Books
          </button>
          {readingDone && (
            <button
              type="button"
              onClick={() => setExpandedWhenDone(false)}
              className="h-6 w-6 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              aria-label="Collapse reading card"
            >
              <ChevronUp size={13} />
            </button>
          )}
        </div>
      </div>

      {activeBook ? (
        <>
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                {activeBook.title}
              </p>
              <span className="font-mono tabular-nums text-xs text-[var(--text-secondary)] shrink-0">
                p. {activeBook.currentPage}
                {activeBook.totalPages ? ` / ${activeBook.totalPages}` : ""}
              </span>
            </div>
            {activeBook.totalPages && activeBook.totalPages > 0 && (
              <div className="h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
                <div
                  className="h-full progress-blue mana-bar-fill transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((activeBook.currentPage / activeBook.totalPages) * 100)
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={(e) => handleQuickPages(5, { x: e.clientX, y: e.clientY })}
              className="h-10 rounded-xl bg-[var(--surface-2)]/90 hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors"
            >
              +5 pages
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={(e) => handleQuickPages(10, { x: e.clientX, y: e.clientY })}
              className="h-10 rounded-xl bg-[var(--surface-2)]/90 hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors"
            >
              +10 pages
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                haptic("tick");
                onOpenReadingSheet("update");
              }}
              className="h-10 rounded-xl bg-[var(--surface-0)]/85 hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium transition-colors"
              style={{ color: "var(--sys-accent)" }}
            >
              Update page
            </motion.button>
          </div>

          {(today.readingLogs ?? []).length > 0 && (
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              Latest:{" "}
              {(() => {
                const last = (today.readingLogs ?? [])[
                  (today.readingLogs ?? []).length - 1
                ];
                const sign =
                  last.pagesDelta > 0 ? `+${last.pagesDelta}` : `${last.pagesDelta}`;
                return `p. ${last.fromPage} -> ${last.toPage} (${sign}p)`;
              })()}
            </p>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-muted)]">
            Track your current book &amp; page (min {readingMin} pages/day).
          </p>
          <button
            onClick={() => onOpenReadingSheet("add")}
            className="shrink-0 h-9 px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
          >
            <Plus size={13} />
            <span>Add current book</span>
          </button>
        </div>
      )}
    </section>
  );
}
