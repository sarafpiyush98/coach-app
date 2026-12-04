"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  BookOpen,
  Plus,
  Trash2,
  RotateCcw,
  Check,
  Sparkles,
  KeyRound,
  Library,
} from "lucide-react";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { useMonarchStore } from "@/lib/monarch-store";
import {
  EPOCH_START_DATE,
  computeReadingStreak,
  createEmptyDay,
} from "@/lib/store/selectors";
import { getSuggestedLateNightDateKey, useTodayKey } from "@/lib/use-today-key";
import type { BookItem } from "@/lib/store/types";
import { dispatchCue, haptic, playOmadSeal, playSystemPing } from "@/lib/sounds";
import { emitVfx } from "@/lib/vfx-bus";
import { useToastStore } from "@/components/ui/system-toast";

export interface ReadingSheetProps {
  open: boolean;
  onClose: () => void;
  initialMode?: "update" | "add" | "log" | "books";
  dateKey?: string;
}

export function ReadingSheet({
  open,
  onClose,
  initialMode = "update",
  dateKey,
}: ReadingSheetProps) {
  useModalBackDismiss(open, onClose);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="sys-modal-scrim fixed inset-0 z-50 flex items-end justify-center bg-[rgba(4,7,15,0.82)] p-3 sm:items-center"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 24, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="sys-panel-modal sys-panel max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[var(--surface-1,#0d1323)] p-4 shadow-2xl"
          >
            <ReadingSheetBody
              key={`${initialMode}-${dateKey ?? "today"}`}
              initialMode={initialMode}
              propDateKey={dateKey}
              onClose={onClose}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ReadingSheetBody({
  initialMode,
  propDateKey,
  onClose,
}: {
  initialMode: "update" | "add" | "log" | "books";
  propDateKey?: string;
  onClose: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  const lateNightInfo = useMemo(() => getSuggestedLateNightDateKey(), []);
  const canTogglePriorNight =
    !propDateKey &&
    lateNightInfo.isLateNightGrace &&
    lateNightInfo.suggestedKey >= EPOCH_START_DATE;

  const [targetDateKey, setTargetDateKey] = useState<string>(
    propDateKey ??
      (canTogglePriorNight ? lateNightInfo.suggestedKey : todayKey)
  );
  const [tab, setTab] = useState<"log" | "books" | "add">(
    initialMode === "add"
      ? "add"
      : initialMode === "books"
        ? "books"
        : "log"
  );

  const activeBook = useMemo<BookItem | null>(() => {
    const found = store.books.find((b) => b.id === store.activeBookId);
    return found ?? store.books[0] ?? null;
  }, [store.books, store.activeBookId]);

  const [pageInput, setPageInput] = useState<number>(
    activeBook?.currentPage ?? 0
  );
  const [addTitle, setAddTitle] = useState("");
  const [addAuthor, setAddAuthor] = useState("");
  const [addTotalPages, setAddTotalPages] = useState("320");
  const [confirmFinishId, setConfirmFinishId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmFinishId) return;
    const t = setTimeout(() => setConfirmFinishId(null), 3000);
    return () => clearTimeout(t);
  }, [confirmFinishId]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const t = setTimeout(() => setConfirmDeleteId(null), 3000);
    return () => clearTimeout(t);
  }, [confirmDeleteId]);

  const targetDay = store.days[targetDateKey] ?? createEmptyDay(targetDateKey);
  const todayLogs = targetDay.readingLogs ?? [];
  const todayPages = todayLogs.reduce(
    (sum, r) => sum + Math.max(0, r.pagesDelta),
    0
  );
  const readingStreak = useMemo(
    () => computeReadingStreak(store.days, store.readingMinPages, new Date()),
    [store.days, store.readingMinPages]
  );

  const currentHour = new Date().getHours();
  const isLateNightAudio = currentHour >= 22 || currentHour < 4;
  const isHistoricalBackfill =
    targetDateKey !== todayKey && targetDateKey !== lateNightInfo.suggestedKey;

  const arcaneDmg =
    todayPages >= store.readingMinPages
      ? Math.min(1000, 500 + (todayPages - store.readingMinPages) * 25)
      : 500;

  const bookPct =
    activeBook && activeBook.totalPages && activeBook.totalPages > 0
      ? Math.max(0, Math.min(1, activeBook.currentPage / activeBook.totalPages))
      : Math.max(0, Math.min(1, todayPages / Math.max(1, store.readingMinPages)));

  const negativeDeltaWarning =
    tab === "log" &&
    activeBook !== null &&
    !isHistoricalBackfill &&
    pageInput < activeBook.currentPage;

  const logReadingForTargetDate = (
    book: BookItem,
    deltaPages: number,
    isBackfillPreservePage: boolean
  ) => {
    if (deltaPages <= 0) return;

    const res = store.logBookPagesDelta(book.id, deltaPages, targetDateKey, {
      preserveCurrentPage: isBackfillPreservePage,
    });
    if (!isBackfillPreservePage) {
      setPageInput(book.currentPage + deltaPages);
    }
    haptic(res.floorJustCleared ? "victory" : "tap");
    if (res.floorJustCleared) {
      if (isLateNightAudio) playOmadSeal();
      else dispatchCue("quest_complete");
      emitVfx({ kind: "set_lock_spark", tone: "violet", intensity: 0.6 });
    } else {
      playSystemPing();
    }
    const dayPrefix = targetDateKey === todayKey ? "Today" : targetDateKey.slice(5);
    addToast({
      title: `+${res.pagesDelta}p logged (${book.title})`,
      message: res.floorJustCleared
        ? `Reading Floor Cleared! +${res.xpAwarded} XP · +15 G · +${arcaneDmg} DMG`
        : `${dayPrefix}: ${res.todayPages}/${store.readingMinPages}p`,
      variant: res.floorJustCleared ? "xp" : "system",
    });
  };

  const handleSaveAbsolutePage = () => {
    if (!activeBook) return;
    if (isHistoricalBackfill) {
      const delta = Math.max(1, Math.round(pageInput));
      logReadingForTargetDate(activeBook, delta, true);
      return;
    }
    const delta = pageInput - activeBook.currentPage;
    if (delta <= 0) return;
    logReadingForTargetDate(activeBook, delta, false);
  };

  const handleCreateBook = () => {
    const cleanTitle = addTitle.trim();
    if (!cleanTitle) {
      addToast({
        title: "Title required",
        message: "Enter the book title to start tracking.",
        variant: "system",
      });
      return;
    }
    const total = Math.max(0, Math.round(Number(addTotalPages) || 0));
    const created = store.addBook({
      title: cleanTitle,
      author: addAuthor.trim() || undefined,
      currentPage: 0,
      totalPages: total > 0 ? total : undefined,
    });
    setAddTitle("");
    setAddAuthor("");
    setPageInput(0);
    setTab("log");
    haptic("tap");
    playSystemPing();
    addToast({
      title: "Tome Added",
      message: `${created.title} set as active tome.`,
      variant: "system",
    });
  };

  return (
    <div className="space-y-3">
      {/* Header + 44x44 Close */}
      <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 truncate text-[16px] font-extrabold text-[var(--text-1)]">
            <BookOpen className="h-4 w-4 text-[var(--sys-accent-text,var(--sys-accent))]" />
            Arcane Tome &amp; Reading
          </h2>
          <p className="mt-0.5 font-mono text-[10px] text-[var(--text-3)]">
            Min {store.readingMinPages}p/day · +{arcaneDmg} DMG · +15 G · +5%
            Focus
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onClose();
          }}
          aria-label="Close Reading Sheet"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-[var(--text-2)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 00:00-03:59 Tonight Toggle */}
      {canTogglePriorNight && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              setTargetDateKey(lateNightInfo.suggestedKey);
            }}
            className={`min-h-[44px] rounded-xl border px-3 font-mono text-[11px] font-bold uppercase ${
              targetDateKey === lateNightInfo.suggestedKey
                ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
            }`}
          >
            Tonight ({lateNightInfo.suggestedKey.slice(5)})
          </button>
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              setTargetDateKey(todayKey);
            }}
            className={`min-h-[44px] rounded-xl border px-3 font-mono text-[11px] font-bold uppercase ${
              targetDateKey === todayKey
                ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
            }`}
          >
            Today ({todayKey.slice(5)})
          </button>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { id: "log", label: "Log Pages", icon: BookOpen },
            { id: "books", label: `Books (${store.books.length})`, icon: Library },
            { id: "add", label: "Add Tome", icon: Plus },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                haptic("tap");
                setTab(item.id);
              }}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 font-mono text-[11px] font-bold uppercase transition ${
                active
                  ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] text-[var(--text-1)]"
                  : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Arcane Surge & Red Gate Key Badges */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
          <Sparkles className="h-3 w-3" />
          {targetDateKey === todayKey ? "Today" : `Date ${targetDateKey.slice(5)}`}:{" "}
          {todayPages}/{store.readingMinPages}p · +25 XP · +15 G · +
          {arcaneDmg} DMG
        </span>
        {readingStreak > 0 && (
          <span className="pointer-events-none rounded-md border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-1)]">
            Streak: {readingStreak}d
          </span>
        )}
        {store.activeRedGateKeyChallenge &&
          !store.activeRedGateKeyChallenge.expired &&
          !store.activeRedGateKeyChallenge.cleared && (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-rose-400/35 bg-rose-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-200">
              <KeyRound className="h-3 w-3" />
              Red Gate Key: {store.activeRedGateKeyChallenge.completedWorkouts}/
              {store.activeRedGateKeyChallenge.setsRequired}
            </span>
          )}
      </div>

      {/* Tab 1: Log Pages */}
      {tab === "log" && (
        <div className="space-y-3">
          {!activeBook ? (
            <button
              type="button"
              onClick={() => setTab("add")}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
            >
              <Plus className="h-4 w-4" />
              Add Your First Tome
            </button>
          ) : (
            <>
              <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-bold text-[var(--text-1)]">
                      {activeBook.title}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-3)]">
                      Page {activeBook.currentPage}
                      {activeBook.totalPages ? ` / ${activeBook.totalPages}` : ""}
                      {activeBook.author ? ` · ${activeBook.author}` : ""}
                    </div>
                  </div>
                  <span
                    className={`pointer-events-none shrink-0 rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      activeBook.status === "finished"
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "bg-[rgba(var(--sys-rgb),0.16)] text-[var(--sys-accent-text,var(--sys-accent))]"
                    }`}
                  >
                    {activeBook.status === "finished" ? "Finished (+4 INT)" : "Reading"}
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
                    style={{
                      transform: `scaleX(${bookPct})`,
                      background:
                        activeBook.status === "finished"
                          ? "var(--success, #10b981)"
                          : "var(--sys-accent-text, var(--sys-accent))",
                    }}
                  />
                </div>
              </div>

              {activeBook.status === "finished" ? (
                <div className="space-y-2 rounded-xl border border-emerald-400/35 bg-emerald-500/12 p-3">
                  <div className="text-[12px] font-semibold text-emerald-100">
                    This tome is locked as Finished (+4 INT earned). Reopen it
                    if counting extra pages, or switch to a new tome.
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        store.updateBookMeta(activeBook.id, { status: "reading" });
                        haptic("tap");
                      }}
                      className="min-h-[44px] rounded-xl border border-emerald-400/45 bg-emerald-500/20 font-mono text-[11px] font-bold uppercase text-emerald-100"
                    >
                      Reopen Tome
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("books")}
                      className="min-h-[44px] rounded-xl border border-white/15 bg-white/[0.06] font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
                    >
                      Switch / Add
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* 2-Row 44px Stepper */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          haptic("tap");
                          setPageInput((p) => Math.max(0, p - 1));
                        }}
                        className="min-h-[44px] min-w-[56px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[13px] font-bold text-[var(--text-1)]"
                      >
                        -1
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={pageInput}
                        onChange={(e) =>
                          setPageInput(Math.max(0, Math.round(Number(e.target.value) || 0)))
                        }
                        aria-label="Current page or backfill pages"
                        className="min-h-[44px] min-w-[84px] flex-1 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-0)] px-3 text-center font-mono text-[16px] font-extrabold text-[var(--text-1)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          haptic("tap");
                          setPageInput((p) => p + 1);
                        }}
                        className="min-h-[44px] min-w-[56px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[13px] font-bold text-[var(--text-1)]"
                      >
                        +1
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          haptic("tap");
                          setPageInput((p) => Math.max(0, p - 5));
                        }}
                        className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.03] font-mono text-[11px] font-bold text-[var(--text-2)]"
                      >
                        -5p
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          logReadingForTargetDate(activeBook, 5, isHistoricalBackfill)
                        }
                        className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.12)] font-mono text-[11px] font-bold text-[var(--text-1)]"
                      >
                        +5p Log
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          logReadingForTargetDate(activeBook, 10, isHistoricalBackfill)
                        }
                        className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.12)] font-mono text-[11px] font-bold text-[var(--text-1)]"
                      >
                        +10p Log
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          logReadingForTargetDate(activeBook, 20, isHistoricalBackfill)
                        }
                        className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.12)] font-mono text-[11px] font-bold text-[var(--text-1)]"
                      >
                        +20p Log
                      </button>
                    </div>
                  </div>

                  {negativeDeltaWarning && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 py-2 text-[11px] text-amber-100">
                      <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <span>
                        Page {pageInput} is behind current bookmark (p.
                        {activeBook.currentPage}). Use Undo below to revert an
                        entry, or bump above p.{activeBook.currentPage}.
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      isHistoricalBackfill
                        ? pageInput <= 0
                        : pageInput <= activeBook.currentPage
                    }
                    onClick={handleSaveAbsolutePage}
                    className={`flex min-h-[48px] w-full items-center justify-center rounded-xl font-mono text-[12px] font-extrabold tracking-wider uppercase ${
                      (
                        isHistoricalBackfill
                          ? pageInput <= 0
                          : pageInput <= activeBook.currentPage
                      )
                        ? "border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-muted)] cursor-not-allowed"
                        : ""
                    }`}
                    style={
                      (
                        isHistoricalBackfill
                          ? pageInput <= 0
                          : pageInput <= activeBook.currentPage
                      )
                        ? undefined
                        : {
                            background:
                              "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
                            color: "var(--sys-cta-fg, #ffffff)",
                          }
                    }
                  >
                    {isHistoricalBackfill
                      ? `Backfill +${pageInput} Pages (${targetDateKey.slice(5)})`
                      : `Log to Page ${pageInput} (+${Math.max(
                          0,
                          pageInput - activeBook.currentPage
                        )}p)`}
                  </button>
                </>
              )}
            </>
          )}

          {/* Reading Logs with 44px Undo */}
          {todayLogs.length > 0 && (
            <div className="space-y-2 border-t border-white/10 pt-2.5">
              <div className="font-mono text-[10px] font-bold uppercase text-[var(--text-3)]">
                LOGGED SESSIONS ({targetDateKey.slice(5)})
              </div>
              {todayLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-[var(--text-1)]">
                      {entry.bookTitle}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-3)]">
                      +{entry.pagesDelta}p (p.{entry.fromPage} -&gt; p.
                      {entry.toPage})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      store.removeReadingEntry(targetDateKey, entry.id);
                    }}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/12 px-2.5 font-mono text-[10px] font-bold text-amber-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Undo
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Books Shelf */}
      {tab === "books" && (
        <div className="space-y-2">
          {store.books.map((bk) => {
            const isActive = bk.id === store.activeBookId;
            return (
              <div
                key={bk.id}
                className={`space-y-2 rounded-xl border p-3 ${
                  isActive
                    ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.1)]"
                    : "border-white/10 bg-white/[0.02]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-bold text-[var(--text-1)]">
                      {bk.title}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-3)]">
                      p.{bk.currentPage}
                      {bk.totalPages ? `/${bk.totalPages}` : ""} ·{" "}
                      {bk.status.toUpperCase()}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => {
                          store.setActiveBook(bk.id);
                          setPageInput(bk.currentPage);
                          setTab("log");
                          haptic("tap");
                        }}
                        className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] px-3 font-mono text-[10px] font-bold uppercase text-[var(--text-1)]"
                      >
                        Activate
                      </button>
                    )}
                    {bk.status !== "finished" && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirmFinishId === bk.id) {
                            store.updateBookMeta(bk.id, { status: "finished" });
                            setConfirmFinishId(null);
                            haptic("victory");
                            playOmadSeal();
                          } else {
                            setConfirmFinishId(bk.id);
                            haptic("tap");
                          }
                        }}
                        className="min-h-[44px] rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-2.5 font-mono text-[10px] font-bold text-emerald-200"
                      >
                        {confirmFinishId === bk.id ? (
                          <span className="flex items-center gap-1">
                            <Check className="h-3 w-3" /> Confirm?
                          </span>
                        ) : (
                          "Finish early?"
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (confirmDeleteId === bk.id) {
                          store.deleteBook(bk.id);
                          setConfirmDeleteId(null);
                          haptic("tap");
                        } else {
                          setConfirmDeleteId(bk.id);
                          haptic("tap");
                        }
                      }}
                      aria-label={`Delete ${bk.title}`}
                      className={`flex min-h-[44px] items-center justify-center rounded-xl border px-2.5 font-mono text-[10px] font-bold ${
                        confirmDeleteId === bk.id
                          ? "border-rose-400/60 bg-rose-500/25 text-rose-100"
                          : "min-w-[44px] border-white/12 bg-white/[0.04] text-[var(--text-3)]"
                      }`}
                    >
                      {confirmDeleteId === bk.id ? (
                        "Confirm?"
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 3: Add New Tome */}
      {tab === "add" && (
        <div className="space-y-2.5">
          <input
            type="text"
            value={addTitle}
            onChange={(e) => setAddTitle(e.target.value)}
            placeholder="Book title (e.g., Almanack of Naval)"
            className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/35 px-3 text-[13px] text-[var(--text-1)]"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={addAuthor}
              onChange={(e) => setAddAuthor(e.target.value)}
              placeholder="Author (optional)"
              className="min-h-[44px] rounded-xl border border-white/15 bg-black/35 px-3 text-[13px] text-[var(--text-1)]"
            />
            <input
              type="number"
              inputMode="numeric"
              value={addTotalPages}
              onChange={(e) => setAddTotalPages(e.target.value)}
              placeholder="Total pages"
              className="min-h-[44px] rounded-xl border border-white/15 bg-black/35 px-3 font-mono text-[13px] text-[var(--text-1)]"
            />
          </div>
          <button
            type="button"
            onClick={handleCreateBook}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl font-mono text-[12px] font-extrabold uppercase"
            style={{
              background:
                "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
              color: "var(--sys-cta-fg, #ffffff)",
            }}
          >
            <Plus className="h-4 w-4" />
            Add &amp; Set Active Tome
          </button>
        </div>
      )}
    </div>
  );
}
