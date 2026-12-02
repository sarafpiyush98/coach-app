"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Calendar, Check, Lock, Plus, X } from "lucide-react";
import { tierBadgeStyle } from "@/components/fuel-sheet";
import { useToastStore } from "@/components/ui/system-toast";
import {
  computeNutritionCoachAdvice,
  DEFAULT_WEEKLY_MEAL_PLAN,
  evaluateFoodViability,
  FOOD_PRESETS,
  getPresetsForContext,
  getTodayWeekdayKey,
  type PlannedMealItem,
} from "@/lib/monarch-catalog";
import { useMonarchStore, type DayRecord } from "@/lib/monarch-store";
import { haptic, playQuestComplete, playShadowArise, playSystemPing } from "@/lib/sounds";

function HoldToSealButton({
  sealed,
  fastingLabel,
  onSeal,
}: {
  sealed: boolean;
  fastingLabel: string | null;
  onSeal: (coords?: { x?: number; y?: number }) => void;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lastCoordsRef = useRef<{ x?: number; y?: number }>({});

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  function startHold(e: React.PointerEvent<HTMLButtonElement>) {
    if (sealed) return;
    lastCoordsRef.current = { x: e.clientX, y: e.clientY };
    haptic("tick");
    setHolding(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      onSeal(lastCoordsRef.current);
    }, 520);
  }

  function cancelHold() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  }

  return (
    <motion.button
      type="button"
      disabled={sealed}
      whileTap={sealed ? undefined : { scale: 0.98 }}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if (!sealed && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSeal();
        }
      }}
      className={`relative overflow-hidden w-full h-11 rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 border transition-colors select-none touch-none ${
        sealed
          ? "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
          : holding
            ? "bg-[#8b5cf6]/20 border-[#8b5cf6] text-[#e9d5ff]"
            : "bg-[var(--surface-0)] hover:bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      }`}
      title={sealed ? "OMAD fasting window locked" : "Press & hold 0.5s to raise Shadow Barrier"}
    >
      {!sealed && (
        <span
          aria-hidden="true"
          style={{
            width: holding ? "100%" : "0%",
            transitionDuration: holding ? "520ms" : "120ms",
            background:
              "linear-gradient(90deg, rgba(139, 92, 246, 0.45), rgba(var(--sys-rgb), 0.45), rgba(139, 92, 246, 0.65))",
          }}
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-1.5">
        {sealed ? (
          <>
            <Check size={15} />
            <span>{fastingLabel ? `Fasting ${fastingLabel}` : "OMAD sealed"}</span>
          </>
        ) : (
          <>
            <Lock size={14} className={holding ? "text-[#c4b5fd]" : ""} />
            <span>{holding ? "Sealing..." : "Hold to Seal"}</span>
          </>
        )}
      </span>
    </motion.button>
  );
}

/** Fuel OMAD card with calorie bank, coach nutrition advice, seal control, quick chips, and meal log. */
export function FuelCard({
  todayKey,
  today,
  totals,
  weeklyAvgKcal,
  calorieBank,
  dinnerOutMode,
  fastingLabel,
  onOpenFuelSheet,
  onOpenMealPlan,
  onFoodChip,
  onLockDinnerSkip,
}: {
  todayKey: string;
  today: DayRecord;
  totals: {
    kcal: number;
    proteinG: number;
    targetKcal: number;
    targetProteinG: number;
  };
  weeklyAvgKcal: number | null;
  calorieBank: {
    avgDailyKcal: number;
    bufferKcal: number;
    daysLogged: number;
  };
  dinnerOutMode: boolean;
  fastingLabel: string | null;
  onOpenFuelSheet: () => void;
  onOpenMealPlan: () => void;
  onFoodChip: (presetId: string, coords?: { x?: number; y?: number }) => void;
  onLockDinnerSkip: (coords?: { x?: number; y?: number }) => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  const todayWeekday = getTodayWeekdayKey();
  const weeklyPlan = store.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN;
  const todayPlan = weeklyPlan[todayWeekday];

  const trainedFastedBeforeNoon = useMemo(
    () =>
      today.workouts.some((w) => new Date(w.timeIso).getHours() < 12) &&
      totals.proteinG === 0,
    [today.workouts, totals.proteinG]
  );

  const coachAdvice = useMemo(
    () =>
      computeNutritionCoachAdvice({
        consumedKcal: totals.kcal,
        consumedProteinG: totals.proteinG,
        kcalCeiling: totals.targetKcal,
        proteinTargetG: totals.targetProteinG,
        dinnerSkipped: today.dinnerSkipped,
        dinnerOutMode,
        loggedFoods: today.foods,
        todayPlan,
        weeklyAvgKcal,
        trainedFastedBeforeNoon,
      }),
    [
      totals.kcal,
      totals.proteinG,
      totals.targetKcal,
      totals.targetProteinG,
      today.dinnerSkipped,
      dinnerOutMode,
      today.foods,
      todayPlan,
      weeklyAvgKcal,
      trainedFastedBeforeNoon,
    ]
  );

  const contextPresets = useMemo(
    () => getPresetsForContext(store.context),
    [store.context]
  );

  const quickChips = useMemo(() => {
    const chipLabel = (id: string, fallback: string) => {
      if (id === "huel_black") return "Huel Black";
      if (id === "whey_skyr_seal") return "2x Whey + Skyr";
      if (id === "eggs_4_whole") return "4 Whole Eggs";
      if (id === "whey_1x") return "1x Whey";
      if (id === "skyr_200g") return "Skyr 200g";
      if (id === "chicken_breast_200g") return "Grilled Chicken";
      if (id === "hebe_salsa_chicken") return "Hebe's Salsa + Chicken";
      return fallback;
    };
    const huel = FOOD_PRESETS.find((p) => p.id === "huel_black");
    const seal = FOOD_PRESETS.find((p) => p.id === "whey_skyr_seal");
    const excluded = new Set(["huel_black", "huel_white", "whey_skyr_seal"]);
    const others = contextPresets.filter((p) => !excluded.has(p.id));
    const picked = [
      ...(huel ? [huel] : []),
      ...(seal ? [seal] : []),
      ...others.slice(0, 2),
    ].slice(0, 4);
    return picked.map((p) => ({
      id: p.id,
      label: chipLabel(p.id, p.shortLabel),
    }));
  }, [contextPresets]);

  function handleLogNextPlanned(meal: PlannedMealItem) {
    if (meal.presetId) {
      const res = store.logFoodPreset(meal.presetId, 1, meal.slot);
      if (res.label !== "Unknown") {
        if (res.isAbsRaid) playShadowArise();
        else playQuestComplete();
        addToast({
          title: `${meal.label.toUpperCase()} LOGGED`,
          message: `${meal.proteinG}g P · ${meal.kcal} kcal · +${res.xpAwarded} XP`,
          variant: "success",
          duration: 2200,
        });
        return;
      }
    }
    const res = store.logCustomFood(meal.label, meal.kcal, meal.proteinG, meal.slot);
    playQuestComplete();
    addToast({
      title: `${meal.label.toUpperCase()} LOGGED`,
      message: `${meal.proteinG}g P · ${meal.kcal} kcal · +${res.xpAwarded} XP`,
      variant: "success",
      duration: 2200,
    });
  }

  function handleToggleDinnerOut() {
    const next = !dinnerOutMode;
    store.setTodayDinnerOutMode(next);
    playSystemPing();
    addToast({
      title: next ? "OMAD · DINNER OUT MODE" : "OMAD · DAYTIME DEFAULT",
      message: next
        ? "Coach recalculated evening OMAD protein & calorie budget."
        : "Seal your OMAD window cleanly to earn +30 XP.",
      variant: "info",
      duration: 2200,
    });
  }

  function handleCycleMealMultiplier(entryId: string, currentMult: number) {
    const cycle = [0.5, 1, 1.5, 2];
    const idx = cycle.indexOf(currentMult);
    const nextMult = idx === -1 ? 1 : cycle[(idx + 1) % cycle.length];
    store.updateFoodEntryMultiplier(todayKey, entryId, nextMult);
    playSystemPing();
  }

  return (
    <section className="rounded-2xl sys-panel p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <h2 className="sys-eyebrow">FUEL · OMAD</h2>
          {calorieBank.daysLogged > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10px] border ${
                calorieBank.bufferKcal >= 0
                  ? "bg-[#22c55e]/10 border-[#22c55e]/30 text-[#4ade80]"
                  : "bg-[#f59e0b]/10 border-[#f59e0b]/30 text-[#fbbf24]"
              }`}
            >
              7d avg {calorieBank.avgDailyKcal} kcal · Buffer{" "}
              {calorieBank.bufferKcal >= 0 ? "+" : ""}
              {calorieBank.bufferKcal}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!today.dinnerSkipped && fastingLabel && (
            <span
              className="px-2 py-0.5 rounded-full font-mono text-[10px] border bg-[#8b5cf6]/15 border-[#8b5cf6]/35 text-[#c4b5fd]"
              title="Overnight OMAD fast active from yesterday's seal"
            >
              Fasting {fastingLabel}
            </span>
          )}
          {today.dinnerSkipped && !dinnerOutMode ? (
            <span
              className="px-2.5 py-1 rounded-full text-[11px] font-medium border bg-[#22c55e]/15 text-[#4ade80] border-[#22c55e]/35 select-none"
              title="OMAD fasting window locked. Use Reopen below to adjust."
            >
              OMAD sealed ✓
            </span>
          ) : (
            <button
              type="button"
              onClick={handleToggleDinnerOut}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                dinnerOutMode
                  ? "bg-[#8b5cf6]/20 text-[#c4b5fd] border-[#8b5cf6]/40"
                  : "bg-[var(--surface-0)]/80 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
              title="Switch today between OMAD Default & Dinner Out budget"
            >
              {dinnerOutMode ? "OMAD · Dinner out" : "OMAD · Default"}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenMealPlan}
            className="px-2.5 py-1 rounded-full bg-[var(--surface-0)]/80 hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
          >
            <Calendar size={11} />
            <span>Week plan</span>
          </button>
        </div>
      </div>

      {/* Coach Nutrition Advice */}
      <div
        className={`rounded-xl px-3 py-2.5 border flex items-center justify-between gap-3 ${
          coachAdvice.tone === "amber"
            ? "bg-[#f59e0b]/8 border-[#f59e0b]/30"
            : coachAdvice.tone === "emerald"
              ? "bg-[#22c55e]/8 border-[#22c55e]/30"
              : coachAdvice.tone === "violet"
                ? "bg-[#8b5cf6]/8 border-[#8b5cf6]/30"
                : "bg-[var(--surface-0)]/55 border-[var(--border-subtle)]"
        }`}
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {coachAdvice.headline}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
            {coachAdvice.actionTip}
          </p>
        </div>
        {coachAdvice.nextPlannedMeal && (
          <button
            onClick={() => handleLogNextPlanned(coachAdvice.nextPlannedMeal!)}
            className="shrink-0 h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors border"
            style={{
              backgroundColor: "rgba(var(--sys-accent-2-rgb), 0.9)",
              borderColor: "rgba(var(--sys-rgb), 0.55)",
              color: "var(--sys-cta-fg, #ffffff)",
            }}
            title={`Log planned: ${coachAdvice.nextPlannedMeal.label}`}
          >
            <Plus size={12} />
            <span>Next meal</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            haptic("tick");
            onOpenFuelSheet();
          }}
          className="h-11 rounded-xl bg-[var(--surface-2)]/90 hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors"
        >
          <Plus size={15} className="shrink-0" />
          <span>Log Food</span>
        </motion.button>

        {today.dinnerSkipped && !dinnerOutMode ? (
          <div className="flex items-center gap-1.5">
            <div className="flex-1 min-w-0">
              <HoldToSealButton
                sealed={true}
                fastingLabel={fastingLabel}
                onSeal={(coords) => onLockDinnerSkip(coords)}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                store.unlockDinnerSkip(todayKey);
                playSystemPing();
                addToast({
                  title: "OMAD WINDOW REOPENED",
                  message: "Log remaining protein/kcal and reseal when done.",
                  variant: "info",
                  duration: 2000,
                });
              }}
              className="h-11 px-2.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
            >
              Reopen
            </button>
          </div>
        ) : (
          <HoldToSealButton
            sealed={false}
            fastingLabel={fastingLabel}
            onSeal={(coords) => onLockDinnerSkip(coords)}
          />
        )}
      </div>

      {/* Top 4 Daily Quick-Log Pills */}
      <div className="flex flex-wrap gap-1.5 min-w-0">
        {quickChips.map((chip) => (
          <motion.button
            key={chip.id}
            whileTap={{ scale: 0.94 }}
            onClick={(e) => onFoodChip(chip.id, { x: e.clientX, y: e.clientY })}
            className="min-w-0 max-w-full truncate px-3 py-1.5 rounded-full bg-[var(--surface-0)]/80 hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            {chip.label}
          </motion.button>
        ))}
      </div>

      {/* Clean Single-Column Logged Meals */}
      {today.foods.length > 0 && (
        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
          {today.foods.map((entry) => {
            const tags = FOOD_PRESETS.find((p) => p.id === entry.presetId)?.tags;
            const v = evaluateFoodViability(entry.kcal, entry.proteinG, tags);
            return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 text-xs min-w-0"
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span
                    className={`px-1 py-0.2 rounded text-[9px] font-mono font-semibold shrink-0 ${tierBadgeStyle(
                      v.tier
                    )}`}
                  >
                    {v.tier}
                  </span>
                  <span className="text-[var(--text-primary)] truncate">{entry.label}</span>
                  {entry.slot && (
                    <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                      ·{" "}
                      {entry.slot === "lunch"
                        ? "OMAD"
                        : entry.slot === "seal"
                          ? "Seal"
                          : entry.slot === "dinner"
                            ? "Dinner"
                            : "Extra"}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {entry.proteinG}g P · {entry.kcal} kcal
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCycleMealMultiplier(entry.id, entry.multiplier || 1)
                    }
                    className="min-h-[32px] px-2 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] font-mono text-[11px] font-semibold"
                    style={{ color: "var(--sys-accent)" }}
                    title="Tap to cycle portion multiplier (0.5x -> 1x -> 1.5x -> 2x)"
                  >
                    {entry.multiplier || 1}x
                  </button>
                  <button
                    type="button"
                    onClick={() => store.removeFoodEntry(todayKey, entry.id)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[#ef4444] hover:bg-[var(--surface-2)] transition-colors"
                    aria-label={`Remove ${entry.label}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
