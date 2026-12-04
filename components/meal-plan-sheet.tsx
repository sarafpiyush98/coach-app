"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import { FoodTierLegend, tierBadgeStyle } from "@/components/fuel-sheet";
import { useToastStore } from "@/components/ui/system-toast";
import {
  DEFAULT_WEEKLY_MEAL_PLAN,
  evaluateFoodViability,
  FOOD_PRESETS,
  getTodayWeekdayKey,
  WEEKDAY_ORDER,
  type MealSlot,
  type PlannedMealItem,
  type WeekdayKey,
} from "@/lib/monarch-catalog";
import {
  createEmptyDay,
  effectiveCrashFloor,
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  FAT_FLOOR_G,
  resolvePriorNightDateKey,
  useMonarchStore,
  type FoodLogEntry,
} from "@/lib/monarch-store";
import {
  DEFAULT_EMA_ALPHA,
  MIN_TARGET_KCAL,
  recomputeWeightTrend,
} from "@/lib/weight-engine";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { isPriorNightGraceWindow, useTodayKey } from "@/lib/use-today-key";
import { dispatchCue, playQuestComplete, playSystemPing } from "@/lib/sounds";

const SLOT_ORDER: Record<MealSlot, number> = {
  lunch: 0,
  seal: 1,
  dinner: 2,
  primer: 3,
};

const SLOT_LABELS: Record<MealSlot, string> = {
  lunch: "OMAD Main",
  seal: "Protein Seal",
  dinner: "Dinner Out",
  primer: "Primer / AM",
};

function makePlannedMealId(dayKey: WeekdayKey): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${dayKey}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${dayKey}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function findMatchedLoggedEntry(
  meal: PlannedMealItem,
  loggedFoods: FoodLogEntry[]
): FoodLogEntry | undefined {
  const targetLabel = meal.label.trim().toLowerCase();
  for (let i = loggedFoods.length - 1; i >= 0; i -= 1) {
    const f = loggedFoods[i];
    if (meal.presetId && f.presetId && f.presetId === meal.presetId) {
      return f;
    }
    const norm = f.label.trim().toLowerCase().replace(/\s*\(\d+(\.\d+)?x\)$/, "");
    if (norm === targetLabel) {
      return f;
    }
  }
  return undefined;
}

export function MealPlanSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <AnimatePresence>
      {open && <MealPlanSheetBody onClose={onClose} />}
    </AnimatePresence>
  );
}

function MealPlanSheetBody({ onClose }: { onClose: () => void }) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  const todayWeekday = getTodayWeekdayKey();
  const todayKey = useTodayKey();
  const lateNightSuggestedKey = resolvePriorNightDateKey();
  const inLateNightGrace =
    isPriorNightGraceWindow() && lateNightSuggestedKey < todayKey;
  const [logTargetDateKey, setLogTargetDateKey] = useState<string>(() =>
    resolvePriorNightDateKey()
  );

  const [selectedDay, setSelectedDay] = useState<WeekdayKey>(todayWeekday);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickSlot, setPickSlot] = useState<MealSlot>("lunch");
  const [pickQuery, setPickQuery] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [customKcal, setCustomKcal] = useState("");
  const [customProtein, setCustomProtein] = useState("");
  const [customFat, setCustomFat] = useState("");
  const [customMealFatMap, setCustomMealFatMap] = useState<Record<string, number>>({});

  const [confirmResetWeek, setConfirmResetWeek] = useState(false);
  const [unsealHoldProgress, setUnsealHoldProgress] = useState(0);
  const unsealRafRef = useRef<number | null>(null);
  const unsealTriggeredRef = useRef(false);

  const weeklyPlan = store.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN;
  const dayPlan = weeklyPlan[selectedDay] ?? DEFAULT_WEEKLY_MEAL_PLAN[selectedDay];

  const today = store.days[todayKey] ?? createEmptyDay(todayKey);
  const logDay = store.days[logTargetDateKey] ?? createEmptyDay(logTargetDateKey);
  const todayIsSealed =
    selectedDay === todayWeekday &&
    Boolean(today.dinnerSkipped && !today.dinnerOutMode);

  const weightTrend = useMemo(
    () =>
      recomputeWeightTrend(
        store.days,
        EPOCH_BASELINE_KG,
        store.rawWeight,
        DEFAULT_EMA_ALPHA,
        todayKey,
        { minDateKey: EPOCH_START_DATE }
      ),
    [store.days, store.rawWeight, todayKey]
  );
  const liveWeightKg = Math.round(weightTrend.latestEmaKg);
  const targetKcalBudget = Math.max(MIN_TARGET_KCAL, store.kcalTarget || 1800);
  const crashFloorKcal = effectiveCrashFloor(today);

  useModalBackDismiss(true, onClose);

  useEffect(() => {
    if (!confirmResetWeek) return;
    const t = setTimeout(() => setConfirmResetWeek(false), 3500);
    return () => clearTimeout(t);
  }, [confirmResetWeek]);

  useEffect(() => {
    return () => {
      if (unsealRafRef.current) cancelAnimationFrame(unsealRafRef.current);
    };
  }, []);

  const sortedMeals = useMemo(
    () =>
      [...dayPlan.meals].sort(
        (a, b) => (SLOT_ORDER[a.slot] ?? 9) - (SLOT_ORDER[b.slot] ?? 9)
      ),
    [dayPlan.meals]
  );

  const planTotals = useMemo(() => {
    const kcal = dayPlan.meals.reduce((acc, m) => acc + m.kcal, 0);
    const proteinG = dayPlan.meals.reduce((acc, m) => acc + m.proteinG, 0);
    let fatG = 0;
    let hasTrackedFat = false;
    let fiberG = 0;
    for (const m of dayPlan.meals) {
      const presetFat = m.presetId
        ? FOOD_PRESETS.find((p) => p.id === m.presetId)?.fatG
        : undefined;
      const savedFat = m.presetId
        ? (store.savedFoods ?? []).find((sf) => sf.id === m.presetId)?.fatG
        : undefined;
      const customFatVal = customMealFatMap[m.id];
      const resolvedFat = presetFat ?? savedFat ?? customFatVal;
      if (resolvedFat !== undefined) {
        hasTrackedFat = true;
        fatG += resolvedFat;
      }
      const presetFiber = m.presetId
        ? FOOD_PRESETS.find((p) => p.id === m.presetId)?.fiberG
        : undefined;
      fiberG += m.fiberG ?? presetFiber ?? 0;
    }
    return {
      kcal,
      proteinG,
      fatG,
      hasTrackedFat,
      fiberG,
      viability: evaluateFoodViability(kcal, proteinG),
    };
  }, [dayPlan.meals, store.savedFoods, customMealFatMap]);

  const floorBreached =
    planTotals.kcal > 0 &&
    (planTotals.kcal < 1500 ||
      (planTotals.hasTrackedFat && planTotals.fatG < FAT_FLOOR_G));
  const displayDayTier =
    planTotals.kcal === 0
      ? null
      : floorBreached && planTotals.viability.tier === "S"
        ? "B"
        : planTotals.viability.tier;

  const addableOptions = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    const saved = (store.savedFoods ?? []).map((sf) => ({
      id: sf.id,
      label: sf.label,
      spot: sf.spot || "My Saved Foods",
      kcal: sf.kcal,
      proteinG: sf.proteinG,
      fatG: sf.fatG,
      fiberG: sf.fiberG,
      isSaved: true,
    }));
    const presets = FOOD_PRESETS.map((p) => ({
      id: p.id,
      label: p.shortLabel,
      spot: p.spot,
      kcal: p.kcal,
      proteinG: p.proteinG,
      fatG: p.fatG,
      fiberG: p.fiberG,
      isSaved: false,
    }));
    return [...saved, ...presets].filter((item) => {
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.spot.toLowerCase().includes(q)
      );
    });
  }, [store.savedFoods, pickQuery]);

  function setDayMode(mode: "skip_dinner" | "dinner_out") {
    playSystemPing();
    const isOut = mode === "dinner_out";
    store.updateWeeklyPlanDay(selectedDay, {
      dinnerOut: isOut,
      dinnerSkipped: !isOut,
    });
    if (selectedDay === todayWeekday) {
      store.setTodayDinnerOutMode(isOut);
    }
  }

  function startHoldToUnsealDinnerOut() {
    if (!todayIsSealed) {
      setDayMode("dinner_out");
      return;
    }
    if (unsealRafRef.current) cancelAnimationFrame(unsealRafRef.current);
    unsealTriggeredRef.current = false;
    const startMs = performance.now();
    const durationMs = 1200;
    const step = (now: number) => {
      const ratio = Math.min(1, (now - startMs) / durationMs);
      setUnsealHoldProgress(ratio);
      if (ratio >= 1) {
        unsealRafRef.current = null;
        unsealTriggeredRef.current = true;
        setUnsealHoldProgress(0);
        store.unsealOmad(todayKey);
        store.updateWeeklyPlanDay(selectedDay, {
          dinnerOut: true,
          dinnerSkipped: false,
        });
        store.setTodayDinnerOutMode(true);
        playSystemPing();
        addToast({
          title: "TODAY UNSEALED -> DINNER OUT (0 G FREE)",
          message: "Switched Today cleanly without penalty.",
          variant: "info",
          duration: 2400,
        });
        return;
      }
      unsealRafRef.current = requestAnimationFrame(step);
    };
    unsealRafRef.current = requestAnimationFrame(step);
  }

  function cancelHoldToUnsealDinnerOut() {
    if (unsealRafRef.current) {
      cancelAnimationFrame(unsealRafRef.current);
      unsealRafRef.current = null;
    }
    if (todayIsSealed && unsealHoldProgress > 0 && unsealHoldProgress < 1 && !unsealTriggeredRef.current) {
      addToast({
        title: "HOLD 1.2S TO UNSEAL",
        message: "Keep holding Dinner Out for 1.2s to unseal Today safely.",
        variant: "warning",
        duration: 2000,
      });
    }
    setUnsealHoldProgress(0);
  }

  function handleRemovePlannedMeal(mealId: string) {
    store.updateWeeklyPlanDay(selectedDay, {
      meals: dayPlan.meals.filter((m) => m.id !== mealId),
    });
  }

  function handleAddPlannedItem(item: {
    id?: string;
    label: string;
    kcal: number;
    proteinG: number;
    fatG?: number;
    fiberG?: number;
  }) {
    const newId = makePlannedMealId(selectedDay);
    const newItem: PlannedMealItem = {
      id: newId,
      slot: pickSlot,
      presetId: item.id,
      label: item.label,
      kcal: Math.round(item.kcal),
      proteinG: Math.round(item.proteinG),
      ...(item.fiberG !== undefined ? { fiberG: Math.round(item.fiberG) } : {}),
    };
    if (item.fatG !== undefined) {
      setCustomMealFatMap((prev) => ({ ...prev, [newId]: Math.round(item.fatG!) }));
    }
    store.updateWeeklyPlanDay(selectedDay, {
      meals: [...dayPlan.meals, newItem],
    });
    playSystemPing();
    setPickerOpen(false);
    setPickQuery("");
    setCustomTitle("");
    setCustomKcal("");
    setCustomProtein("");
    setCustomFat("");
  }

  function resolveMealMacros(meal: PlannedMealItem): { fatG?: number; fiberG?: number } {
    const preset = meal.presetId
      ? FOOD_PRESETS.find((p) => p.id === meal.presetId)
      : undefined;
    const saved = meal.presetId
      ? (store.savedFoods ?? []).find((sf) => sf.id === meal.presetId)
      : undefined;
    const fatG = preset?.fatG ?? saved?.fatG ?? customMealFatMap[meal.id];
    const fiberG = meal.fiberG ?? preset?.fiberG ?? saved?.fiberG;
    return {
      ...(fatG !== undefined ? { fatG } : {}),
      ...(fiberG !== undefined ? { fiberG } : {}),
    };
  }

  function handleLogPlannedMeal(meal: PlannedMealItem) {
    if (meal.presetId) {
      const res = store.logFoodPreset(meal.presetId, 1, meal.slot, logTargetDateKey);
      if (res.label !== "Unknown") {
        playQuestComplete();
        dispatchCue(res.isAbsRaid ? "omad_seal" : "quest_complete");
        addToast({
          title: `${meal.label.toUpperCase()} LOGGED`,
          message: `${meal.proteinG}g P · ${meal.kcal} kcal · +${res.xpAwarded} XP`,
          variant: "success",
          duration: 2200,
        });
        return;
      }
    }
    const extraMacros = resolveMealMacros(meal);
    const res = store.logCustomFood(
      meal.label,
      meal.kcal,
      meal.proteinG,
      meal.slot,
      logTargetDateKey,
      Object.keys(extraMacros).length > 0 ? extraMacros : undefined
    );
    playQuestComplete();
    dispatchCue("quest_complete");
    addToast({
      title: `${meal.label.toUpperCase()} LOGGED`,
      message: `${meal.proteinG}g P · ${meal.kcal} kcal · +${res.xpAwarded} XP`,
      variant: "success",
      duration: 2200,
    });
  }

  function handleUndoMatchedMeal(entry: FoodLogEntry) {
    playSystemPing();
    const mult = entry.multiplier && entry.multiplier > 0 ? entry.multiplier : 1;
    if (mult <= 1) {
      store.removeFoodEntry(logTargetDateKey, entry.id);
    } else {
      store.updateFoodEntryMultiplier(logTargetDateKey, entry.id, mult - 1);
    }
  }

  function handleResetWeek() {
    store.resetWeeklyMealPlan();
    setConfirmResetWeek(false);
    playSystemPing();
    addToast({
      title: "WEEKLY PLAN RESET",
      message: "Restored Mon-Sun OMAD balanced cut plan.",
      variant: "info",
      duration: 2200,
    });
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="sys-modal-scrim fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: "rgba(var(--sys-surface-0-rgb, 4, 7, 15), 0.78)" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 36, opacity: 0 }}
        transition={{ type: "spring", stiffness: 360, damping: 32 }}
        className="sys-panel-modal w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[var(--surface-1)] border border-[var(--border-accent)] flex flex-col max-h-[90vh] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 pt-4 pb-3 border-b border-[var(--border-subtle)] space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                Weekly meal plan
              </h3>
              <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                Target {targetKcalBudget} kcal @ {liveWeightKg} kg EMA · Floor &gt;=
                {crashFloorKcal} / {FAT_FLOOR_G}g F / {store.proteinTargetG}g P
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (!confirmResetWeek) {
                    setConfirmResetWeek(true);
                    playSystemPing();
                    return;
                  }
                  handleResetWeek();
                }}
                className={`h-11 min-w-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 transition-colors border ${
                  confirmResetWeek
                    ? "bg-[#ef4444]/18 border-[#ef4444]/50 text-[#fca5a5]"
                    : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
                title="Restore default Mon-Sun meal plan"
              >
                <RotateCcw size={13} />
                <span>{confirmResetWeek ? "Confirm Reset?" : "Reset"}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-11 h-11 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Close meal plan sheet"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {inLateNightGrace && (
            <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-accent)] flex items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--text-secondary)] min-w-0 flex-1">
                {logTargetDateKey === lateNightSuggestedKey
                  ? `Late-night grace (00:00-03:59) -> logging to ${lateNightSuggestedKey}`
                  : `Logging to Today (${todayKey})`}
              </p>
              <button
                type="button"
                onClick={() =>
                  setLogTargetDateKey(
                    logTargetDateKey === lateNightSuggestedKey
                      ? todayKey
                      : lateNightSuggestedKey
                  )
                }
                className="h-11 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--sys-accent)] shrink-0"
              >
                {logTargetDateKey === lateNightSuggestedKey
                  ? "Switch to Today"
                  : "Use Last Night"}
              </button>
            </div>
          )}

          {/* Mon-Sun Selector Strip (44px buttons + var(--sys-cta-fg) Today Dot) */}
          <div className="grid grid-cols-7 gap-1 bg-[var(--surface-0)] p-1 rounded-xl">
            {WEEKDAY_ORDER.map((d) => {
              const isToday = d.key === todayWeekday;
              const isSelected = d.key === selectedDay;
              const dayItem = weeklyPlan[d.key] ?? DEFAULT_WEEKLY_MEAL_PLAN[d.key];
              const hasMeals = dayItem.meals.length > 0;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelectedDay(d.key)}
                  className={`h-11 rounded-lg text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    isSelected
                      ? ""
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                  style={
                    isSelected
                      ? {
                          background: "var(--sys-cta-bg, var(--sys-accent-2))",
                          color: "var(--sys-cta-fg, #ffffff)",
                        }
                      : undefined
                  }
                >
                  <span>{d.short}</span>
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor: isToday
                        ? isSelected
                          ? "var(--sys-cta-fg, #ffffff)"
                          : "#22c55e"
                        : hasMeals
                          ? isSelected
                            ? "var(--sys-cta-fg, #ffffff)"
                            : "rgba(var(--sys-rgb), 0.35)"
                          : "transparent",
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5"
          style={{ paddingBottom: "calc(16px + env(safe-area-inset-bottom))" }}
        >
          {/* Day Summary & Floor Gate */}
          <FoodTierLegend compact />
          <div className="p-3.5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {dayPlan.focus}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] mt-0.5">
                  Planned: {planTotals.proteinG}g P · {planTotals.kcal} kcal
                  {planTotals.hasTrackedFat ? ` · ${planTotals.fatG}g F` : ""}
                </p>
              </div>
              {displayDayTier ? (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold shrink-0 ${tierBadgeStyle(
                    displayDayTier
                  )}`}
                >
                  Day: {displayDayTier}
                  {floorBreached
                    ? " (Floor Gate)"
                    : ` (${planTotals.viability.proteinPer100Kcal}g/100)`}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold shrink-0 bg-[var(--surface-2)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                  Day: Empty
                </span>
              )}
            </div>

            {floorBreached && (
              <p
                className="text-[11px]"
                style={{ color: "var(--danger-text, #fbbf24)" }}
              >
                {planTotals.kcal < 1500
                  ? "Floor Gate: under 1,500 kcal planned - add eggs, mixed nuts, Huel, or rice before sealing."
                  : `Floor Gate: Fat is ${planTotals.fatG}g (<${FAT_FLOOR_G}g floor) - add whole eggs or mixed nuts.`}
              </p>
            )}

            {/* OMAD Strategy Switch (w/ 1.2s Hold-to-Unseal on sealed Today) */}
            <div className="grid grid-cols-2 gap-1.5 bg-[var(--surface-1)] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setDayMode("skip_dinner")}
                className={`h-11 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  !dayPlan.dinnerOut
                    ? "bg-[#22c55e]/20 text-[#4ade80] border border-[#22c55e]/40"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                OMAD · Daytime
              </button>

              <button
                type="button"
                onPointerDown={todayIsSealed ? startHoldToUnsealDinnerOut : undefined}
                onPointerUp={todayIsSealed ? cancelHoldToUnsealDinnerOut : undefined}
                onPointerLeave={todayIsSealed ? cancelHoldToUnsealDinnerOut : undefined}
                onPointerCancel={todayIsSealed ? cancelHoldToUnsealDinnerOut : undefined}
                onClick={!todayIsSealed ? () => setDayMode("dinner_out") : undefined}
                className={`relative h-11 px-2 rounded-lg text-xs font-semibold overflow-hidden select-none touch-none transition-colors ${
                  dayPlan.dinnerOut
                    ? "bg-[#8b5cf6]/20 text-[#c4b5fd] border border-[#8b5cf6]/40"
                    : todayIsSealed
                      ? "bg-[#f59e0b]/12 text-[#fcd34d] border border-[#f59e0b]/40"
                      : "text-[var(--text-secondary)]"
                }`}
              >
                {todayIsSealed && (
                  <span
                    className="absolute inset-0 bg-[#8b5cf6]/35 origin-left pointer-events-none"
                    style={{ transform: `scaleX(${unsealHoldProgress})` }}
                  />
                )}
                <span className="relative z-10 truncate block">
                  {todayIsSealed
                    ? unsealHoldProgress > 0
                      ? "Hold 1.2s: Unsealing..."
                      : "Hold 1.2s: Dinner Out (0 G)"
                    : "OMAD · Dinner Out (0 G)"}
                </span>
              </button>
            </div>
          </div>

          {/* Planned Meals List (2-line cards + 44px controls) */}
          {sortedMeals.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-center space-y-1.5">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Day: Empty
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Add dishes below to build this weekday&apos;s OMAD structure.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {sortedMeals.map((meal) => {
                const preset = meal.presetId
                  ? FOOD_PRESETS.find((p) => p.id === meal.presetId)
                  : undefined;
                const viability = evaluateFoodViability(
                  meal.kcal,
                  meal.proteinG,
                  preset?.tags
                );
                const mealMacros = resolveMealMacros(meal);
                const matchedEntry =
                  selectedDay === todayWeekday
                    ? findMatchedLoggedEntry(meal, logDay.foods)
                    : undefined;

                return (
                  <div
                    key={meal.id}
                    className="p-3 rounded-xl bg-[var(--surface-2)] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                            {SLOT_LABELS[meal.slot]}
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-semibold ${tierBadgeStyle(
                              viability.tier
                            )}`}
                          >
                            {viability.tier}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate mt-0.5">
                          {meal.label}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePlannedMeal(meal.id)}
                        className="w-11 h-11 rounded-xl bg-[var(--surface-0)] text-[var(--text-muted)] hover:text-[#ef4444] flex items-center justify-center shrink-0"
                        aria-label={`Remove ${meal.label} from ${selectedDay}`}
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <p className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate">
                        {meal.proteinG}g P · {meal.kcal} kcal
                        {mealMacros.fatG !== undefined ? ` · ${mealMacros.fatG}g F` : ""}
                      </p>

                      {selectedDay === todayWeekday && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {matchedEntry ? (
                            <div className="flex items-center gap-1 bg-[var(--surface-0)] rounded-xl p-0.5 border border-[#22c55e]/40">
                              <span className="pl-2 pr-1 text-[11px] font-semibold text-[#4ade80] inline-flex items-center gap-1">
                                <Check size={12} />
                                <span>Logged ({matchedEntry.multiplier || 1}x)</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleLogPlannedMeal(meal)}
                                className="h-11 min-w-[44px] px-2.5 rounded-lg bg-[#22c55e]/18 text-[#4ade80] text-xs font-mono font-semibold"
                                aria-label={`Log +1x ${meal.label}`}
                              >
                                +1x
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUndoMatchedMeal(matchedEntry)}
                                className="h-11 min-w-[44px] px-2.5 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1"
                                aria-label={`Undo ${meal.label}`}
                              >
                                <Minus size={11} />
                                <span>Undo</span>
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleLogPlannedMeal(meal)}
                              className="h-11 min-w-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 transition-opacity hover:opacity-90"
                              style={{
                                background: "var(--sys-cta-bg, var(--sys-accent-2))",
                                color: "var(--sys-cta-fg, #ffffff)",
                              }}
                            >
                              <Plus size={13} />
                              <span>Log</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Dish to Day */}
          <div className="pt-1">
            {!pickerOpen ? (
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="w-full h-11 rounded-xl bg-[var(--surface-0)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                style={{ color: "var(--sys-accent)" }}
              >
                <Plus size={14} />
                <span>
                  Add dish to {WEEKDAY_ORDER.find((d) => d.key === selectedDay)?.short} plan
                </span>
              </button>
            ) : (
              <div className="p-3.5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Add to {WEEKDAY_ORDER.find((d) => d.key === selectedDay)?.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="h-11 px-3 rounded-xl bg-[var(--surface-1)] text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Close
                  </button>
                </div>

                {/* grid-cols-2 44px Slot Selector */}
                <div className="grid grid-cols-2 gap-1.5 bg-[var(--surface-1)] p-1.5 rounded-xl">
                  {(["lunch", "seal", "dinner", "primer"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPickSlot(s)}
                      className={`h-11 px-2 rounded-lg text-xs font-semibold transition-colors ${
                        pickSlot === s
                          ? "bg-[var(--surface-2)] border border-[var(--border-accent)] text-[var(--sys-accent)]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {SLOT_LABELS[s]}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={pickQuery}
                    onChange={(e) => setPickQuery(e.target.value)}
                    placeholder="Search saved or preset dishes..."
                    className="w-full h-11 pl-9 pr-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                  />
                </div>

                <div className="max-h-52 overflow-y-auto space-y-1.5">
                  {(pickQuery.trim() ? addableOptions : addableOptions.slice(0, 20)).map(
                    (opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleAddPlannedItem(opt)}
                        className="w-full min-h-[44px] p-2.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] flex items-center justify-between gap-2 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {opt.label}
                          </p>
                          <p className="text-[10px] text-[var(--text-muted)] truncate">
                            {opt.spot}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)] shrink-0">
                          {opt.proteinG}g P · {opt.kcal} kcal
                          {opt.fatG !== undefined ? ` · ${opt.fatG}F` : ""}
                        </span>
                      </button>
                    )
                  )}
                </div>

                {/* Stacked Custom Dish Form w/ Fat (g) & 44px Controls */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!customTitle.trim() || !customKcal) return;
                    handleAddPlannedItem({
                      label: customTitle.trim(),
                      kcal: Number(customKcal) || 0,
                      proteinG: Number(customProtein) || 0,
                      ...(customFat.trim() !== "" ? { fatG: Number(customFat) || 0 } : {}),
                    });
                  }}
                  className="pt-3 border-t border-[var(--border-subtle)] space-y-2"
                >
                  <input
                    type="text"
                    placeholder="Custom dish title"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="number"
                      placeholder="kcal"
                      value={customKcal}
                      onChange={(e) => setCustomKcal(e.target.value)}
                      className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                      required
                    />
                    <input
                      type="number"
                      placeholder="Protein (g)"
                      value={customProtein}
                      onChange={(e) => setCustomProtein(e.target.value)}
                      className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                    />
                    <input
                      type="number"
                      placeholder="Fat (g)"
                      value={customFat}
                      onChange={(e) => setCustomFat(e.target.value)}
                      className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full h-11 rounded-xl text-xs font-semibold"
                    style={{
                      background: "var(--sys-cta-bg, var(--sys-accent-2))",
                      color: "var(--sys-cta-fg, #ffffff)",
                    }}
                  >
                    Add Custom Meal to Plan
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
