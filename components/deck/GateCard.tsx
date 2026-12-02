"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, ChevronUp, Shield } from "lucide-react";
import { useToastStore } from "@/components/ui/system-toast";
import {
  ARENAS,
  getPrescribedWorkout,
  MESOCYCLE_BLOCKS,
  normalizeGateRankInput,
  SPLITS,
  type ArenaId,
  type GateRankId,
  type SplitId,
} from "@/lib/monarch-catalog";
import {
  useMonarchStore,
  type DayRecord,
  type MovementKind,
  type WeeklyTrainingSummary,
} from "@/lib/monarch-store";
import { playSystemPing } from "@/lib/sounds";

export function formatSplitTitle(id: SplitId): string {
  if (id === "upper_a") return "Upper A";
  if (id === "lower_a") return "Lower A";
  if (id === "upper_b") return "Upper B";
  if (id === "lower_b") return "Lower B";
  if (id === "ul_combo_a") return "U+L A (Heavy)";
  if (id === "ul_combo_b") return "U+L B (Heavy)";
  if (id === "full_body_plus") return "Full Body +";
  return "Jog & Pool";
}

export function formatArenaTitle(id: ArenaId): string {
  if (id === "cg_gym") return "CG Gym";
  if (id === "home_zero") return "Home";
  return "Hotel";
}

/** Streamlined Tactical Loadout & Quick Strike panel beneath ActiveBossCard. */
export function GateCard({
  today,
  weekly,
  igrisShieldedThisWeek,
  bellionUnlocked,
  workoutDoneToday,
  switchOpen: controlledSwitchOpen,
  onToggleSwitch,
  onClear5mFloor,
  onQuickMove,
}: {
  today: DayRecord;
  weekly: WeeklyTrainingSummary;
  igrisShieldedThisWeek: boolean;
  bellionUnlocked: boolean;
  workoutDoneToday: boolean;
  switchOpen?: boolean;
  onToggleSwitch?: () => void;
  onClear5mFloor: (coords?: { x?: number; y?: number }) => void;
  onQuickMove: (kind: MovementKind, coords?: { x?: number; y?: number }) => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const [localSwitchOpen, setLocalSwitchOpen] = useState(false);
  const switchOpen = controlledSwitchOpen ?? localSwitchOpen;
  const toggleSwitch = onToggleSwitch ?? (() => setLocalSwitchOpen((v) => !v));

  const mesocycleBlock = store.mesocycleBlock ?? "block_1";
  const normGateRank = normalizeGateRankInput(store.gateRank as string);
  const prescribedPreview = useMemo(
    () => getPrescribedWorkout(store.arena, store.split, normGateRank, mesocycleBlock),
    [store.arena, store.split, normGateRank, mesocycleBlock]
  );

  const activeSplitSpec = SPLITS.find((s) => s.id === store.split) ?? SPLITS[0];
  const coreSplits = SPLITS.filter((s) => s.tier === "core");
  const comboSplits = SPLITS.filter((s) => s.tier === "combo");
  const bonusSplits = SPLITS.filter((s) => s.tier === "bonus");
  const splitTitle = formatSplitTitle(store.split);

  function handleToggleRestDay() {
    const res = store.toggleRestDay();
    playSystemPing();
    addToast({
      title: res.isRest ? "REST DAY LOGGED" : "REST DAY CLEARED",
      message: res.isRest
        ? "Intentional recovery day logged (max 2 consecutive rest days)."
        : "Rest day toggle cleared.",
      variant: "info",
      duration: 2200,
    });
  }

  return (
    <section className="rounded-2xl sys-panel p-4 space-y-3 min-w-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="sys-eyebrow shrink-0">TACTICAL LOADOUT</span>
          <span
            className={`text-[11px] font-mono tabular-nums truncate ${
              weekly.coreDoneCount >= 3 ? "text-[#4ade80]" : "text-[var(--text-secondary)]"
            }`}
          >
            · {weekly.coreDoneCount}/3 wk
          </span>
          <div className="flex items-center gap-1 shrink-0" aria-label="Weekly core workout progress">
            {coreSplits.map((sp) => {
              const done = (weekly.completedThisWeek[sp.id] ?? 0) > 0;
              const isNext = sp.id === weekly.nextCoreSplit;
              return (
                <span
                  key={sp.id}
                  title={formatSplitTitle(sp.id)}
                  className={`w-2 h-2 rounded-full ${
                    done
                      ? "bg-[#22c55e] shadow-[0_0_6px_rgba(34,197,94,0.6)]"
                      : isNext
                        ? "ring-1"
                        : "bg-[var(--surface-3)]"
                  }`}
                  style={
                    !done && isNext
                      ? {
                          backgroundColor: "rgba(var(--sys-rgb), 0.35)",
                          borderColor: "var(--sys-accent)",
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {workoutDoneToday ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22c55e]/15 text-[#4ade80] text-[10px] font-medium">
              <Check size={10} /> Done
            </span>
          ) : today.restDay ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--sys-accent)] text-[10px] font-medium">
              Rest
            </span>
          ) : null}
          <button
            type="button"
            onClick={toggleSwitch}
            className="inline-flex items-center gap-0.5 text-xs font-medium transition-colors"
            style={{ color: "var(--sys-accent)" }}
          >
            <span>Change</span>
            {switchOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 min-w-0">
        <p className="text-xs text-[var(--text-secondary)] truncate min-w-0">
          <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wide text-sm text-[var(--text-primary)] mr-1.5">
            {splitTitle}
          </span>
          {activeSplitSpec.focus} · {formatArenaTitle(store.arena)}
          {store.arena === "cg_gym" ? ` (${mesocycleBlock === "block_2" ? "B2" : "B1"})` : ""} ·{" "}
          {prescribedPreview.length} ex
        </p>
      </div>

      {/* Active Shadow Army Aura Pills */}
      <div className="flex flex-wrap gap-1.5">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono ${
            igrisShieldedThisWeek
              ? "bg-[#f59e0b]/10 border-[#f59e0b]/30 text-[#fbbf24]"
              : "bg-[#22c55e]/10 border-[#22c55e]/30 text-[#4ade80]"
          }`}
        >
          <Shield size={10} />
          <span>Igris: {igrisShieldedThisWeek ? "Shield Used" : "Armed"}</span>
        </span>
        {store.lowMana && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-[#8b5cf6]/15 border-[#8b5cf6]/35 text-[10px] font-mono text-[#c4b5fd]">
            Beru: Low Mana
          </span>
        )}
        {store.debloatMode && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-[#f59e0b]/15 border-[#f59e0b]/35 text-[10px] font-mono text-[#fbbf24]">
            Tusk: De-Bloat
          </span>
        )}
        {bellionUnlocked && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-[#f59e0b]/15 border-[#f59e0b]/40 text-[10px] font-mono text-[#fcd34d]">
            Bellion: 2x Crit
          </span>
        )}
      </div>

      {/* 3-Mode Training Effort Selector */}
      <div className="bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] p-1 rounded-xl grid grid-cols-3 gap-1">
        {(
          [
            { id: "regular", label: "Regular 3x" },
            { id: "express_2x", label: "Low Time 2x" },
            { id: "low_mana_rir2", label: "Low Mana RIR2" },
          ] as { id: GateRankId; label: string }[]
        ).map((mode) => {
          const active = normGateRank === mode.id;
          return (
            <button
              key={mode.id}
              onClick={() => store.setGateRank(mode.id)}
              className={`py-2 px-1 rounded-lg text-[10.5px] sm:text-[11px] font-medium transition-colors min-w-0 truncate ${
                active
                  ? mode.id === "low_mana_rir2"
                    ? "bg-[#8b5cf6]/25 text-[#c4b5fd] border border-[#8b5cf6]/45"
                    : "bg-[var(--surface-2)] text-[var(--text-primary)] border border-[var(--border-accent)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent"
              }`}
            >
              {mode.label}
            </button>
          );
        })}
      </div>

      {/* Collapsible Change Drawer */}
      <AnimatePresence initial={false}>
        {switchOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden pt-3 border-t border-[var(--border-subtle)] space-y-3"
          >
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
                Core weekly rotation
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {coreSplits.map((sp) => {
                  const doneCount = weekly.completedThisWeek[sp.id] ?? 0;
                  const isNext = sp.id === weekly.nextCoreSplit;
                  const isSelected = store.split === sp.id;
                  return (
                    <button
                      key={sp.id}
                      onClick={() => store.setSplit(sp.id)}
                      className={`py-2 px-1 rounded-xl text-[11px] sm:text-xs font-medium border flex flex-col items-center gap-0.5 min-w-0 transition-colors ${
                        isSelected
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <span className="flex items-center justify-center gap-1 max-w-full min-w-0">
                        {doneCount > 0 && <Check size={11} className="text-[#4ade80] shrink-0" />}
                        <span className="truncate">{formatSplitTitle(sp.id)}</span>
                      </span>
                      {isNext && (
                        <span className="text-[10px]" style={{ color: "var(--sys-accent)" }}>
                          Next
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
                Weekend 7-Lift Heavy (75-90m)
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {comboSplits.map((sp) => {
                  const doneCount = weekly.completedThisWeek[sp.id] ?? 0;
                  const isSelected = store.split === sp.id;
                  return (
                    <button
                      key={sp.id}
                      onClick={() => store.setSplit(sp.id)}
                      className={`py-2 px-3 rounded-xl text-xs font-medium border flex flex-col items-center gap-0.5 transition-colors ${
                        isSelected
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <span className="flex items-center gap-1">
                        {doneCount > 0 && <Check size={11} className="text-[#4ade80]" />}
                        <span>{sp.shortLabel}</span>
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {sp.id === "ul_combo_a" ? "Upper A + Quads" : "Upper B + Hinge"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
                Optional 5th-6th day
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {bonusSplits.map((sp) => {
                  const doneCount = weekly.completedThisWeek[sp.id] ?? 0;
                  const isSelected = store.split === sp.id;
                  return (
                    <button
                      key={sp.id}
                      onClick={() => store.setSplit(sp.id)}
                      className={`py-2 px-3 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 transition-colors ${
                        isSelected
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {doneCount > 0 && <Check size={11} className="text-[#4ade80]" />}
                      <span>
                        {sp.id === "full_body_plus" ? "Day 5 · Full Body +" : "Day 6 · Jog & Pool"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {store.arena === "cg_gym" && (
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
                  Training Block (6-8 wk rotation)
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {MESOCYCLE_BLOCKS.map((blk) => {
                    const isSelected = mesocycleBlock === blk.id;
                    return (
                      <button
                        key={blk.id}
                        onClick={() => store.setMesocycleBlock(blk.id)}
                        className={`py-2 px-2.5 rounded-xl text-xs font-medium border flex flex-col items-start gap-0.5 text-left transition-colors ${
                          isSelected
                            ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        <span>{blk.shortLabel}</span>
                        <span className="text-[10px] text-[var(--text-muted)] leading-tight">
                          {blk.id === "block_1" ? "Strength & Squat Base" : "Angles & Unilateral"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
                Location
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {ARENAS.map((ar) => (
                  <button
                    key={ar.id}
                    onClick={() => store.setArena(ar.id)}
                    className={`py-2 px-2 rounded-xl text-xs font-medium border transition-colors ${
                      store.arena === ar.id
                        ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {formatArenaTitle(ar.id)}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Strike Modes: 5m Floor, Cardio & Rest */}
      <div className="grid grid-cols-5 gap-1.5">
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => onClear5mFloor({ x: e.clientX, y: e.clientY })}
          className={`h-9 px-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium border transition-colors min-w-0 truncate ${
            today.survivalFloorCleared
              ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]"
              : "bg-[var(--surface-0)]/85 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          5m Floor
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => onQuickMove("zone2_jog", { x: e.clientX, y: e.clientY })}
          className={`h-9 px-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium border transition-colors min-w-0 truncate ${
            today.movements.some((m) => m.kind === "zone2_jog")
              ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]"
              : "bg-[var(--surface-0)]/85 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Jog
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => onQuickMove("brisk_walk", { x: e.clientX, y: e.clientY })}
          className={`h-9 px-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium border transition-colors min-w-0 truncate ${
            today.movements.some((m) => m.kind === "brisk_walk")
              ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]"
              : "bg-[var(--surface-0)]/85 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Walk
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => onQuickMove("cg_swim", { x: e.clientX, y: e.clientY })}
          className={`h-9 px-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium border transition-colors min-w-0 truncate ${
            today.movements.some((m) => m.kind === "cg_swim")
              ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]"
              : "bg-[var(--surface-0)]/85 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Pool
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={handleToggleRestDay}
          className={`h-9 px-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-medium border transition-colors min-w-0 truncate ${
            today.restDay
              ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
              : "bg-[var(--surface-0)]/85 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          Rest
        </motion.button>
      </div>

      {today.movements.length > 0 && (
        <p className="text-[11px] text-[var(--text-muted)] truncate">
          Today: {today.movements.map((m) => m.label).join(" · ")}
        </p>
      )}
    </section>
  );
}
