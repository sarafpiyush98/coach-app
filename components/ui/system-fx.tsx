"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import { AnimatePresence, motion } from "framer-motion";
import { Award, Check, Crown, Flame, Sparkles, Swords, Trophy } from "lucide-react";
import {
  evaluateShadowExtractions,
  levelFromMonarchXp,
  useMonarchStore,
  type SessionEffort,
} from "@/lib/monarch-store";
import { rankAuraRgb } from "@/lib/ranks";
import { haptic, playLevelUp, playRankUp, playShadowArise } from "@/lib/sounds";
import { useModalBackDismiss } from "@/lib/use-modal-back";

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
  reason: string;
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
}

interface SystemFxState {
  floats: FloatingPop[];
  levelUpModal: LevelUpPayload | null;
  gateClearedModal: GateClearedPayload | null;
  ariseModal: ArisePayload | null;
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
  dismissArise: () => void;
}

function makeFxId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const useSystemFxStore = create<SystemFxState>((set) => ({
  floats: [],
  levelUpModal: null,
  gateClearedModal: null,
  ariseModal: null,
  spawnFloat: ({ text, tone = "blue", x, y }) => {
    const vw = typeof window !== "undefined" ? Math.max(window.innerWidth, 320) : 390;
    const vh = typeof window !== "undefined" ? Math.max(window.innerHeight, 540) : 844;
    const rawXPct = typeof x === "number" && x > 0 ? (x / vw) * 100 : 50;
    const xPct = Math.max(16, Math.min(84, rawXPct));
    const rawYPx = typeof y === "number" && y > 0 ? y - 14 : vh * 0.34;
    const yPx = Math.max(76, Math.min(vh - 120, rawYPx));

    const id = makeFxId();
    set((s) => ({
      floats: [...s.floats.slice(-7), { id, text, tone, xPct, yPx }],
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
  dismissLevelUp: () => set({ levelUpModal: null }),
  showGateCleared: (payload) => set({ gateClearedModal: payload }),
  setGateClearedEffort: (effort) =>
    set((s) =>
      s.gateClearedModal
        ? { gateClearedModal: { ...s.gateClearedModal, selectedEffort: effort } }
        : s
    ),
  dismissGateCleared: () => set({ gateClearedModal: null }),
  showArise: (payload) => set({ ariseModal: payload }),
  dismissArise: () => set({ ariseModal: null }),
}));

const FLOAT_TONE_CLASS: Record<FloatTone, string> = {
  blue: "text-[var(--sys-accent)] drop-shadow-[0_0_10px_rgba(var(--sys-rgb),0.75)]",
  violet: "text-[#c4b5fd] drop-shadow-[0_0_10px_rgba(139,92,246,0.75)]",
  gold: "text-[#fcd34d] drop-shadow-[0_0_12px_rgba(245,158,11,0.85)]",
  green: "text-[#4ade80] drop-shadow-[0_0_10px_rgba(34,197,94,0.75)]",
};

function formatMinsSecs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function SystemFxOverlay() {
  const floats = useSystemFxStore((s) => s.floats);
  const levelUpModal = useSystemFxStore((s) => s.levelUpModal);
  const dismissLevelUp = useSystemFxStore((s) => s.dismissLevelUp);
  const gateClearedModal = useSystemFxStore((s) => s.gateClearedModal);
  const setGateClearedEffort = useSystemFxStore((s) => s.setGateClearedEffort);
  const dismissGateCleared = useSystemFxStore((s) => s.dismissGateCleared);
  const ariseModal = useSystemFxStore((s) => s.ariseModal);
  const dismissArise = useSystemFxStore((s) => s.dismissArise);

  const totalXp = useMonarchStore((s) => s.legacyXp + s.earnedXp);
  const lvl = levelFromMonarchXp(totalXp);
  const auraRgb = rankAuraRgb(lvl.rank.title);

  const initializedRef = useRef(false);
  const prevLevelRef = useRef<number | null>(null);
  const prevRankRef = useRef<string | null>(null);
  const pendingLevelUpRef = useRef<LevelUpPayload | null>(null);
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
  } | null>(null);

  useEffect(() => {
    const checkShadowExtraction = (state: ReturnType<typeof useMonarchStore.getState>) => {
      const fx = useSystemFxStore.getState();
      if (fx.ariseModal || fx.levelUpModal || fx.gateClearedModal) return;
      const extraction = evaluateShadowExtractions(state);
      if (extraction.newlyUnlocked.length > 0) {
        const claimed = useMonarchStore.getState().claimShadowExtractions();
        const first = claimed[0] ?? extraction.newlyUnlocked[0];
        if (first) {
          playShadowArise();
          useSystemFxStore.getState().showArise(first);
        }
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
        prevDeps.slainBossIds === state.slainBossIds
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
      };
      const curLvl = levelFromMonarchXp(curTotalXp);
      if (!initializedRef.current) {
        initializedRef.current = true;
        prevLevelRef.current = curLvl.level;
        prevRankRef.current = curLvl.rank.title;
        checkShadowExtraction(state);
        return;
      }
      const prevLevel = prevLevelRef.current ?? curLvl.level;
      const prevRank = prevRankRef.current ?? curLvl.rank.title;
      if (curLvl.level > prevLevel) {
        const existingPending = pendingLevelUpRef.current;
        const effectivePrevLevel = existingPending ? existingPending.prevLevel : prevLevel;
        const effectivePrevRank = existingPending ? existingPending.prevRank : prevRank;
        const rankChanged = curLvl.rank.title !== effectivePrevRank;
        const payload: LevelUpPayload = {
          prevLevel: effectivePrevLevel,
          newLevel: curLvl.level,
          prevRank: effectivePrevRank,
          newRank: curLvl.rank.title,
          rankChanged,
          benefit: curLvl.rank.benefit,
        };
        if (useSystemFxStore.getState().gateClearedModal) {
          pendingLevelUpRef.current = payload;
        } else {
          if (rankChanged) {
            playRankUp();
          } else {
            playLevelUp();
          }
          useSystemFxStore.getState().showLevelUp(payload);
        }
      }
      prevLevelRef.current = curLvl.level;
      prevRankRef.current = curLvl.rank.title;
      checkShadowExtraction(state);
    };

    syncBaseline(useMonarchStore.getState());
    return useMonarchStore.subscribe(syncBaseline);
  }, []);

  useEffect(() => {
    if (!gateClearedModal && pendingLevelUpRef.current) {
      const pending = pendingLevelUpRef.current;
      pendingLevelUpRef.current = null;
      if (pending.rankChanged) {
        playRankUp();
      } else {
        playLevelUp();
      }
      useSystemFxStore.getState().showLevelUp(pending);
      return;
    }
    if (ariseModal || levelUpModal || gateClearedModal) return;
    const state = useMonarchStore.getState();
    if (!state.hasHydrated) return;
    const extraction = evaluateShadowExtractions(state);
    if (extraction.newlyUnlocked.length > 0) {
      const claimed = useMonarchStore.getState().claimShadowExtractions();
      const first = claimed[0] ?? extraction.newlyUnlocked[0];
      if (first) {
        playShadowArise();
        useSystemFxStore.getState().showArise(first);
      }
    }
  }, [ariseModal, levelUpModal, gateClearedModal]);

  useModalBackDismiss(Boolean(gateClearedModal), dismissGateCleared);
  useModalBackDismiss(Boolean(levelUpModal), dismissLevelUp);
  useModalBackDismiss(Boolean(ariseModal), dismissArise);

  const gateAfterLvl = gateClearedModal
    ? levelFromMonarchXp(gateClearedModal.afterXp)
    : null;
  const gateBeforeLvl = gateClearedModal
    ? levelFromMonarchXp(gateClearedModal.beforeXp)
    : null;
  const gateBeforePct =
    gateBeforeLvl && gateAfterLvl && gateBeforeLvl.level === gateAfterLvl.level
      ? gateBeforeLvl.progress
      : 0;

  return (
    <>
      {/* Rank-Reactive Top Ambient Mana Aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-72 -z-10 rank-aura-bg transition-colors duration-700"
        style={{ "--rank-aura-rgb": auraRgb } as React.CSSProperties}
      />

      {/* Floating +XP / CRIT / +m Particles */}
      <div className="pointer-events-none fixed inset-0 z-[85] overflow-hidden">
        <AnimatePresence>
          {floats.map((f) => (
            <motion.div
              key={f.id}
              initial={{ opacity: 0, y: 6, scale: 0.78 }}
              animate={{ opacity: [0, 1, 1, 0], y: -50, scale: [0.85, 1.08, 1] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
              style={{ left: `${f.xPct}%`, top: `${f.yPx}px` }}
              className={`absolute -translate-x-1/2 font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-wider whitespace-nowrap ${FLOAT_TONE_CLASS[f.tone]}`}
            >
              {f.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* [ ! GATE CLEARED ] Post-Workout System Modal */}
      <AnimatePresence>
        {gateClearedModal && gateAfterLvl && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Gate Cleared Summary"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ type: "spring", stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl system-window hud-corners p-5 space-y-4"
            >
              <div className="text-center space-y-1">
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.2em]"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.15)",
                    borderColor: "rgba(var(--sys-rgb), 0.45)",
                    color: "var(--sys-accent)",
                  }}
                >
                  <Swords size={12} />
                  <span>[ ! GATE CLEARED ]</span>
                </div>
                <h2 className="font-[family-name:var(--font-rajdhani)] text-2xl font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  {gateClearedModal.splitTitle}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {gateClearedModal.rankTag} · {gateClearedModal.comboMultiplier}x Combo Active
                </p>
              </div>

              {(gateClearedModal.isBenchPr || gateClearedModal.prsHit > 0) && (
                <div className="p-3 rounded-xl bg-[#f59e0b]/12 border border-[#f59e0b]/45 flex items-center gap-2.5">
                  <Trophy size={16} className="text-[#fbbf24] shrink-0" />
                  <div className="min-w-0">
                    <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[#fcd34d]">
                      {gateClearedModal.isBenchPr && gateClearedModal.newBenchE1rm
                        ? `VULCAN'S ANVIL STRUCK · ${gateClearedModal.newBenchE1rm} KG BENCH e1RM`
                        : `${gateClearedModal.prsHit} PERSONAL RECORD${gateClearedModal.prsHit > 1 ? "S" : ""} BROKEN`}
                    </p>
                    <p className="text-[11px] text-[#fde68a]/85">
                      New strength ceiling etched into Monarch Ledger.
                    </p>
                  </div>
                </div>
              )}

              {/* Boss HP Drain Bar */}
              {gateClearedModal.bossName &&
                typeof gateClearedModal.bossMaxHp === "number" &&
                gateClearedModal.bossMaxHp > 0 && (() => {
                  const maxHp = gateClearedModal.bossMaxHp;
                  const hpBefore = Math.max(0, Math.min(maxHp, gateClearedModal.bossHpBefore ?? maxHp));
                  const hpAfter = Math.max(0, Math.min(maxHp, gateClearedModal.bossHpAfter ?? hpBefore));
                  const pctBefore = Math.round((hpBefore / maxHp) * 1000) / 10;
                  const pctAfter = Math.round((hpAfter / maxHp) * 1000) / 10;
                  return (
                    <div className="p-3 rounded-xl bg-[var(--surface-0)]/90 border border-[#ef4444]/35 space-y-2">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-white truncate min-w-0">
                          {gateClearedModal.bossName}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                          {gateClearedModal.isCrit && (
                            <span className="px-1.5 py-0.5 rounded bg-[#f59e0b]/20 border border-[#f59e0b]/55 font-bold text-[#fcd34d]">
                              CRIT 1.5x!
                            </span>
                          )}
                          <span className="font-bold text-[#fca5a5]">
                            -{gateClearedModal.bossDamageDealt.toLocaleString()} DMG
                          </span>
                          {typeof gateClearedModal.goldEarned === "number" &&
                            gateClearedModal.goldEarned > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-[#f59e0b]/15 border border-[#f59e0b]/40 font-bold text-[#fbbf24]">
                                +{gateClearedModal.goldEarned.toLocaleString()} G
                              </span>
                            )}
                        </div>
                      </div>
                      <div className="relative h-2.5 rounded-full bg-[var(--surface-2)] overflow-hidden border border-[#ef4444]/30">
                        <motion.div
                          initial={{ width: `${pctBefore}%` }}
                          animate={{ width: `${pctAfter}%` }}
                          transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
                          className="h-full boss-hp-fill"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 boss-hp-segments pointer-events-none"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
                        <span>
                          {hpAfter.toLocaleString()} / {maxHp.toLocaleString()} HP
                        </span>
                        <span>{Math.round(pctAfter)}% LEFT</span>
                      </div>
                      {gateClearedModal.bossSlain && (
                        <div className="px-2.5 py-1.5 rounded-lg bg-[#f59e0b]/18 border border-[#f59e0b]/60 text-center font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.16em] text-[#fcd34d] shadow-[0_0_18px_rgba(245,158,11,0.28)]">
                          [ ! BOSS SLAIN · NEXT GATE OPEN ]
                        </div>
                      )}
                    </div>
                  );
                })()}

              {/* XP Bar Fill */}
              <div className="p-3 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-accent)] space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold" style={{ color: "var(--sys-accent)" }}>
                    Lv.{gateAfterLvl.level} · {gateAfterLvl.rank.title}
                  </span>
                  <span className="text-[#4ade80] font-bold">
                    +{gateClearedModal.xpAwarded} XP
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <motion.div
                    initial={{ width: `${gateBeforePct}%` }}
                    animate={{ width: `${gateAfterLvl.progress}%` }}
                    transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
                    className="h-full progress-blue mana-bar-fill"
                  />
                </div>
                <p className="text-[10px] font-mono text-[var(--text-muted)] text-right">
                  {gateAfterLvl.xpIntoLevel} / {gateAfterLvl.currentLevelXp} XP
                </p>
              </div>

              {/* 4-Tile Combat Stats */}
              <div className="grid grid-cols-2 gap-2 font-mono">
                <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                    <Flame size={11} className="text-[#f59e0b]" /> TONNAGE
                  </div>
                  <div className="text-sm font-bold text-white mt-0.5">
                    {gateClearedModal.tonnageKg > 0
                      ? `${gateClearedModal.tonnageKg.toLocaleString()} kg`
                      : `${gateClearedModal.setsCompleted} sets`}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                    <Check size={11} className="text-[#4ade80]" /> SETS CLEARED
                  </div>
                  <div className="text-sm font-bold text-white mt-0.5">
                    {gateClearedModal.setsCompleted} / {gateClearedModal.totalSets}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)]">TIME / AVG REST</div>
                  <div className="text-sm font-bold text-white mt-0.5">
                    {gateClearedModal.durationMin > 0 ? `${gateClearedModal.durationMin}m` : "Done"}
                    {gateClearedModal.avgRestSec !== null
                      ? ` · ${formatMinsSecs(gateClearedModal.avgRestSec)}`
                      : ""}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/80 border border-[var(--border-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                    <Swords size={11} className="text-[#22c55e]" /> BOSS DAMAGE
                  </div>
                  <div className="text-sm font-bold text-[#4ade80] mt-0.5">
                    {gateClearedModal.bossDamageDealt.toLocaleString()} DMG
                  </div>
                </div>
              </div>

              {gateClearedModal.nextSplitLabel && (
                <div
                  className="px-3 py-2 rounded-xl border text-center font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.1)",
                    borderColor: "rgba(var(--sys-rgb), 0.3)",
                    color: "var(--sys-accent)",
                  }}
                >
                  NEXT GATE UNLOCKED -&gt; {gateClearedModal.nextSplitLabel}
                </div>
              )}

              {/* 1-Tap Session Effort Tag (feeds AI layer + auto-progression) */}
              {gateClearedModal.workoutId && gateClearedModal.dateKey && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                    <span>HOW DID THAT FEEL?</span>
                    {gateClearedModal.selectedEffort && (
                      <span style={{ color: "var(--sys-accent)" }}>
                        {gateClearedModal.selectedEffort === "easy"
                          ? "Ready to auto-bump"
                          : gateClearedModal.selectedEffort === "solid"
                            ? "On-track progression"
                            : gateClearedModal.selectedEffort === "grinder"
                              ? "Hard push logged"
                              : "Holds next load + Low Mana cue"}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: "easy", label: "Easy", tone: "border-[#22c55e]/55 bg-[#22c55e]/15 text-[#4ade80]" },
                        { id: "solid", label: "Solid", tone: "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--sys-accent)]" },
                        { id: "grinder", label: "Grinder", tone: "border-[#f59e0b]/55 bg-[#f59e0b]/15 text-[#fbbf24]" },
                        { id: "fatigued", label: "Fatigued", tone: "border-[#8b5cf6]/55 bg-[#8b5cf6]/18 text-[#c4b5fd]" },
                      ] as const
                    ).map((opt) => {
                      const active = gateClearedModal.selectedEffort === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            haptic("tick");
                            setGateClearedEffort(opt.id);
                            useMonarchStore
                              .getState()
                              .setWorkoutEffort(
                                gateClearedModal.dateKey!,
                                gateClearedModal.workoutId!,
                                opt.id
                              );
                          }}
                          className={`h-8 rounded-lg border text-[11px] font-medium transition-colors ${
                            active
                              ? opt.tone
                              : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white"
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
                  dismissGateCleared();
                }}
                className="w-full h-11 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--sys-accent-2)",
                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                  color: "var(--sys-cta-fg, #ffffff)",
                  boxShadow: "0 0 20px rgba(var(--sys-rgb), 0.3)",
                }}
              >
                CLAIM &amp; CONTINUE
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* [ ! LEVEL UP ] / [ ! RANK PROMOTION ] Overlay */}
      <AnimatePresence>
        {levelUpModal && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Level Up Notification"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismissLevelUp}
            className="fixed inset-0 z-[82] flex items-center justify-center bg-black/75 p-5 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.88, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={{ type: "spring", stiffness: 380, damping: 26 }}
              onClick={(e) => e.stopPropagation()}
              style={
                {
                  "--hud-corner-color": levelUpModal.rankChanged
                    ? "rgba(245, 158, 11, 0.85)"
                    : "rgba(var(--sys-rgb), 0.85)",
                } as React.CSSProperties
              }
              className="w-full max-w-sm rounded-2xl system-window hud-corners p-6 text-center space-y-4"
            >
              <div
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.22em]"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.15)",
                  borderColor: "rgba(var(--sys-rgb), 0.45)",
                  color: "var(--sys-accent)",
                }}
              >
                {levelUpModal.rankChanged ? <Award size={13} className="text-[#fbbf24]" /> : <Sparkles size={13} />}
                <span>{levelUpModal.rankChanged ? "[ ! RANK PROMOTION ]" : "[ ! LEVEL UP ]"}</span>
              </div>

              <div>
                <p className="font-mono text-3xl font-bold text-[var(--text-primary)] tracking-tight">
                  Lv.{levelUpModal.prevLevel}{" "}
                  <span style={{ color: "var(--sys-accent)" }}>-&gt;</span>{" "}
                  <span style={{ color: "var(--sys-accent)" }}>Lv.{levelUpModal.newLevel}</span>
                </p>
                <p className="font-[family-name:var(--font-rajdhani)] text-lg font-bold uppercase tracking-widest text-[#fcd34d] mt-1">
                  {levelUpModal.newRank}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                {levelUpModal.rankChanged ? (
                  <p>
                    Hunter Authority elevated from{" "}
                    <span className="text-[var(--text-primary)] font-semibold">{levelUpModal.prevRank}</span> to{" "}
                    <span className="text-[#fcd34d] font-semibold">{levelUpModal.newRank}</span>.
                    <br />
                    <span className="mt-1 inline-block" style={{ color: "var(--sys-accent)" }}>
                      {levelUpModal.benefit}
                    </span>
                  </p>
                ) : (
                  <p>
                    Player capacity expanded. {levelUpModal.benefit}.
                  </p>
                )}
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  haptic("tick");
                  dismissLevelUp();
                }}
                className="w-full h-11 rounded-xl border font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--sys-accent-2)",
                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                  color: "var(--sys-cta-fg, #ffffff)",
                  boxShadow: "0 0 20px rgba(var(--sys-rgb), 0.35)",
                }}
              >
                ACCEPT
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* [ ! SHADOW EXTRACTION: ARISE ] Overlay */}
      <AnimatePresence>
        {ariseModal && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Shadow Extraction Arise"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismissArise}
            className="fixed inset-0 z-[84] flex items-center justify-center bg-black/80 p-5 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.88, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={{ type: "spring", stiffness: 360, damping: 26 }}
              onClick={(e) => e.stopPropagation()}
              style={
                {
                  "--hud-corner-color": "rgba(139, 92, 246, 0.9)",
                } as React.CSSProperties
              }
              className="w-full max-w-sm rounded-2xl system-window hud-corners border-[#8b5cf6]/60 bg-[#0d0a1a]/95 p-6 text-center space-y-4 shadow-[0_0_48px_rgba(139,92,246,0.3)]"
            >
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#8b5cf6]/20 border border-[#8b5cf6]/55 text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.22em] text-[#ddd6fe]">
                <Crown size={13} className="text-[#c4b5fd]" />
                <span>[ ! SHADOW EXTRACTION: ARISE ]</span>
              </div>

              <div className="space-y-1">
                <h2 className="font-[family-name:var(--font-rajdhani)] text-3xl font-bold uppercase tracking-[0.14em] text-white drop-shadow-[0_0_14px_rgba(139,92,246,0.65)]">
                  {ariseModal.name}
                </h2>
                <p className="font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest text-[#c4b5fd]">
                  {ariseModal.title}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-[#8b5cf6]/10 border border-[#8b5cf6]/35 text-xs text-[#e9d5ff] leading-snug">
                {ariseModal.reason}
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  haptic("tick");
                  dismissArise();
                }}
                className="w-full h-11 rounded-xl bg-[#8b5cf6] hover:bg-[#7c3aed] font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-widest text-white shadow-[0_0_24px_rgba(139,92,246,0.45)] transition-colors"
              >
                COMMAND SHADOW
              </motion.button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
