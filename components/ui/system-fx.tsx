"use client";

import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { AnimatePresence, motion } from "framer-motion";
import { Award, Check, Crown, Flame, ShieldAlert, Sparkles, Swords, Trophy } from "lucide-react";
import { MonarchVfxCanvas } from "@/components/vfx/MonarchVfxCanvas";
import { pickShadowQuote, sanitizeToAsciiSystemText } from "@/lib/lore-voice";
import {
  computeMonarchStats,
  evaluateShadowExtractions,
  levelFromMonarchXp,
  useMonarchStore,
  type ArmorBreakTier,
  type BossPhase,
  type SessionEffort,
  type ShadowGrade,
  type ShadowId,
} from "@/lib/monarch-store";
import { rankAuraRgb } from "@/lib/ranks";
import { dispatchCue, haptic } from "@/lib/sounds";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { emitVfx } from "@/lib/vfx-bus";

export type FloatTone = "blue" | "violet" | "gold" | "green";

export interface FloatingPop {
  id: string;
  text: string;
  tone: FloatTone;
  xPct: number;
  yPx: number;
}

export interface LevelUpPayload {
  prevLevel: number;
  newLevel: number;
  prevRank: string;
  newRank: string;
  rankChanged: boolean;
  benefit: string;
}

export interface ArisePayload {
  id: string;
  name: string;
  title: string;
  reason?: string;
  subtitle?: string;
  grade?: ShadowGrade;
  oathLine?: string;
  passiveHook?: string;
}

export interface GateClearedPayload {
  workoutId?: string;
  dateKey?: string;
  selectedEffort?: SessionEffort;
  splitTitle: string;
  rankTag: string;
  setsCompleted: number;
  totalSets: number;
  tonnageKg: number;
  durationMin: number;
  avgRestSec: number | null;
  bossDamageDealt: number;
  bossName?: string;
  isCrit?: boolean;
  bossHpBefore?: number;
  bossHpAfter?: number;
  bossMaxHp?: number;
  bossSlain?: boolean;
  goldEarned?: number;
  xpAwarded: number;
  comboMultiplier: number;
  prsHit: number;
  newBenchE1rm?: number;
  isBenchPr: boolean;
  beforeXp: number;
  afterXp: number;
  nextSplitLabel: string;
  armorBreakTier?: ArmorBreakTier;
  armorBreakPct?: number;
  weaknessMatched?: boolean;
  weaknessPct?: number;
  prCritPct?: number;
  executionPct?: number;
  executionBountyGold?: number;
  whetstonePct?: number;
  whetstoneRefunded?: boolean;
  bossPhase?: BossPhase;
  enragedMitigated?: boolean;
  overloadDamped?: boolean;
  lowManaCredited?: boolean;
  nutritionFloorUnmet?: boolean;
}

export interface DailyQuestSweepPayload {
  xpAwarded: number;
  goldEarned: number;
  bossDamageDealt: number;
  comboMultiplier: number;
  isMonarch?: boolean;
}

export interface RecoveryOrDebriefPayload {
  kind: "recovery_gate" | "weekly_debrief";
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export type ActiveModalKind =
  | "gate_cleared"
  | "level_up"
  | "arise"
  | "daily_quest_sweep"
  | "recovery_debrief"
  | null;

interface SystemFxState {
  floats: FloatingPop[];
  levelUpModal: LevelUpPayload | null;
  gateClearedModal: GateClearedPayload | null;
  ariseModal: ArisePayload | null;
  ariseQueue: ArisePayload[];
  dailyQuestSweepModal: DailyQuestSweepPayload | null;
  recoveryDebriefModal: RecoveryOrDebriefPayload | null;
  breathGapping: boolean;
  spawnFloat: (input: {
    text: string;
    tone?: FloatTone;
    x?: number;
    y?: number;
  }) => void;
  removeFloat: (id: string) => void;
  showLevelUp: (payload: LevelUpPayload) => void;
  dismissLevelUp: () => void;
  showGateCleared: (payload: GateClearedPayload) => void;
  setGateClearedEffort: (effort: SessionEffort) => void;
  dismissGateCleared: () => void;
  showArise: (payload: ArisePayload) => void;
  enqueueAriseBatch: (payloads: ArisePayload[]) => void;
  dismissArise: () => void;
  claimAllArise: () => void;
  showDailyQuestSweep: (payload: DailyQuestSweepPayload) => void;
  dismissDailyQuestSweep: () => void;
  showRecoveryDebrief: (payload: RecoveryOrDebriefPayload) => void;
  dismissRecoveryDebrief: () => void;
}

const SHADOW_LORE_META: Record<
  ShadowId,
  { oathLine: string; passiveHook: string }
> = {
  igris: {
    oathLine: "*[Kneels silently; blood-red plume sweeps the floor.]*",
    passiveHook: "Vanguard Guard + 5%..12.5% recovery/steady DMG",
  },
  iron: {
    oathLine: "*[Slams tower shield twice; rises in heavy iron.]*",
    passiveHook: "+6%..14% DMG on joint-flag or machine swaps",
  },
  greed: {
    oathLine: "Window locked. Even ashes obey the Sovereign.",
    passiveHook: "OMAD Seal DMG upgraded to +2,000..+3,200",
  },
  kaisel: {
    oathLine: "*[Shadow wings unfurl; a low screech splits the dark.]*",
    passiveHook: "50% 2nd cardio credit + +400..850 flat DMG",
  },
  vulcan: {
    oathLine: "Iron yields only to verified weight, Sovereign.",
    passiveHook: "+6%..14% DMG on >=70kg Bench + Spotter",
  },
  bellion: {
    oathLine: "First shadow of the true Sovereign. All gates bow.",
    passiveHook: "2x PR bonus XP + +5%..12% PR Crit inside cap",
  },
};

const GRADE_LABELS: Record<ShadowGrade, string> = {
  1: "G1 NORMAL",
  2: "G2 KNIGHT",
  3: "G3 ELITE KNIGHT",
  4: "G4 MARSHAL",
};

function makeFxId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

let breathTimerId: number | null = null;

function getBreathGapMs(): number {
  if (typeof window === "undefined") return 160;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 80 : 160;
}

function getNextQueuedKind(state: SystemFxState): ActiveModalKind {
  if (state.gateClearedModal) return "gate_cleared";
  if (state.levelUpModal) return "level_up";
  if (state.ariseQueue.length > 0) return "arise";
  if (state.dailyQuestSweepModal) return "daily_quest_sweep";
  if (state.recoveryDebriefModal) return "recovery_debrief";
  return null;
}

function triggerBreathGapIfQueued(
  set: (partial: Partial<SystemFxState>) => void,
  get: () => SystemFxState
): void {
  const nextKind = getNextQueuedKind(get());
  if (!nextKind) {
    set({ breathGapping: false });
    return;
  }
  if (typeof window === "undefined") {
    set({ breathGapping: false });
    return;
  }
  if (breathTimerId !== null) {
    window.clearTimeout(breathTimerId);
  }
  set({ breathGapping: true });
  breathTimerId = window.setTimeout(() => {
    breathTimerId = null;
    set({ breathGapping: false });
  }, getBreathGapMs());
}

function normalizeAriseItem(payload: ArisePayload): ArisePayload {
  const sid = payload.id as ShadowId;
  const meta = SHADOW_LORE_META[sid];
  const fallbackQuote = meta?.oathLine ?? pickShadowQuote(sid in SHADOW_LORE_META ? sid : "igris");
  return {
    ...payload,
    reason: payload.reason ?? payload.subtitle ?? "",
    oathLine: sanitizeToAsciiSystemText(payload.oathLine ?? fallbackQuote),
    passiveHook: sanitizeToAsciiSystemText(
      payload.passiveHook ?? meta?.passiveHook ?? payload.subtitle ?? payload.reason ?? ""
    ),
  };
}

export const useSystemFxStore = create<SystemFxState>((set, get) => ({
  floats: [],
  levelUpModal: null,
  gateClearedModal: null,
  ariseModal: null,
  ariseQueue: [],
  dailyQuestSweepModal: null,
  recoveryDebriefModal: null,
  breathGapping: false,

  spawnFloat: ({ text, tone = "blue", x, y }) => {
    const vw = typeof window !== "undefined" ? Math.max(window.innerWidth, 320) : 412;
    const vh = typeof window !== "undefined" ? Math.max(window.innerHeight, 540) : 915;
    const rawXPct = typeof x === "number" && x > 0 ? (x / vw) * 100 : 50;
    const xPct = Math.max(16, Math.min(84, rawXPct));
    const rawYPx = typeof y === "number" && y > 0 ? y - 14 : vh * 0.34;
    const yPx = Math.max(76, Math.min(vh - 120, rawYPx));

    const id = makeFxId();
    set((s) => ({
      floats: [
        ...s.floats.slice(-7),
        { id, text: sanitizeToAsciiSystemText(text), tone, xPct, yPx },
      ],
    }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((s) => ({ floats: s.floats.filter((f) => f.id !== id) }));
      }, 1050);
    }
  },

  removeFloat: (id) =>
    set((s) => ({ floats: s.floats.filter((f) => f.id !== id) })),

  showLevelUp: (payload) => set({ levelUpModal: payload }),

  dismissLevelUp: () => {
    set({ levelUpModal: null });
    triggerBreathGapIfQueued(set, get);
  },

  showGateCleared: (payload) => set({ gateClearedModal: payload }),

  setGateClearedEffort: (effort) =>
    set((s) =>
      s.gateClearedModal
        ? { gateClearedModal: { ...s.gateClearedModal, selectedEffort: effort } }
        : s
    ),

  dismissGateCleared: () => {
    set({ gateClearedModal: null });
    triggerBreathGapIfQueued(set, get);
  },

  showArise: (payload) => {
    const normalized = normalizeAriseItem(payload);
    set((s) => {
      if (s.ariseQueue.some((item) => item.id === normalized.id)) {
        return s;
      }
      const nextQueue = [...s.ariseQueue, normalized];
      return {
        ariseQueue: nextQueue,
        ariseModal: nextQueue[0] ?? null,
      };
    });
  },

  enqueueAriseBatch: (payloads) => {
    if (payloads.length === 0) return;
    set((s) => {
      const seen = new Set(s.ariseQueue.map((item) => item.id));
      const added = payloads
        .map(normalizeAriseItem)
        .filter((item) => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
      if (added.length === 0) return s;
      const nextQueue = [...s.ariseQueue, ...added];
      return {
        ariseQueue: nextQueue,
        ariseModal: nextQueue[0] ?? null,
      };
    });
  },

  dismissArise: () => {
    const dismissedId = get().ariseQueue[0]?.id;
    set((s) => {
      const rest = dismissedId
        ? s.ariseQueue.filter((item) => item.id !== dismissedId)
        : s.ariseQueue.slice(1);
      return {
        ariseQueue: rest,
        ariseModal: rest[0] ?? null,
      };
    });
    if (dismissedId) {
      useMonarchStore.getState().dismissAriseById(dismissedId);
    } else {
      useMonarchStore.getState().shiftArise();
    }
    triggerBreathGapIfQueued(set, get);
  },

  claimAllArise: () => {
    set({ ariseQueue: [], ariseModal: null });
    useMonarchStore.getState().clearAriseQueue();
    triggerBreathGapIfQueued(set, get);
  },

  showDailyQuestSweep: (payload) => set({ dailyQuestSweepModal: payload }),

  dismissDailyQuestSweep: () => {
    set({ dailyQuestSweepModal: null });
    triggerBreathGapIfQueued(set, get);
  },

  showRecoveryDebrief: (payload) => set({ recoveryDebriefModal: payload }),

  dismissRecoveryDebrief: () => {
    set({ recoveryDebriefModal: null });
    triggerBreathGapIfQueued(set, get);
  },
}));

const FLOAT_TONE_CLASS: Record<FloatTone, string> = {
  blue: "text-[var(--sys-accent-text,var(--sys-accent))]",
  violet: "text-[var(--omad-accent,var(--purple))]",
  gold: "text-[var(--warning)]",
  green: "text-[var(--success)]",
};

function formatMinsSecs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function GateClearedBody({
  modal,
  onSetEffort,
  onDismiss,
}: {
  modal: GateClearedPayload;
  onSetEffort: (effort: SessionEffort) => void;
  onDismiss: () => void;
}) {
  const gateAfterLvl = levelFromMonarchXp(modal.afterXp);
  const gateBeforeLvl = levelFromMonarchXp(modal.beforeXp);
  const gateBeforeRatio =
    gateBeforeLvl.level === gateAfterLvl.level
      ? Math.max(0, Math.min(1, gateBeforeLvl.progress / 100))
      : 0;
  const gateAfterRatio = Math.max(0, Math.min(1, gateAfterLvl.progress / 100));

  const maxHp = modal.bossMaxHp ?? 0;
  const hpBefore = Math.max(0, Math.min(maxHp, modal.bossHpBefore ?? maxHp));
  const hpAfter = Math.max(0, Math.min(maxHp, modal.bossHpAfter ?? hpBefore));
  const ratioBefore = maxHp > 0 ? Math.max(0, Math.min(1, hpBefore / maxHp)) : 0;
  const ratioAfter = maxHp > 0 ? Math.max(0, Math.min(1, hpAfter / maxHp)) : 0;
  const pctAfter = maxHp > 0 ? Math.round(ratioAfter * 1000) / 10 : 0;

  const prCritPct = modal.prCritPct ?? 25;
  const armorTier = modal.armorBreakTier ?? "INTACT";

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Gate Cleared Summary"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] flex items-center justify-center sys-modal-scrim p-3.5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: "spring", stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[384px] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl sys-panel-modal hud-corners p-4 space-y-3"
      >
        <div className="text-center space-y-1">
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.2em]"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.15)",
              borderColor: "rgba(var(--sys-rgb), 0.45)",
              color: "var(--sys-accent-text, var(--sys-accent))",
            }}
          >
            <Swords size={12} />
            <span>[ ! GATE CLEARED ]</span>
          </div>
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold uppercase tracking-wider text-[var(--text-primary)]">
            {sanitizeToAsciiSystemText(modal.splitTitle)}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {modal.rankTag} · {modal.comboMultiplier}x Combo Active
          </p>
        </div>

        {(modal.isBenchPr || modal.prsHit > 0) && (
          <div
            className="p-3 rounded-xl bg-[var(--warning)]/12 border flex items-center gap-2.5"
            style={{ borderColor: "var(--sys-pr-border, var(--warning))" }}
          >
            <Trophy size={16} className="text-[var(--warning)] shrink-0" />
            <div className="min-w-0">
              <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[var(--warning)]">
                {modal.isBenchPr && modal.newBenchE1rm
                  ? `CARTENON SENTINEL STRUCK · ${modal.newBenchE1rm} KG BENCH e1RM`
                  : `${modal.prsHit} PERSONAL RECORD${modal.prsHit > 1 ? "S" : ""} BROKEN`}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                New strength ceiling etched into Monarch Ledger.
              </p>
            </div>
          </div>
        )}

        {/* Boss HP Drain Bar (GPU scaleX + Ghost Trail) */}
        {modal.bossName && maxHp > 0 && (
          <div className="p-3 rounded-xl bg-[var(--surface-0)]/90 border border-[var(--danger)]/35 space-y-2">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] truncate min-w-0">
                {modal.bossName}
              </span>
              <div className="flex items-center gap-1.5 shrink-0 font-mono num-tabular text-[10px]">
                <span className="font-bold text-[var(--danger-text)]">
                  -{modal.bossDamageDealt.toLocaleString()} DMG
                </span>
                {typeof modal.goldEarned === "number" && modal.goldEarned > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--warning)]/15 border border-[var(--warning)]/40 font-bold text-[var(--warning)]">
                    +{modal.goldEarned.toLocaleString()} G
                  </span>
                )}
              </div>
            </div>

            <div className="relative h-2.5 rounded-full bg-[var(--surface-2)] overflow-hidden border border-[var(--danger)]/30">
              <motion.div
                initial={{ scaleX: ratioBefore }}
                animate={{ scaleX: ratioAfter }}
                transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1], delay: 0.18 }}
                className="absolute inset-0 boss-hp-ghost"
              />
              <motion.div
                initial={{ scaleX: ratioBefore }}
                animate={{ scaleX: ratioAfter }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: 0.08 }}
                className="absolute inset-0 boss-hp-fill"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 boss-hp-segments pointer-events-none"
              />
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono num-tabular text-[var(--text-muted)]">
              <span>
                {hpAfter.toLocaleString()} / {maxHp.toLocaleString()} HP
              </span>
              <span>{Math.round(pctAfter)}% LEFT</span>
            </div>

            {/* Additive Combat Chips + Execution Bounty */}
            <div className="flex flex-wrap gap-1.5 font-mono num-tabular text-[10px]">
              {(modal.isCrit || modal.prsHit > 0) && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--warning)]/18 border border-[var(--warning)]/50 font-bold text-[var(--warning)]">
                  PR CRIT +{prCritPct}%
                </span>
              )}
              {armorTier === "SHATTERED" && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--success)]/18 border border-[var(--success)]/50 font-bold text-[var(--success)]">
                  SHATTERED +{modal.armorBreakPct ?? 18}%
                </span>
              )}
              {armorTier === "CRACKED" && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--warning)]/15 border border-[var(--warning)]/45 font-bold text-[var(--warning)]">
                  CRACKED +{modal.armorBreakPct ?? 10}%
                </span>
              )}
              {modal.weaknessMatched && (
                <span
                  className="pointer-events-none px-1.5 py-0.5 rounded border font-bold"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                    borderColor: "rgba(var(--sys-rgb), 0.42)",
                    color: "var(--sys-accent-text, var(--sys-accent))",
                  }}
                >
                  WEAKNESS +{modal.weaknessPct ?? 15}%
                </span>
              )}
              {typeof modal.executionPct === "number" && modal.executionPct > 0 && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--warning)]/16 border border-[var(--warning)]/45 font-bold text-[var(--warning)]">
                  EXECUTION +{modal.executionPct}%
                </span>
              )}
              {typeof modal.executionBountyGold === "number" &&
                modal.executionBountyGold > 0 && (
                  <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--warning)]/20 border border-[var(--warning)]/55 font-bold text-[var(--warning)]">
                    +{modal.executionBountyGold} G EXECUTION BOUNTY
                  </span>
                )}
              {typeof modal.whetstonePct === "number" && modal.whetstonePct > 0 && (
                <span
                  className="pointer-events-none px-1.5 py-0.5 rounded border font-bold"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                    borderColor: "rgba(var(--sys-rgb), 0.42)",
                    color: "var(--sys-accent-text, var(--sys-accent))",
                  }}
                >
                  WHETSTONE +{modal.whetstonePct}%
                </span>
              )}
              {modal.whetstoneRefunded && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  WHETSTONE REFUNDED
                </span>
              )}
              {modal.enragedMitigated && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--danger)]/15 border border-[var(--danger)]/40 text-[var(--danger-text)]">
                  ENRAGED 0.90x
                </span>
              )}
              {modal.overloadDamped && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--warning)]/15 border border-[var(--warning)]/40 text-[var(--warning)]">
                  OVERLOAD 0.75x
                </span>
              )}
              {modal.lowManaCredited && (
                <span className="pointer-events-none px-1.5 py-0.5 rounded bg-[var(--success)]/15 border border-[var(--success)]/40 text-[var(--success)]">
                  LOW-MANA 100%
                </span>
              )}
            </div>

            {modal.nutritionFloorUnmet && armorTier === "INTACT" && (
              <p className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                <ShieldAlert size={11} className="text-[var(--warning)] shrink-0" />
                <span>Armor uncracked: nutrition safety floor unmet</span>
              </p>
            )}

            {modal.bossSlain && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[var(--warning)]/18 border border-[var(--warning)]/60 text-center font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.16em] text-[var(--warning)]">
                [ ! BOSS SLAIN · NEXT GATE OPEN ]
              </div>
            )}
          </div>
        )}

        {/* XP Bar Fill (GPU scaleX + decoupled tip spark) */}
        <div className="p-3 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-accent)] space-y-2">
          <div className="flex items-center justify-between text-xs font-mono num-tabular">
            <span
              className="font-semibold"
              style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}
            >
              Lv.{gateAfterLvl.level} · {gateAfterLvl.rank.title}
            </span>
            <span className="text-[var(--success)] font-bold">
              +{modal.xpAwarded} XP
            </span>
          </div>
          <div className="relative h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <motion.div
              initial={{ scaleX: gateBeforeRatio }}
              animate={{ scaleX: gateAfterRatio }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1], delay: 0.12 }}
              className="absolute inset-0 progress-blue mana-bar-fill"
            />
            {gateAfterRatio > 0 && (
              <motion.div
                aria-hidden="true"
                initial={{ x: `${(gateBeforeRatio - 1) * 100}%` }}
                animate={{ x: `${(gateAfterRatio - 1) * 100}%` }}
                transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1], delay: 0.12 }}
                className="mana-bar-tip-track"
              >
                <span className="mana-bar-tip" />
              </motion.div>
            )}
          </div>
          <p className="text-[10px] font-mono num-tabular text-[var(--text-muted)] text-right">
            {gateAfterLvl.xpIntoLevel} / {gateAfterLvl.currentLevelXp} XP
          </p>
        </div>

        {/* 4-Tile Combat Stats */}
        <div className="grid grid-cols-2 gap-2 font-mono num-tabular">
          <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)] min-w-0">
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Flame size={11} className="text-[var(--warning)] shrink-0" />
              <span className="truncate">NORM. TONNAGE</span>
            </div>
            <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
              {modal.tonnageKg > 0
                ? `${modal.tonnageKg.toLocaleString()} kg`
                : `${modal.setsCompleted} sets`}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)] min-w-0">
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Check size={11} className="text-[var(--success)] shrink-0" />
              <span className="truncate">SETS CLEARED</span>
            </div>
            <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
              {modal.setsCompleted} / {modal.totalSets}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)] min-w-0">
            <div className="text-[10px] text-[var(--text-muted)] truncate">TIME / AVG REST</div>
            <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
              {modal.durationMin > 0 ? `${modal.durationMin}m` : "Done"}
              {modal.avgRestSec !== null ? ` · ${formatMinsSecs(modal.avgRestSec)}` : ""}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)] min-w-0">
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Swords size={11} className="text-[var(--success)] shrink-0" />
              <span className="truncate">BOSS DAMAGE</span>
            </div>
            <div className="text-sm font-bold text-[var(--success)] mt-0.5">
              {modal.bossDamageDealt.toLocaleString()} DMG
            </div>
          </div>
        </div>

        {modal.nextSplitLabel && (
          <div
            className="px-3 py-2 rounded-xl border text-center font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider font-mono"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.1)",
              borderColor: "rgba(var(--sys-rgb), 0.3)",
              color: "var(--sys-accent-text, var(--sys-accent))",
            }}
          >
            NEXT GATE UNLOCKED -&gt; {sanitizeToAsciiSystemText(modal.nextSplitLabel)}
          </div>
        )}

        {/* Exertion Telemetry (44px min-height) */}
        {modal.workoutId && modal.dateKey && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-widest text-[var(--text-muted)]">
              <span>EXERTION TELEMETRY</span>
              {modal.selectedEffort && (
                <span style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}>
                  {modal.selectedEffort === "easy"
                    ? "Load ceiling ready (+increment)"
                    : modal.selectedEffort === "solid"
                      ? "Output within target band"
                      : modal.selectedEffort === "grinder"
                        ? "Peak strain registered"
                        : "Recovery hold + Low-Mana flag"}
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  {
                    id: "easy",
                    label: "Easy",
                    tone: "border-[var(--success)]/55 bg-[var(--success)]/15 text-[var(--success)]",
                  },
                  {
                    id: "solid",
                    label: "Solid",
                    tone: "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--sys-accent-text,var(--sys-accent))]",
                  },
                  {
                    id: "grinder",
                    label: "Grinder",
                    tone: "border-[var(--warning)]/55 bg-[var(--warning)]/15 text-[var(--warning)]",
                  },
                  {
                    id: "fatigued",
                    label: "Fatigued",
                    tone: "border-[var(--omad-accent)]/55 bg-[var(--omad-accent)]/18 text-[var(--omad-accent)]",
                  },
                ] as const
              ).map((opt) => {
                const active = modal.selectedEffort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      haptic("tick");
                      onSetEffort(opt.id);
                      useMonarchStore
                        .getState()
                        .setWorkoutEffort(modal.dateKey!, modal.workoutId!, opt.id);
                    }}
                    className={`min-h-[44px] px-1 rounded-xl border text-[11px] font-semibold transition-colors ${
                      active
                        ? opt.tone
                        : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            haptic("tick");
            onDismiss();
          }}
          className="w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
          style={{
            background: "var(--sys-cta-bg)",
            borderColor: "rgba(var(--sys-rgb), 0.55)",
            color: "var(--sys-cta-fg)",
            boxShadow: "0 0 20px rgba(var(--sys-rgb), 0.28)",
          }}
        >
          CLAIM &amp; CONTINUE
        </motion.button>
      </motion.div>
    </motion.div>
  );
}

function LevelUpBody({
  modal,
  onDismiss,
}: {
  modal: LevelUpPayload;
  onDismiss: () => void;
}) {
  const mountedAtRef = useRef(0);
  const stats = useMonarchStore((s) => computeMonarchStats(s));
  const actorLabel = modal.newLevel >= 40 ? "Monarch" : "Player";

  useEffect(() => {
    mountedAtRef.current = performance.now();
  }, []);

  const handleBackdropClick = () => {
    if (performance.now() - mountedAtRef.current < 350) return;
    onDismiss();
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Level Up Notification"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[82] flex items-center justify-center sys-modal-scrim p-3.5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: "spring", stiffness: 380, damping: 26 }}
        onClick={(e) => e.stopPropagation()}
        style={
          {
            "--hud-corner-color": modal.rankChanged
              ? "rgba(251, 191, 36, 0.85)"
              : "rgba(var(--sys-rgb), 0.85)",
          } as React.CSSProperties
        }
        className="w-full max-w-[368px] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl sys-panel-modal hud-corners p-5 text-center space-y-3.5"
      >
        <div
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.22em]"
          style={{
            backgroundColor: "rgba(var(--sys-rgb), 0.15)",
            borderColor: "rgba(var(--sys-rgb), 0.45)",
            color: "var(--sys-accent-text, var(--sys-accent))",
          }}
        >
          {modal.rankChanged ? (
            <Award size={13} className="text-[var(--warning)]" />
          ) : (
            <Sparkles size={13} />
          )}
          <span>{modal.rankChanged ? "[ ! RANK PROMOTION ]" : "[ ! LEVEL UP ]"}</span>
        </div>

        <div>
          <p className="font-mono num-tabular text-3xl font-bold text-[var(--text-primary)] tracking-tight">
            Lv.{modal.prevLevel}{" "}
            <span style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}>-&gt;</span>{" "}
            <span style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}>
              Lv.{modal.newLevel}
            </span>
          </p>
          <p className="font-[family-name:var(--font-rajdhani)] text-lg font-bold uppercase tracking-widest text-[var(--warning)] mt-1">
            {modal.newRank}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
          {modal.rankChanged ? (
            <p>
              {actorLabel} authority elevated from{" "}
              <span className="text-[var(--text-primary)] font-semibold">{modal.prevRank}</span> to{" "}
              <span className="text-[var(--warning)] font-semibold">{modal.newRank}</span>.
              <br />
              <span
                className="mt-1 inline-block"
                style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}
              >
                {sanitizeToAsciiSystemText(modal.benefit)}
              </span>
            </p>
          ) : (
            <p>
              {modal.newLevel >= 40
                ? `[The Monarch's authority has expanded.]`
                : `[The Player's level has increased.]`}{" "}
              {sanitizeToAsciiSystemText(modal.benefit)}.
            </p>
          )}
        </div>

        <div className="grid grid-cols-5 gap-1.5 font-mono num-tabular text-[11px]">
          {(["STR", "AGI", "VIT", "INT", "DSC"] as const).map((k) => (
            <div
              key={k}
              className="py-1.5 px-1 rounded-lg bg-[var(--surface-0)]/80 border border-[var(--border-subtle)]"
            >
              <div className="text-[9px] text-[var(--text-muted)]">{k}</div>
              <div className="font-bold text-[var(--text-primary)]">{stats[k]}</div>
            </div>
          ))}
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            haptic("tick");
            onDismiss();
          }}
          className="w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
          style={{
            background: "var(--sys-cta-bg)",
            borderColor: "rgba(var(--sys-rgb), 0.55)",
            color: "var(--sys-cta-fg)",
            boxShadow: "0 0 20px rgba(var(--sys-rgb), 0.32)",
          }}
        >
          ACCEPT
        </motion.button>
      </motion.div>
    </motion.div>
  );
}

function AriseBody({
  modal,
  queueTotal,
  onAdvance,
  onClaimAll,
}: {
  modal: ArisePayload;
  queueTotal: number;
  onAdvance: () => void;
  onClaimAll: () => void;
}) {
  const [risen, setRisen] = useState(false);
  const mountedAtRef = useRef(0);
  const grade = modal.grade ?? 1;
  const gradeLabel = GRADE_LABELS[grade] ?? "NORMAL";

  useEffect(() => {
    mountedAtRef.current = performance.now();
  }, []);

  const handleBackdropClick = () => {
    if (performance.now() - mountedAtRef.current < 350) return;
    if (risen) {
      onAdvance();
    }
  };

  const handleAriseTap = () => {
    setRisen(true);
    dispatchCue("shadow_arise", { fromAriseQueue: true });
    emitVfx({
      kind: "shadow_arise",
      tone: "violet",
      label: (modal.name ?? "SHADOW").toUpperCase(),
    });
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Shadow Extraction Arise"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[84] flex items-center justify-center sys-modal-scrim p-3.5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: "spring", stiffness: 360, damping: 26 }}
        onClick={(e) => e.stopPropagation()}
        style={
          {
            "--hud-corner-color": "var(--sys-pr-border, var(--sys-accent))",
          } as React.CSSProperties
        }
        className="w-full max-w-[368px] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl sys-panel-modal hud-corners p-5 text-center space-y-3.5"
      >
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.2em]"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.14)",
              borderColor: "rgba(var(--sys-rgb), 0.45)",
              color: "var(--sys-accent-text, var(--sys-accent))",
            }}
          >
            <Crown size={13} className="text-[var(--omad-accent,var(--purple))]" />
            <span>[ ! SHADOW EXTRACTION: ARISE ]</span>
          </div>
          {queueTotal > 1 && (
            <span className="pointer-events-none px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)]/80 font-mono num-tabular text-[10px] font-bold text-[var(--text-secondary)]">
              SHADOW 1 OF {queueTotal}
            </span>
          )}
        </div>

        <div className="space-y-1">
          <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-widest text-[var(--text-secondary)]">
            {sanitizeToAsciiSystemText(modal.title ?? "SHADOW EXTRACTION")} ·{" "}
            <span className="text-[var(--omad-accent,var(--purple))]">{gradeLabel}</span>
          </p>
          <h2
            className="font-[family-name:var(--font-rajdhani)] text-3xl font-bold uppercase tracking-[0.14em] text-[var(--text-primary)]"
            style={{ textShadow: "0 1px 10px rgba(var(--sys-rgb), 0.45)" }}
          >
            {modal.name ?? "SHADOW"}
          </h2>
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-accent)] text-xs text-[var(--text-secondary)] space-y-1.5 text-left">
          {risen ? (
            <>
              <p className="italic text-[var(--text-primary)] leading-snug">
                {modal.oathLine}
              </p>
              {modal.passiveHook && (
                <p className="text-[11px] font-mono text-[var(--sys-accent-text,var(--sys-accent))]">
                  Hook: {modal.passiveHook}
                </p>
              )}
            </>
          ) : (
            <p className="leading-snug text-center text-[var(--text-secondary)]">
              {sanitizeToAsciiSystemText(modal.reason ?? modal.subtitle ?? "Shadow extraction ready.")}
            </p>
          )}
        </div>

        {!risen ? (
          <div className={queueTotal > 1 ? "grid grid-cols-2 gap-2" : ""}>
            {queueTotal > 1 && (
              <button
                type="button"
                onClick={() => {
                  dispatchCue("system_ping");
                  onClaimAll();
                }}
                className="min-h-[44px] h-12 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] hover:border-[var(--border-accent)] font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] transition-colors"
              >
                CLAIM ALL (SKIP)
              </button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleAriseTap}
              className="w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
              style={{
                background: "var(--sys-cta-bg)",
                borderColor: "rgba(var(--sys-rgb), 0.55)",
                color: "var(--sys-cta-fg)",
                boxShadow: "0 0 22px rgba(var(--sys-rgb), 0.3)",
              }}
            >
              ARISE
            </motion.button>
          </div>
        ) : queueTotal > 1 ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                dispatchCue("system_ping");
                onClaimAll();
              }}
              className="min-h-[44px] h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] hover:border-[var(--border-accent)] font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] transition-colors"
            >
              CLAIM ALL (SKIP)
            </button>
            <button
              type="button"
              onClick={() => {
                dispatchCue("system_ping");
                onAdvance();
              }}
              className="min-h-[44px] h-11 rounded-xl border font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider transition-opacity hover:opacity-90"
              style={{
                background: "var(--sys-cta-bg)",
                borderColor: "rgba(var(--sys-rgb), 0.55)",
                color: "var(--sys-cta-fg)",
              }}
            >
              NEXT SHADOW ({queueTotal - 1})
            </button>
          </div>
        ) : (
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => {
              dispatchCue("system_ping");
              onAdvance();
            }}
            className="w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
            style={{
              background: "var(--sys-cta-bg)",
              borderColor: "rgba(var(--sys-rgb), 0.55)",
              color: "var(--sys-cta-fg)",
              boxShadow: "0 0 22px rgba(var(--sys-rgb), 0.3)",
            }}
          >
            COMMAND SHADOW
          </motion.button>
        )}
      </motion.div>
    </motion.div>
  );
}

function DailyQuestSweepBody({
  modal,
  onDismiss,
}: {
  modal: DailyQuestSweepPayload;
  onDismiss: () => void;
}) {
  const mountedAtRef = useRef(0);
  useEffect(() => {
    mountedAtRef.current = performance.now();
  }, []);
  const handleBackdrop = () => {
    if (performance.now() - mountedAtRef.current < 350) return;
    onDismiss();
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Daily Quest Sweep Complete"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={handleBackdrop}
      className="fixed inset-0 z-[82] flex items-center justify-center sys-modal-scrim p-3.5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: "spring", stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[368px] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl sys-panel-modal hud-corners p-5 text-center space-y-3.5"
      >
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--success)]/45 bg-[var(--success)]/15 text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.2em] text-[var(--success)]">
          <Check size={13} />
          <span>[ ! 5/5 DAILY SWEEP CLEARED ]</span>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          All Daily Quest conditions met, {modal.isMonarch ? "Monarch" : "Player"}. Completion bonus transferred.
        </p>
        <div className="grid grid-cols-3 gap-2 font-mono num-tabular text-xs">
          <div className="p-2 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)]">
            <div className="text-[10px] text-[var(--text-muted)]">XP</div>
            <div className="font-bold text-[var(--success)]">+{modal.xpAwarded}</div>
          </div>
          <div className="p-2 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)]">
            <div className="text-[10px] text-[var(--text-muted)]">GOLD</div>
            <div className="font-bold text-[var(--warning)]">+{modal.goldEarned} G</div>
          </div>
          <div className="p-2 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)]">
            <div className="text-[10px] text-[var(--text-muted)]">BOSS DMG</div>
            <div className="font-bold text-[var(--sys-accent-text,var(--sys-accent))]">
              {modal.bossDamageDealt.toLocaleString()}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            haptic("tick");
            onDismiss();
          }}
          className="w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest"
          style={{
            background: "var(--sys-cta-bg)",
            borderColor: "rgba(var(--sys-rgb), 0.55)",
            color: "var(--sys-cta-fg)",
          }}
        >
          CLAIM REWARDS
        </button>
      </motion.div>
    </motion.div>
  );
}

function RecoveryDebriefBody({
  modal,
  onDismiss,
}: {
  modal: RecoveryOrDebriefPayload;
  onDismiss: () => void;
}) {
  const mountedAtRef = useRef(0);
  useEffect(() => {
    mountedAtRef.current = performance.now();
  }, []);
  const handleBackdrop = () => {
    if (performance.now() - mountedAtRef.current < 350) return;
    onDismiss();
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={modal.title}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={handleBackdrop}
      className="fixed inset-0 z-[82] flex items-center justify-center sys-modal-scrim p-3.5"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ type: "spring", stiffness: 360, damping: 28 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[368px] max-h-[88vh] overflow-y-auto overflow-x-hidden rounded-2xl sys-panel-modal hud-corners p-5 text-center space-y-3.5"
      >
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--warning)]/45 bg-[var(--warning)]/14 text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.18em] text-[var(--warning)]">
          <Sparkles size={13} />
          <span>{sanitizeToAsciiSystemText(modal.title)}</span>
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          {sanitizeToAsciiSystemText(modal.message)}
        </p>
        <button
          type="button"
          onClick={() => {
            haptic("tick");
            modal.onAction?.();
            onDismiss();
          }}
          className="w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest"
          style={{
            background: "var(--sys-cta-bg)",
            borderColor: "rgba(var(--sys-rgb), 0.55)",
            color: "var(--sys-cta-fg)",
          }}
        >
          {modal.actionLabel ?? "ACKNOWLEDGE"}
        </button>
      </motion.div>
    </motion.div>
  );
}

export function SystemFxOverlay() {
  const floats = useSystemFxStore((s) => s.floats);
  const levelUpModal = useSystemFxStore((s) => s.levelUpModal);
  const dismissLevelUp = useSystemFxStore((s) => s.dismissLevelUp);
  const gateClearedModal = useSystemFxStore((s) => s.gateClearedModal);
  const setGateClearedEffort = useSystemFxStore((s) => s.setGateClearedEffort);
  const dismissGateCleared = useSystemFxStore((s) => s.dismissGateCleared);
  const ariseQueue = useSystemFxStore((s) => s.ariseQueue);
  const dismissArise = useSystemFxStore((s) => s.dismissArise);
  const claimAllArise = useSystemFxStore((s) => s.claimAllArise);
  const dailyQuestSweepModal = useSystemFxStore((s) => s.dailyQuestSweepModal);
  const dismissDailyQuestSweep = useSystemFxStore((s) => s.dismissDailyQuestSweep);
  const recoveryDebriefModal = useSystemFxStore((s) => s.recoveryDebriefModal);
  const dismissRecoveryDebrief = useSystemFxStore((s) => s.dismissRecoveryDebrief);
  const breathGapping = useSystemFxStore((s) => s.breathGapping);

  const totalXp = useMonarchStore((s) => s.legacyXp + s.earnedXp);
  const lvl = levelFromMonarchXp(totalXp);
  const auraRgb = rankAuraRgb(lvl.rank.title);

  const initializedRef = useRef(false);
  const syncingShadowsRef = useRef(false);
  const prevLevelRef = useRef<number | null>(null);
  const prevRankRef = useRef<string | null>(null);
  const lastCueKeyRef = useRef<string>("");
  const prevFxDepsRef = useRef<{
    totalXp: number;
    legacyWorkouts: number;
    days: ReturnType<typeof useMonarchStore.getState>["days"];
    weightEma: number;
    lateNightsSaved: number;
    benchBest: ReturnType<typeof useMonarchStore.getState>["benchBest"];
    exerciseLogs: ReturnType<typeof useMonarchStore.getState>["exerciseLogs"];
    extractedShadowIds: ReturnType<typeof useMonarchStore.getState>["extractedShadowIds"];
    slainBossIds: ReturnType<typeof useMonarchStore.getState>["slainBossIds"];
    ariseQueue: ReturnType<typeof useMonarchStore.getState>["ariseQueue"];
  } | null>(null);

  useEffect(() => {
    const syncShadowExtractions = (state: ReturnType<typeof useMonarchStore.getState>) => {
      if (syncingShadowsRef.current) return;
      syncingShadowsRef.current = true;
      try {
        const fx = useSystemFxStore.getState();
        const persistedQueue = state.ariseQueue ?? [];
        if (persistedQueue.length > 0) {
          fx.enqueueAriseBatch(
            persistedQueue.map((item) => ({
              id: item.id,
              name: item.name,
              title: item.title,
              subtitle: item.subtitle,
              reason: item.subtitle,
            }))
          );
        }

        const extraction = evaluateShadowExtractions(state);
        if (extraction.newlyUnlocked.length > 0) {
          const claimed = useMonarchStore.getState().claimShadowExtractions();
          const batch = claimed.length > 0 ? claimed : extraction.newlyUnlocked;
          fx.enqueueAriseBatch(
            batch.map((item) => ({
              id: item.id,
              name: item.name,
              title: item.title,
              reason: item.reason,
            }))
          );
        }
      } finally {
        syncingShadowsRef.current = false;
      }
    };

    const syncBaseline = (state: ReturnType<typeof useMonarchStore.getState>) => {
      if (!state.hasHydrated) return;
      const curTotalXp = state.legacyXp + state.earnedXp;
      const prevDeps = prevFxDepsRef.current;
      if (
        prevDeps &&
        prevDeps.totalXp === curTotalXp &&
        prevDeps.legacyWorkouts === state.legacyWorkouts &&
        prevDeps.days === state.days &&
        prevDeps.weightEma === state.weightEma &&
        prevDeps.lateNightsSaved === state.lateNightsSaved &&
        prevDeps.benchBest === state.benchBest &&
        prevDeps.exerciseLogs === state.exerciseLogs &&
        prevDeps.extractedShadowIds === state.extractedShadowIds &&
        prevDeps.slainBossIds === state.slainBossIds &&
        prevDeps.ariseQueue === state.ariseQueue
      ) {
        return;
      }
      prevFxDepsRef.current = {
        totalXp: curTotalXp,
        legacyWorkouts: state.legacyWorkouts,
        days: state.days,
        weightEma: state.weightEma,
        lateNightsSaved: state.lateNightsSaved,
        benchBest: state.benchBest,
        exerciseLogs: state.exerciseLogs,
        extractedShadowIds: state.extractedShadowIds,
        slainBossIds: state.slainBossIds,
        ariseQueue: state.ariseQueue,
      };
      const curLvl = levelFromMonarchXp(curTotalXp);
      if (!initializedRef.current) {
        initializedRef.current = true;
        prevLevelRef.current = curLvl.level;
        prevRankRef.current = curLvl.rank.title;
        syncShadowExtractions(state);
        return;
      }
      const prevLevel = prevLevelRef.current ?? curLvl.level;
      const prevRank = prevRankRef.current ?? curLvl.rank.title;
      if (curLvl.level > prevLevel) {
        const rankChanged = curLvl.rank.title !== prevRank;
        useSystemFxStore.getState().showLevelUp({
          prevLevel,
          newLevel: curLvl.level,
          prevRank,
          newRank: curLvl.rank.title,
          rankChanged,
          benefit: curLvl.rank.benefit,
        });
      }
      prevLevelRef.current = curLvl.level;
      prevRankRef.current = curLvl.rank.title;
      syncShadowExtractions(state);
    };

    const unsub = useMonarchStore.subscribe(syncBaseline);
    const bootTimer = window.setTimeout(() => {
      syncBaseline(useMonarchStore.getState());
    }, 0);

    return () => {
      window.clearTimeout(bootTimer);
      unsub();
    };
  }, []);

  // Unified P1..P5 Priority Arbitration with 160ms Breath Gap
  const activeKind: ActiveModalKind = breathGapping
    ? null
    : gateClearedModal
      ? "gate_cleared"
      : levelUpModal
        ? "level_up"
        : ariseQueue.length > 0
          ? "arise"
          : dailyQuestSweepModal
            ? "daily_quest_sweep"
            : recoveryDebriefModal
              ? "recovery_debrief"
              : null;

  const currentArise = ariseQueue[0] ?? null;

  // Fire single winning audio cue + VFX when a queued modal promotes
  useEffect(() => {
    if (!activeKind) {
      lastCueKeyRef.current = "";
      return;
    }
    const cueKey =
      activeKind === "gate_cleared"
        ? `gate_${gateClearedModal?.workoutId ?? gateClearedModal?.splitTitle ?? ""}`
        : activeKind === "level_up"
          ? `lvl_${levelUpModal?.newLevel ?? 0}`
          : activeKind === "arise"
            ? `arise_${currentArise?.id ?? ""}`
            : activeKind === "daily_quest_sweep"
              ? "sweep"
              : "rec";

    if (lastCueKeyRef.current === cueKey) return;
    lastCueKeyRef.current = cueKey;

    if (activeKind === "level_up" && levelUpModal) {
      dispatchCue(levelUpModal.rankChanged ? "rank_up" : "level_up");
      emitVfx({
        kind: "set_lock_spark",
        tone: levelUpModal.rankChanged ? "gold" : "cyan",
      });
    } else if (activeKind === "gate_cleared" && gateClearedModal?.armorBreakTier === "SHATTERED") {
      emitVfx({ kind: "armor_break", tone: "emerald" });
    } else if (activeKind === "daily_quest_sweep") {
      dispatchCue("quest_complete");
    }
  }, [activeKind, gateClearedModal, levelUpModal, currentArise]);

  useModalBackDismiss(activeKind === "gate_cleared", dismissGateCleared);
  useModalBackDismiss(activeKind === "level_up", dismissLevelUp);
  useModalBackDismiss(activeKind === "arise", dismissArise);
  useModalBackDismiss(activeKind === "daily_quest_sweep", dismissDailyQuestSweep);
  useModalBackDismiss(activeKind === "recovery_debrief", dismissRecoveryDebrief);

  return (
    <>
      {/* Rank-Reactive Top Ambient Mana Aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-72 -z-10 rank-aura-bg transition-colors duration-700"
        style={{ "--rank-aura-rgb": auraRgb } as React.CSSProperties}
      />

      {/* Demand-Driven 64-Slot SoA Canvas VFX Layer */}
      <MonarchVfxCanvas />

      {/* Lightweight Floating +XP / CRIT Particles (No drop-shadow filter) */}
      <div className="pointer-events-none fixed inset-0 z-[85] overflow-hidden">
        <AnimatePresence>
          {floats.map((f) => (
            <motion.div
              key={f.id}
              initial={{ opacity: 0, y: 6, scale: 0.82 }}
              animate={{ opacity: [0, 1, 1, 0], y: -44, scale: [0.88, 1.06, 1] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
              style={{
                left: `${f.xPct}%`,
                top: `${f.yPx}px`,
                textShadow: "0 1px 6px rgba(var(--sys-rgb), 0.55)",
              }}
              className={`absolute -translate-x-1/2 font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-wider whitespace-nowrap ${FLOAT_TONE_CLASS[f.tone]}`}
            >
              {f.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Unified Priority Modal Queue (P1 -> P5) */}
      <AnimatePresence mode="wait">
        {activeKind === "gate_cleared" && gateClearedModal && (
          <GateClearedBody
            key={`gate_${gateClearedModal.workoutId ?? gateClearedModal.splitTitle}`}
            modal={gateClearedModal}
            onSetEffort={setGateClearedEffort}
            onDismiss={dismissGateCleared}
          />
        )}
        {activeKind === "level_up" && levelUpModal && (
          <LevelUpBody
            key={`lvl_${levelUpModal.newLevel}`}
            modal={levelUpModal}
            onDismiss={dismissLevelUp}
          />
        )}
        {activeKind === "arise" && currentArise && (
          <AriseBody
            key={`arise_${currentArise.id}`}
            modal={currentArise}
            queueTotal={ariseQueue.length}
            onAdvance={dismissArise}
            onClaimAll={claimAllArise}
          />
        )}
        {activeKind === "daily_quest_sweep" && dailyQuestSweepModal && (
          <DailyQuestSweepBody
            key="daily_quest_sweep"
            modal={dailyQuestSweepModal}
            onDismiss={dismissDailyQuestSweep}
          />
        )}
        {activeKind === "recovery_debrief" && recoveryDebriefModal && (
          <RecoveryDebriefBody
            key={`rec_${recoveryDebriefModal.kind}`}
            modal={recoveryDebriefModal}
            onDismiss={dismissRecoveryDebrief}
          />
        )}
      </AnimatePresence>
    </>
  );
}
