"use client";

import { useMemo } from "react";
import { ShieldCheck, Sparkles, Lock, Dumbbell, Compass } from "lucide-react";
import {
  ARENAS,
  CONTEXT_LIST,
  CORE_SPLIT_ORDER,
  GATE_RANKS,
  MESOCYCLE_BLOCKS,
  SPLITS,
  getPrescribedWorkout,
  type ArenaId,
  type ContextId,
  type GateRankId,
  type MesocycleBlockId,
  type SplitId,
} from "@/lib/catalog/workouts";
import { SHADOW_PASSIVES } from "@/lib/catalog/lore";
import { SYSTEM_TITLES } from "@/lib/boss-engine";
import { formatArenaTitle, formatSplitTitle } from "@/lib/monarch-catalog";
import type { ShadowId } from "@/lib/store/types";
import { useMonarchStore } from "@/lib/monarch-store";
import { emitVfx } from "@/lib/vfx-bus";
import { haptic, playSystemPing } from "@/lib/sounds";

export { formatArenaTitle, formatSplitTitle };

export interface BossLoadoutDrawerProps {
  vanguardGuardArmed?: boolean;
  fatigueBand?: string;
  onClose?: () => void;
}

const EFFORT_MODES: Array<{
  id: GateRankId;
  shortLabel: string;
  subLabel: string;
}> = [
  { id: "regular", shortLabel: "Normal (RIR 1-2)", subLabel: "3 sets full load" },
  { id: "express_2x", shortLabel: "2x Express", subLabel: "2 hard sets" },
  { id: "low_mana_rir2", shortLabel: "Low Mana RIR 2", subLabel: "100% effort weight" },
];

export function BossLoadoutDrawer({
  vanguardGuardArmed = true,
  fatigueBand = "STEADY",
  onClose,
}: BossLoadoutDrawerProps) {
  const context = useMonarchStore((s) => s.context);
  const split = useMonarchStore((s) => s.split);
  const arena = useMonarchStore((s) => s.arena);
  const gateRank = useMonarchStore((s) => s.gateRank);
  const lowMana = useMonarchStore((s) => s.lowMana);
  const mesocycleBlock = useMonarchStore((s) => s.mesocycleBlock ?? "block_1");
  const lastAutoContextDate = useMonarchStore((s) => s.lastAutoContextDate);
  const equippedTitleId = useMonarchStore((s) => s.equippedTitleId);
  const extractedShadowIds = useMonarchStore((s) => s.extractedShadowIds ?? []);
  const shadowGrades = useMonarchStore((s) => s.shadowGrades ?? {});

  const setContext = useMonarchStore((s) => s.setContext);
  const setSplit = useMonarchStore((s) => s.setSplit);
  const setArena = useMonarchStore((s) => s.setArena);
  const setGateRank = useMonarchStore((s) => s.setGateRank);
  const setMesocycleBlock = useMonarchStore((s) => s.setMesocycleBlock);
  const toggleLowMana = useMonarchStore((s) => s.toggleLowMana);

  const activeEffortId: GateRankId = lowMana
    ? "low_mana_rir2"
    : gateRank === "low_mana_rir2"
      ? "low_mana_rir2"
      : gateRank;

  const activeSplitSpec = useMemo(
    () => SPLITS.find((s) => s.id === split) ?? SPLITS[0],
    [split]
  );

  const activeContextSpec = useMemo(
    () => CONTEXT_LIST.find((c) => c.id === context) ?? CONTEXT_LIST[0],
    [context]
  );

  const prescribedExercises = useMemo(
    () =>
      getPrescribedWorkout(
        arena as ArenaId,
        split as SplitId,
        activeEffortId,
        mesocycleBlock as MesocycleBlockId
      ),
    [arena, split, activeEffortId, mesocycleBlock]
  );

  const coreSplits = useMemo(
    () =>
      CORE_SPLIT_ORDER.map((id) => SPLITS.find((s) => s.id === id)).filter(
        (s): s is (typeof SPLITS)[number] => Boolean(s)
      ),
    []
  );

  const comboAndBonusSplits = useMemo(
    () => SPLITS.filter((s) => s.tier === "combo" || s.tier === "bonus"),
    []
  );

  const equippedTitle = useMemo(
    () =>
      SYSTEM_TITLES.find((t) => t.id === equippedTitleId) ?? SYSTEM_TITLES[0],
    [equippedTitleId]
  );

  const unlockedShadows = useMemo(
    () =>
      SHADOW_PASSIVES.filter((sh) => extractedShadowIds.includes(sh.id)),
    [extractedShadowIds]
  );

  const handleEffortSelect = (targetMode: GateRankId) => {
    haptic("tap");
    playSystemPing();
    setGateRank(targetMode);
    const shouldBeLowMana = targetMode === "low_mana_rir2";
    if (lowMana !== shouldBeLowMana) {
      toggleLowMana();
    }
    emitVfx({ kind: "set_lock_spark", tone: "cyan", intensity: 0.35 });
  };

  const handleSplitSelect = (nextSplit: SplitId) => {
    haptic("tap");
    setSplit(nextSplit);
  };

  const handleArenaSelect = (nextArena: ArenaId) => {
    haptic("tap");
    setArena(nextArena);
  };

  const handleContextSelect = (nextCtx: ContextId) => {
    haptic("tap");
    setContext(nextCtx);
  };

  const handleBlockSelect = (nextBlock: MesocycleBlockId) => {
    haptic("tap");
    setMesocycleBlock(nextBlock);
  };

  const activeGateRankMeta =
    GATE_RANKS.find((g) => g.id === activeEffortId) ?? GATE_RANKS[0];

  return (
    <div className="mt-2.5 space-y-3 border-t border-white/10 pt-3">
      {/* Effort / Recovery 3-Mode Bar */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--text-3)]">
            GATE EFFORT MODE
          </span>
          <span className="pointer-events-none font-mono text-[10px] text-[var(--text-2)]">
            {activeGateRankMeta.tag} - {activeGateRankMeta.duration}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {EFFORT_MODES.map((m) => {
            const selected = activeEffortId === m.id;
            const isLowManaBtn = m.id === "low_mana_rir2";
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => handleEffortSelect(m.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition ${
                  selected
                    ? isLowManaBtn
                      ? "border-[var(--omad-accent,var(--purple))]/60 bg-[var(--surface-2)] text-[var(--text-1)]"
                      : "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                    : "border-white/10 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
                }`}
              >
                <span className="text-[11px] font-bold leading-tight">
                  {m.shortLabel}
                </span>
                <span className="pointer-events-none mt-0.5 text-[9px] text-[var(--text-3)]">
                  {m.subLabel}
                </span>
              </button>
            );
          })}
        </div>
        {activeEffortId === "low_mana_rir2" && (
          <div className="mt-1.5 rounded-lg border border-[var(--omad-accent,var(--purple))]/35 bg-[var(--surface-2)] px-2.5 py-1.5 text-[11px] text-[var(--text-1)]">
            Low Mana preserves 100% effort weight (no streak penalty). RIR 2 caps axial fatigue when {fatigueBand}.
          </div>
        )}
      </div>

      {/* Split Selectors: Core + Combo/Bonus */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--text-3)]">
            TRAINING SPLIT
          </span>
          <span className="pointer-events-none truncate text-[11px] font-semibold text-[var(--sys-accent-text,var(--sys-accent))]">
            {activeSplitSpec.focus}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {coreSplits.map((sp) => {
            const active = split === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleSplitSelect(sp.id)}
                className={`min-h-[44px] rounded-xl border px-2 py-1.5 font-mono text-[11px] font-bold tracking-wider uppercase transition ${
                  active
                    ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                    : "border-white/10 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
                }`}
              >
                {sp.shortLabel}
              </button>
            );
          })}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {comboAndBonusSplits.map((sp) => {
            const active = split === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleSplitSelect(sp.id)}
                className={`min-h-[44px] truncate rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                    : "border-white/10 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
                }`}
              >
                {sp.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Context (moved out of Top Bar) & Arena & Block */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--text-3)]">
            <Compass className="h-3 w-3" />
            CONTEXT ({lastAutoContextDate ? "AUTO-DETECT" : "MANUAL"})
          </span>
          <span className="pointer-events-none text-[10px] text-[var(--text-2)]">
            {activeContextSpec.label}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CONTEXT_LIST.map((ctx) => {
            const active = context === ctx.id;
            return (
              <button
                key={ctx.id}
                type="button"
                onClick={() => handleContextSelect(ctx.id)}
                className={`min-h-[44px] rounded-xl border px-2.5 py-1.5 text-left transition ${
                  active
                    ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                    : "border-white/10 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
                }`}
              >
                <div className="truncate font-mono text-[10px] font-bold tracking-wider uppercase">
                  {ctx.shortLabel}
                </div>
                <div className="pointer-events-none truncate text-[10px] text-[var(--text-3)]">
                  {ctx.label}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {ARENAS.map((ar) => {
            const active = arena === ar.id;
            return (
              <button
                key={ar.id}
                type="button"
                onClick={() => handleArenaSelect(ar.id)}
                className={`min-h-[44px] rounded-xl border px-2 py-1.5 text-center transition ${
                  active
                    ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                    : "border-white/10 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
                }`}
              >
                <div className="font-mono text-[10px] font-bold tracking-wider uppercase">
                  {ar.shortLabel}
                </div>
                <div className="pointer-events-none truncate text-[9px] text-[var(--text-3)]">
                  {ar.label}
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {MESOCYCLE_BLOCKS.map((blk) => {
            const active = mesocycleBlock === blk.id;
            return (
              <button
                key={blk.id}
                type="button"
                onClick={() => handleBlockSelect(blk.id)}
                className={`min-h-[44px] rounded-xl border px-2.5 py-1.5 text-left transition ${
                  active
                    ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                    : "border-white/10 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
                }`}
              >
                <div className="font-mono text-[10px] font-bold tracking-wider uppercase">
                  {blk.shortLabel}
                </div>
                <div className="pointer-events-none truncate text-[10px] text-[var(--text-3)]">
                  {blk.label}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Prescribed Exercises + Always-Visible Joint Guard Badges */}
      <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--text-3)]">
            <Dumbbell className="h-3 w-3" />
            PRESCRIBED ({prescribedExercises.length} LIFTS)
          </span>
          <span className="pointer-events-none font-mono text-[10px] text-[var(--text-2)]">
            {formatSplitTitle(split)} - {formatArenaTitle(arena)}
          </span>
        </div>
        <div className="space-y-1.5">
          {prescribedExercises.map((ex, idx) => (
            <div
              key={ex.id}
              className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-white/8 bg-white/[0.02] px-2.5 py-1.5"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-semibold text-[var(--text-1)]">
                  {idx + 1}. {ex.name}
                </div>
                <div className="font-mono text-[10px] text-[var(--text-3)]">
                  {ex.sets} x {ex.reps} {ex.load ? `- ${ex.load}` : ""}
                </div>
              </div>
              {ex.guardBadge && (
                <span className="pointer-events-none shrink-0 rounded-md border border-amber-400/35 bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                  {ex.guardBadge.slice(0, 42)}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Canonical Vanguard Guard / Title / 6 Shadows Status Footer */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-2.5 text-[11px]">
        <span
          className={`pointer-events-none inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
            vanguardGuardArmed
              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
              : "border-slate-500/40 bg-slate-500/15 text-slate-300"
          }`}
        >
          <ShieldCheck className="h-3 w-3" />
          Vanguard Guard: {vanguardGuardArmed ? "ARMED" : "SPENT"}
        </span>
        <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.12)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-1)]">
          <Sparkles className="h-3 w-3 text-[var(--sys-accent-text,var(--sys-accent))]" />
          Title: {equippedTitle.name}
        </span>
        {unlockedShadows.length > 0 ? (
          unlockedShadows.map((sh) => {
            const grade = shadowGrades[sh.id as ShadowId] ?? 1;
            return (
              <span
                key={sh.id}
                className="pointer-events-none rounded-md border border-[var(--border-accent)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--omad-accent,var(--sys-accent-text))]"
              >
                {sh.name} G{grade}
              </span>
            );
          })
        ) : (
          <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-[var(--text-3)]">
            <Lock className="h-3 w-3" />
            Shadows unlock via Gate feats
          </span>
        )}
      </div>

      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="sys-btn min-h-[44px] w-full rounded-xl font-mono text-[11px] font-bold tracking-wider uppercase"
        >
          DONE CONFIGURING LOADOUT
        </button>
      )}
    </div>
  );
}

export interface GateCardProps {
  vanguardGuardArmed?: boolean;
  fatigueBand?: string;
}

export function GateCard({
  vanguardGuardArmed = true,
  fatigueBand = "STEADY",
}: GateCardProps) {
  return (
    <section className="sys-panel rounded-2xl p-3">
      <BossLoadoutDrawer
        vanguardGuardArmed={vanguardGuardArmed}
        fatigueBand={fatigueBand}
      />
    </section>
  );
}
