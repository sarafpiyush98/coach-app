"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  ShieldCheck,
  Sparkles,
  Check,
  Clock,
  Footprints,
  Wind,
  BookOpen,
  Droplets,
  PauseCircle,
} from "lucide-react";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import type {
  DailyQuestId,
  DailyQuestStatus,
  PenaltyQuestChoice,
} from "@/lib/store/types";
import { haptic } from "@/lib/sounds";

export interface RecoveryGateCardProps {
  missedDateKey?: string | null;
  lowMana?: boolean;
  amnestyBlocks?: number;
  amnestyPaused?: boolean;
  consistency30dPct?: number;
  currentHour?: number;
  onClear: (choice: PenaltyQuestChoice) => void;
  onActivateAmnesty?: () => void;
}

export function RecoveryGateCard({
  missedDateKey,
  lowMana = false,
  amnestyBlocks = 2,
  amnestyPaused = false,
  consistency30dPct = 100,
  currentHour = new Date().getHours(),
  onClear,
  onActivateAmnesty,
}: RecoveryGateCardProps) {
  const isLateNight = currentHour >= 22 || currentHour < 4;
  const allowHydrationSlot = currentHour < 19 && !lowMana;

  return (
    <div
      data-testid="recovery-gate-card"
      className="rounded-2xl border p-3.5 space-y-2.5"
      style={{
        borderColor: "rgba(251, 191, 36, 0.45)",
        background:
          "linear-gradient(135deg, rgba(251, 191, 36, 0.12), rgba(167, 139, 250, 0.12))",
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div
            className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase"
            style={{ color: "var(--recovery-accent, #fbbf24)" }}
          >
            [ RECOVERY GATE: REIGNITE VANGUARD ]
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-1)]">
            Yesterday ({missedDateKey ?? "prior day"}) closed below Tier 1
            Floor. Complete one gentle primer below to clear - zero XP or level
            penalty.
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className="pointer-events-none rounded-md border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-1)]">
            No Level Loss
          </span>
          <span className="pointer-events-none font-mono text-[10px] text-[var(--text-3)]">
            30d Consistency: {Math.round(consistency30dPct)}%
          </span>
        </div>
      </div>

      {/* 3 Calm Time-Aware 44px Recovery Directives (Zero Push-Ups / Zero Late 4L) */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onClear("mobility_5m");
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/14 px-2.5 font-mono text-[11px] font-bold text-amber-100"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          5m Gear-1 Flow
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onClear(isLateNight ? "zone1_squats_5m" : "walk_10m");
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] px-2.5 font-mono text-[11px] font-bold text-[var(--text-1)]"
        >
          {isLateNight ? (
            <>
              <Wind className="h-3.5 w-3.5 shrink-0" />
              60s Nasal Primer
            </>
          ) : (
            <>
              <Footprints className="h-3.5 w-3.5 shrink-0" />
              10m Brisk Walk
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onClear(allowHydrationSlot ? "hydration_4l" : "mobility_5m");
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-2.5 font-mono text-[11px] font-bold text-[var(--text-1)]"
        >
          {allowHydrationSlot ? (
            <>
              <Droplets className="h-3.5 w-3.5 shrink-0" />
              2L Water + ORS
            </>
          ) : (
            <>
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              Read 5p Tome
            </>
          )}
        </button>
      </div>

      {onActivateAmnesty && (
        <button
          type="button"
          disabled={amnestyPaused || amnestyBlocks <= 0}
          onClick={() => {
            haptic("tap");
            onActivateAmnesty();
          }}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 font-mono text-[11px] font-bold text-[var(--text-2)] disabled:opacity-45"
        >
          <PauseCircle className="h-3.5 w-3.5 shrink-0 text-[var(--omad-accent,var(--sys-accent-text))]" />
          {amnestyPaused
            ? "Illness / Travel Amnesty Active"
            : `Use 2-Day Illness/Travel Amnesty (${amnestyBlocks} left)`}
        </button>
      )}
    </div>
  );
}

// Backwards-compatible export alias preserved for external imports
export const PenaltyQuestCard = RecoveryGateCard;

export interface DailyQuestModalProps {
  open: boolean;
  mode?: "system" | "debrief";
  onClose: () => void;
  status: DailyQuestStatus;
  vanguardGuardArmed?: boolean;
  /** @deprecated Alias kept for callers migrating from igrisShieldedThisWeek */
  igrisShieldedThisWeek?: boolean;
  waterDone: boolean;
  waterLiters?: number;
  electrolytesDone: boolean;
  creatineDone: boolean;
  currentHour?: number;
  missedDateKey?: string | null;
  penaltyActive?: boolean;
  lowMana?: boolean;
  amnestyBlocks?: number;
  consistency30dPct?: number;
  onClearRecoveryGate?: (choice: PenaltyQuestChoice) => void;
  onActivateAmnesty?: () => void;
  onActionQuest: (questId: DailyQuestId) => void;
  onToggleRitual: (kind: "water" | "electrolytes" | "creatine") => void;
  onClaimSweep?: () => void;
  sweepClaimed?: boolean;
}

export function DailyQuestModal({
  open,
  onClose,
  status,
  vanguardGuardArmed,
  igrisShieldedThisWeek,
  waterDone,
  waterLiters = 0,
  electrolytesDone,
  creatineDone,
  currentHour = new Date().getHours(),
  missedDateKey,
  penaltyActive = false,
  lowMana = false,
  amnestyBlocks = 2,
  consistency30dPct = 100,
  onClearRecoveryGate,
  onActivateAmnesty,
  onActionQuest,
  onToggleRitual,
  onClaimSweep,
  sweepClaimed = false,
}: DailyQuestModalProps) {
  useModalBackDismiss(open, onClose);

  const guardArmed = vanguardGuardArmed ?? !igrisShieldedThisWeek;
  const isLateNight = currentHour >= 22 || currentHour < 4;

  const tier1FloorMet = status.items.some(
    (it) =>
      (it.id === "gate" || it.id === "reading" || it.id === "protein" || it.id === "steps") &&
      it.done
  );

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
            className="sys-panel-modal sys-panel max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[var(--surface-1,#0d1323)] p-4 space-y-3 shadow-2xl"
          >
            {/* Header + 44x44 Close */}
            <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--sys-accent-text,var(--sys-accent))]">
                  [ SYSTEM DIRECTIVE - DAILY QUEST ]
                </div>
                <h2 className="mt-0.5 text-[16px] font-extrabold text-[var(--text-1)]">
                  Daily Conditioning Quests ({status.completedCount}/
                  {status.totalCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onClose();
                }}
                aria-label="Close Daily Quest Modal"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-[var(--text-2)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Two-Tier Floor vs 5/5 Sweep Banner */}
            <div className="rounded-xl border border-white/10 bg-black/25 p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`pointer-events-none inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    tier1FloorMet
                      ? "bg-emerald-500/20 text-emerald-200"
                      : "bg-amber-500/18 text-amber-200"
                  }`}
                >
                  {tier1FloorMet
                    ? "Tier 1 Daily Floor: SECURED"
                    : "Tier 1 Daily Floor: IN PROGRESS"}
                </span>
                <span className="pointer-events-none inline-flex items-center gap-1 rounded border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-1)]">
                  <ShieldCheck className="h-3 w-3" />
                  Vanguard Guard: {guardArmed ? "ARMED" : "SPENT"}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-3)]">
                Complete any Tier 1 Floor (Training Gate, 5p Tome, Steps, or
                Protein Floor) to keep your streak safe. Full 5/5 is an
                optional +40 XP / +25 G Sweep bonus.
              </p>
            </div>

            {/* Optional Active Recovery Gate Inside Quest Sheet */}
            {penaltyActive && onClearRecoveryGate && (
              <RecoveryGateCard
                missedDateKey={missedDateKey}
                lowMana={lowMana}
                amnestyBlocks={amnestyBlocks}
                consistency30dPct={consistency30dPct}
                currentHour={currentHour}
                onClear={onClearRecoveryGate}
                onActivateAmnesty={onActivateAmnesty}
              />
            )}

            {/* 5 Quest Items */}
            <div className="space-y-2">
              {status.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onActionQuest(item.id);
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                    item.done
                      ? "border-emerald-400/35 bg-emerald-500/12"
                      : "border-white/12 bg-white/[0.03] hover:border-white/25"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span
                      className={`pointer-events-none flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                        item.done
                          ? "border-emerald-400 bg-emerald-500 text-black"
                          : "border-white/25 bg-black/30 text-transparent"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate text-[13px] font-bold text-[var(--text-1)]">
                      {item.label}
                    </span>
                  </div>
                  <span className="pointer-events-none shrink-0 font-mono text-[11px] font-semibold text-[var(--text-2)]">
                    {item.progress}
                  </span>
                </button>
              ))}
            </div>

            {/* Time-Gated Ritual Checks */}
            <div className="space-y-1.5 border-t border-white/10 pt-2.5">
              <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase text-[var(--text-3)]">
                <span>BIOLOGICAL RITUALS</span>
                {isLateNight && (
                  <span className="flex items-center gap-1 text-[var(--sys-accent-text,var(--sys-accent))]">
                    <Clock className="h-3 w-3" /> Sleep Window Mode
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onToggleRitual("water");
                  }}
                  className={`min-h-[44px] rounded-xl border px-2 font-mono text-[11px] font-bold ${
                    waterDone
                      ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--sys-accent-text,var(--sys-accent))]"
                      : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
                  }`}
                >
                  H2O ({waterLiters}/4L)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onToggleRitual("electrolytes");
                  }}
                  className={`min-h-[44px] rounded-xl border px-2 font-mono text-[11px] font-bold ${
                    electrolytesDone
                      ? "border-emerald-400/45 bg-emerald-500/18 text-emerald-100"
                      : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
                  }`}
                >
                  Salt / ORS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onToggleRitual("creatine");
                  }}
                  className={`min-h-[44px] rounded-xl border px-2 font-mono text-[11px] font-bold ${
                    creatineDone
                      ? "border-emerald-400/45 bg-emerald-500/18 text-emerald-100"
                      : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
                  }`}
                >
                  Creatine
                </button>
              </div>
            </div>

            {/* Optional 5/5 Sweep Claim + Primary Acknowledge CTA */}
            {status.allDone && onClaimSweep && !sweepClaimed ? (
              <button
                type="button"
                onClick={() => {
                  haptic("victory");
                  onClaimSweep();
                  onClose();
                }}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl font-mono text-[12px] font-extrabold tracking-wider uppercase"
                style={{
                  background:
                    "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                <Sparkles className="h-4 w-4" />
                CLAIM 5/5 SWEEP BONUS (+40 XP · +25 G)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onClose();
                }}
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl font-mono text-[12px] font-extrabold tracking-wider uppercase"
                style={{
                  background:
                    "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                RETURN TO COMMAND DECK
              </button>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
