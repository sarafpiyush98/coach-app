"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, ChevronRight, Droplets, Pill, Shield, Sparkles, X, Zap } from "lucide-react";
import type {
  DailyQuestId,
  DailyQuestStatus,
  PenaltyQuestChoice,
  PenaltyQuestStatus,
} from "@/lib/monarch-store";
import { haptic } from "@/lib/sounds";
import { useModalBackDismiss } from "@/lib/use-modal-back";

const PENALTY_COMEBACK_OPTIONS: Array<{
  choice: PenaltyQuestChoice;
  label: string;
}> = [
  { choice: "walk_10m", label: "10m Brisk Walk" },
  { choice: "pushups_20", label: "20 Push-Ups" },
  { choice: "hydration_4l", label: "4L Hydration" },
];

export function PenaltyQuestCard({
  missedDateKey,
  onClear,
}: {
  missedDateKey?: string | null;
  onClear: (
    choice: PenaltyQuestChoice,
    label: string,
    coords?: { x?: number; y?: number }
  ) => void;
}) {
  return (
    <div
      style={{ "--hud-corner-color": "rgba(239, 68, 68, 0.85)" } as React.CSSProperties}
      className="rounded-2xl p-3.5 bg-[#ef4444]/12 border border-[#ef4444]/50 shadow-[0_0_24px_rgba(239,68,68,0.18)] hud-corners space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[#fca5a5] flex items-center gap-1.5">
            <AlertTriangle size={13} className="text-[#f87171] shrink-0" />
            <span className="truncate">[ ! PENALTY QUEST: SURVIVE THE DESERT ]</span>
          </p>
          <p className="text-[11px] text-[#fecaca]/85 leading-snug">
            Missed {missedDateKey ?? "yesterday"} after Igris Shield burned. Clear 1 comeback task (+40 XP) to restore your streak.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {PENALTY_COMEBACK_OPTIONS.map((opt) => (
          <motion.button
            key={opt.choice}
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={(e) => {
              haptic("quest");
              onClear(opt.choice, opt.label, { x: e.clientX, y: e.clientY });
            }}
            className="min-w-0 px-1.5 py-2 rounded-xl bg-[#ef4444]/20 hover:bg-[#ef4444]/30 border border-[#ef4444]/50 text-[#fee2e2] text-[11px] font-semibold leading-tight text-center transition-colors"
          >
            {opt.label}
          </motion.button>
        ))}
      </div>
    </div>
  );
}

interface DailyQuestModalProps {
  open: boolean;
  mode: "briefing" | "complete";
  onClose: () => void;
  status: DailyQuestStatus;
  igrisShieldedThisWeek: boolean;
  waterDone: boolean;
  electrolytesDone: boolean;
  creatineDone: boolean;
  onActionQuest: (id: DailyQuestId) => void;
  onToggleRitual: (
    kind: "water" | "electrolytes" | "creatine",
    label: string,
    coords?: { x?: number; y?: number }
  ) => void;
  penaltyStatus?: PenaltyQuestStatus;
  onClearPenaltyQuest?: (
    choice: PenaltyQuestChoice,
    label: string,
    coords?: { x?: number; y?: number }
  ) => void;
}

export function DailyQuestModal({
  open,
  mode,
  onClose,
  status,
  igrisShieldedThisWeek,
  waterDone,
  electrolytesDone,
  creatineDone,
  onActionQuest,
  onToggleRitual,
  penaltyStatus,
  onClearPenaltyQuest,
}: DailyQuestModalProps) {
  useModalBackDismiss(open, onClose);

  const isComplete = mode === "complete" || status.allDone;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Daily Quest System Notification"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            style={
              {
                "--hud-corner-color": isComplete
                  ? "rgba(74, 222, 128, 0.85)"
                  : "rgba(var(--sys-rgb), 0.8)",
              } as React.CSSProperties
            }
            className="w-full max-w-md rounded-2xl system-window hud-corners p-5 space-y-4 max-h-[88vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.2em] ${
                    isComplete
                      ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                      : ""
                  }`}
                  style={
                    isComplete
                      ? undefined
                      : {
                          backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                          borderColor: "rgba(var(--sys-rgb), 0.45)",
                          color: "var(--sys-accent)",
                        }
                  }
                >
                  <Sparkles size={11} />
                  <span>{isComplete ? "[ ! DAILY QUEST COMPLETE ]" : "[ ! QUEST INFO ]"}</span>
                </div>
                <h2 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Daily Quest - Strength Prep
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--surface-2)]/80 flex items-center justify-center text-[var(--text-secondary)] hover:text-white shrink-0"
                aria-label="Close Daily Quest"
              >
                <X size={15} />
              </button>
            </div>

            {/* 5 Daily Quests */}
            <div className="space-y-2">
              <div
                className="flex items-center justify-between text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-widest"
                style={{ color: "var(--sys-accent)" }}
              >
                <span>GOAL</span>
                <span>
                  {status.completedCount} / {status.totalCount} CLEARED
                </span>
              </div>

              <div className="space-y-1.5">
                {status.items.map((item) => (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      haptic("tick");
                      onClose();
                      onActionQuest(item.id);
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
                      item.done
                        ? "bg-[#22c55e]/10 border-[#22c55e]/35"
                        : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] hover:border-[var(--border-accent)]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                          item.done
                            ? "bg-[#22c55e] border-[#22c55e] text-[#051b0e] shadow-[0_0_8px_rgba(34,197,94,0.6)]"
                            : "bg-[var(--surface-1)]"
                        }`}
                        style={
                          item.done
                            ? undefined
                            : { borderColor: "rgba(var(--sys-rgb), 0.55)" }
                        }
                      >
                        {item.done && <Check size={11} strokeWidth={3} />}
                      </span>
                      <span
                        className={`text-xs font-medium truncate ${
                          item.done
                            ? "text-[#dcfce7] line-through decoration-[#22c55e]/60"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                      <span
                        className={item.done ? "text-[#4ade80] font-semibold" : undefined}
                        style={item.done ? undefined : { color: "var(--sys-accent)" }}
                      >
                        [{item.progress}]
                      </span>
                      {!item.done && (
                        <ChevronRight size={13} className="text-[var(--text-muted)]" />
                      )}
                    </div>
                  </motion.button>
                ))}
              </div>
            </div>

            {/* 3-Pill Daily Rituals Quick-Check */}
            <div className="space-y-1.5 pt-1">
              <p className="text-[10px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                SUB-QUESTS · HYDRATION &amp; CREATINE
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={(e) =>
                    onToggleRitual("water", "4L Water", { x: e.clientX, y: e.clientY })
                  }
                  className={`h-8 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                    waterDone
                      ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]"
                      : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  <Droplets size={11} />
                  <span>4L Water</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={(e) =>
                    onToggleRitual("electrolytes", "Electrolytes", {
                      x: e.clientX,
                      y: e.clientY,
                    })
                  }
                  className={`h-8 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                    electrolytesDone
                      ? ""
                      : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                  style={
                    electrolytesDone
                      ? {
                          backgroundColor: "rgba(var(--sys-rgb), 0.15)",
                          borderColor: "rgba(var(--sys-rgb), 0.42)",
                          color: "var(--sys-accent)",
                        }
                      : undefined
                  }
                >
                  <Zap size={11} />
                  <span>Salt/ORS</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={(e) =>
                    onToggleRitual("creatine", "Creatine 5g", {
                      x: e.clientX,
                      y: e.clientY,
                    })
                  }
                  className={`h-8 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                    creatineDone
                      ? "bg-[#8b5cf6]/15 border-[#8b5cf6]/40 text-[#c4b5fd]"
                      : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  <Pill size={11} />
                  <span>Creatine</span>
                </motion.button>
              </div>
            </div>

            {/* Footer Penalty Zone, Cleared Badge, Warning, or Sweep Reward */}
            {penaltyStatus?.active && !penaltyStatus.clearedToday && onClearPenaltyQuest ? (
              <PenaltyQuestCard
                missedDateKey={penaltyStatus.missedDateKey}
                onClear={onClearPenaltyQuest}
              />
            ) : (
              <>
                {penaltyStatus?.clearedToday && (
                  <div className="px-3 py-2 rounded-xl bg-[#22c55e]/12 border border-[#22c55e]/40 flex items-center justify-center gap-1.5 text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wider text-[#4ade80]">
                    <Check size={12} strokeWidth={3} />
                    <span>PENALTY CLEARED · STREAK RESTORED</span>
                  </div>
                )}

                {isComplete ? (
                  <div className="p-3 rounded-xl bg-[#22c55e]/12 border border-[#22c55e]/40 text-center space-y-0.5">
                    <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[#4ade80]">
                      ALL 5 QUESTS CLEARED · +50 XP DAILY SWEEP BONUS
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      The System acknowledges your discipline, Hunter.
                    </p>
                  </div>
                ) : !penaltyStatus?.clearedToday ? (
                  <div className="p-3 rounded-xl bg-[#ef4444]/8 border border-[#ef4444]/30 flex items-center justify-between gap-2.5">
                    <p className="text-[11px] text-[#fca5a5] leading-snug">
                      <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wider text-[#f87171] mr-1">
                        WARNING:
                      </span>
                      Failing the daily quest invokes the Penalty Zone.
                    </p>
                    <span
                      className={`shrink-0 px-2 py-1 rounded-lg border font-mono text-[10px] inline-flex items-center gap-1 ${
                        igrisShieldedThisWeek
                          ? "bg-[#f59e0b]/15 border-[#f59e0b]/35 text-[#fbbf24]"
                          : "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
                      }`}
                    >
                      <Shield size={10} />
                      <span>{igrisShieldedThisWeek ? "USED" : "ARMED"}</span>
                    </span>
                  </div>
                ) : null}
              </>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                haptic("tick");
                onClose();
              }}
              className={`w-full h-11 rounded-xl font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-colors border ${
                isComplete
                  ? "bg-[#22c55e] hover:bg-[#16a34a] border-[#22c55e]/60 text-[#051b0e] shadow-[0_0_20px_rgba(34,197,94,0.35)]"
                  : "hover:opacity-90"
              }`}
              style={
                isComplete
                  ? undefined
                  : {
                      backgroundColor: "var(--sys-accent-2)",
                      borderColor: "rgba(var(--sys-rgb), 0.55)",
                      color: "var(--sys-cta-fg, #ffffff)",
                      boxShadow: "0 0 20px rgba(var(--sys-rgb), 0.3)",
                    }
              }
            >
              {isComplete ? "ENTER SYSTEM" : "ACCEPT QUEST"}
            </motion.button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
