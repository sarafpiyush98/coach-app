"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Utensils,
  Lock,
  Unlock,
  Plus,
  X,
  RotateCcw,
  AlertTriangle,
  Droplets,
  Sparkles,
  Check,
  ShieldAlert,
  CalendarDays,
} from "lucide-react";
import { FoodTierLegend, tierBadgeStyle } from "@/components/fuel-sheet";
import {
  DEFAULT_HEBE_ORDER,
  FOOD_PRESETS,
  evaluateFoodViability,
  resolveHebeOrderPresets,
  type FoodPreset,
  type MealSlot,
} from "@/lib/catalog/foods";
import type { ContextId } from "@/lib/catalog/workouts";
import { getDailyTotals } from "@/lib/store/selectors";
import type {
  DayRecord,
  FoodLogEntry,
  FrequentFoodItem,
  HebeOrderPrefs,
  IntakeConfidence,
  SavedMealCombo,
} from "@/lib/store/types";
import { getSuggestedLateNightDateKey } from "@/lib/use-today-key";
import { haptic, playOmadSeal } from "@/lib/sounds";
import { emitVfx } from "@/lib/vfx-bus";

type DailyTotals = ReturnType<typeof getDailyTotals>;

export interface FuelCardProps {
  todayKey: string;
  fuelDateKey: string;
  day: DayRecord;
  totals: DailyTotals;
  context: ContextId;
  contextShortLabel: string;
  weeklyBankKcal: number;
  frequentFoods: FrequentFoodItem[];
  yesterdayFoodCount: number;
  onSelectFuelDateKey: (nextKey: string) => void;
  onOpenFuelModal: (slot?: MealSlot) => void;
  onOpenMealPlan?: () => void;
  onLogFoodPreset: (
    presetId: string,
    multiplier: number,
    slot?: MealSlot,
    dateKey?: string
  ) => void;
  onUpdateFoodMultiplier: (
    dateKey: string,
    entryId: string,
    nextMultiplier: number
  ) => void;
  onRemoveFood: (dateKey: string, entryId: string) => void;
  onRepeatYesterday: () => void;
  onToggleDinnerOut: (enabled: boolean, dateKey?: string) => void;
  onLockDinnerSkip: (dateKey?: string) => void;
  onRequestUnlockIntent: () => void;
  currentHour: number;
  savedCombos?: SavedMealCombo[];
  hebeOrder?: HebeOrderPrefs;
  onChangeHebeOrder?: (next: HebeOrderPrefs) => void;
  onLogHebeOrder?: (prefs: HebeOrderPrefs, dateKey: string) => void;
  onPartyPreGame?: (
    bowlId: "hebe_paprika_chicken_bowl" | "hebe_garlic_chicken_bowl",
    dateKey: string
  ) => void;
  yesterdayKey?: string;
  yesterdayKcal?: number;
  yesterdayNeedsCloseout?: boolean;
  onQuickCloseYesterday?: (
    action: "high_p" | "party" | "open_sheet" | "all_logged"
  ) => void;
  hasLiftedToday?: boolean;
  isRestDay?: boolean;
  onLogQuickBucket?: (
    label: string,
    kcal: number,
    proteinG: number,
    fatG: number,
    slot?: MealSlot,
    dateKey?: string
  ) => void;
  onSaveTodayCombo?: (label: string, entries: FoodLogEntry[]) => void;
  onLogSavedCombo?: (comboId: string, slot?: MealSlot, dateKey?: string) => void;
  onSetIntakeConfidence?: (dateKey: string, status: IntakeConfidence) => void;
}

const NEXT_MULT: Record<number, number> = {
  0.5: 1,
  1: 1.5,
  1.5: 2,
  2: 0.5,
};

function inferNextSlot(foods: FoodLogEntry[], hour: number): MealSlot {
  const used = new Set(foods.map((f) => f.slot));
  if (!used.has("lunch") && hour < 16) return "lunch";
  if (!used.has("seal") && hour < 20) return "seal";
  if (!used.has("dinner")) return "dinner";
  return "seal";
}

function HoldProgressButton({
  durationMs,
  label,
  subLabel,
  icon,
  disabled = false,
  tone = "indigo",
  onComplete,
}: {
  durationMs: number;
  label: string;
  subLabel: string;
  icon: React.ReactNode;
  disabled?: boolean;
  tone?: "indigo" | "amber";
  onComplete: () => void;
}) {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedRef = useRef(false);

  const cancelHold = () => {
    setHolding(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const beginHold = () => {
    if (disabled || holding) return;
    completedRef.current = false;
    setHolding(true);
    haptic("tap");
    timerRef.current = setTimeout(() => {
      completedRef.current = true;
      setHolding(false);
      timerRef.current = null;
      onComplete();
    }, durationMs);
  };

  const endHold = () => {
    if (!completedRef.current) {
      cancelHold();
    }
  };

  const fillBg =
    tone === "amber"
      ? "linear-gradient(90deg, rgba(245, 158, 11, 0.45), rgba(251, 191, 36, 0.55))"
      : "linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.45), rgba(var(--sys-rgb), 0.45))";

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={beginHold}
      onPointerUp={endHold}
      onPointerLeave={endHold}
      onPointerCancel={endHold}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          beginHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          endHold();
        }
      }}
      className={`relative flex min-h-[44px] w-full items-center justify-between gap-2 overflow-hidden rounded-xl border px-3 py-2 text-left transition select-none ${
        disabled
          ? "cursor-not-allowed border-white/10 bg-white/[0.03] opacity-55"
          : tone === "amber"
            ? "border-amber-400/45 bg-amber-500/12 text-amber-100"
            : "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] text-[var(--text-1)]"
      }`}
    >
      <div
        className="pointer-events-none absolute inset-0 origin-left will-change-transform"
        style={{
          background: fillBg,
          transform: holding ? "scaleX(1)" : "scaleX(0)",
          transitionProperty: "transform",
          transitionDuration: holding ? `${durationMs}ms` : "120ms",
          transitionTimingFunction: "linear",
        }}
      />
      <span className="relative z-10 flex items-center gap-2 font-mono text-[11px] font-bold tracking-wider uppercase">
        {icon}
        {holding ? "KEEP HOLDING..." : label}
      </span>
      <span className="relative z-10 font-mono text-[10px] opacity-85">
        {subLabel}
      </span>
    </button>
  );
}

const FUEL_BUCKETS: Array<{
  id: string;
  short: string;
  label: string;
  kcal: number;
  proteinG: number;
  fatG: number;
  slot?: MealSlot;
}> = [
  { id: "b_snack", short: "Snack", label: "Light Snack (~250)", kcal: 250, proteinG: 6, fatG: 10 },
  { id: "b_clean", short: "Clean Plate", label: "Clean Plate (~600)", kcal: 600, proteinG: 45, fatG: 20 },
  { id: "b_outing", short: "High-P Out", label: "High-P Outing (~800)", kcal: 800, proteinG: 55, fatG: 32, slot: "dinner" },
  { id: "b_prot", short: "Protein", label: "Protein Hit (~180)", kcal: 180, proteinG: 35, fatG: 3, slot: "seal" },
];

const PARTY_QUICK_ITEMS: Array<{
  id: string;
  short: string;
  kcal: number;
  proteinG: number;
  presetId?: string;
  fatG?: number;
}> = [
  { id: "p_tikka", short: "Tikka 6pc", kcal: 320, proteinG: 44, presetId: "chicken_tikka_6" },
  { id: "p_salad", short: "Leon's Salad", kcal: 345, proteinG: 28, presetId: "leons_southwest_salad" },
  { id: "p_wings", short: "Leon's 4 Wings", kcal: 317, proteinG: 28, presetId: "leons_peri_wings_4" },
  { id: "p_whisky", short: "Whisky Peg", kcal: 140, proteinG: 0, presetId: "whisky_peg" },
  { id: "p_beer", short: "Beer Pint", kcal: 155, proteinG: 1, presetId: "beer_pint" },
  { id: "p_plate", short: "Party Plate", kcal: 650, proteinG: 35, fatG: 26 },
];

export function FuelCard({
  todayKey,
  fuelDateKey,
  day,
  totals,
  context,
  contextShortLabel,
  weeklyBankKcal,
  frequentFoods,
  yesterdayFoodCount,
  onSelectFuelDateKey,
  onOpenFuelModal,
  onOpenMealPlan,
  onLogFoodPreset,
  onUpdateFoodMultiplier,
  onRemoveFood,
  onRepeatYesterday,
  onToggleDinnerOut,
  onLockDinnerSkip,
  onRequestUnlockIntent,
  currentHour,
  savedCombos = [],
  hebeOrder = DEFAULT_HEBE_ORDER,
  onChangeHebeOrder,
  onLogHebeOrder,
  onPartyPreGame,
  yesterdayKey,
  yesterdayKcal = 0,
  yesterdayNeedsCloseout = false,
  onQuickCloseYesterday,
  hasLiftedToday = false,
  isRestDay = false,
  onLogQuickBucket,
  onSaveTodayCombo,
  onLogSavedCombo,
  onSetIntakeConfidence,
}: FuelCardProps) {
  const [sealBlockedMsg, setSealBlockedMsg] = useState<string | null>(null);
  const [comboSavedNotice, setComboSavedNotice] = useState<string | null>(null);

  const lateNightInfo = useMemo(() => getSuggestedLateNightDateKey(), []);
  const isViewingPriorNight = fuelDateKey !== todayKey;
  const isWindowSealed = Boolean(day.dinnerSkipped || day.flexWindowSealed);
  const nextSlot = inferNextSlot(day.foods ?? [], currentHour);
  const hebePreview = useMemo(() => resolveHebeOrderPresets(hebeOrder), [hebeOrder]);

  const hasHighSodiumTodayOrYday = Boolean(
    day.highSodiumRaidDate === fuelDateKey ||
      (day.foods ?? []).some((f) => f.isAbsRaid)
  );
  const showAbsWaterGate = hasHighSodiumTodayOrYday && currentHour < 19;

  const isOverKcal = totals.kcal > totals.targetKcal + 150;
  const isLowFat = totals.fatG < 50 && totals.kcal >= 800;
  const isUnderCrashFloor =
    totals.kcal > 0 && totals.kcal < totals.crashFloorKcal;
  const showEveningFloors = currentHour >= 18 || Boolean(sealBlockedMsg);
  const fuelAmberWarning =
    showEveningFloors && !isOverKcal && (isLowFat || isUnderCrashFloor);

  const kcalRatio = Math.max(
    0,
    Math.min(1, totals.kcal / Math.max(1, totals.targetKcal))
  );

  // Build whole-food-first context & time-aware quick chips
  const quickPresets = useMemo<FoodPreset[]>(() => {
    const preferredIds =
      context === "hsr_office"
        ? ["hebe_addon_chicken", "eggs_4_whole", "skyr_200g", "whey_1_5x"]
        : [
            "home_chicken_gravy_350g",
            "leons_southwest_salad",
            "leons_peri_wings_4",
            "eggs_4_whole",
          ];
    const found = preferredIds
      .map((id) => FOOD_PRESETS.find((p) => p.id === id))
      .filter((p): p is FoodPreset => Boolean(p));
    if (found.length > 0) return found;
    return FOOD_PRESETS.slice(0, 4);
  }, [context]);

  const showCloseoutPrompt = Boolean(
    onSetIntakeConfidence &&
      !isWindowSealed &&
      !day.intakeConfidence &&
      totals.kcal < totals.crashFloorKcal &&
      (currentHour >= 20 || isViewingPriorNight)
  );

  const nonRaidFoods = useMemo(
    () => (day.foods ?? []).filter((f) => !f.isAbsRaid && (f.kcal > 0 || f.proteinG > 0)),
    [day.foods]
  );
  const hasMatchingSavedCombo = useMemo(() => {
    if (nonRaidFoods.length < 2) return true;
    return savedCombos.some(
      (c) =>
        c.totalKcal === nonRaidFoods.reduce((s, f) => s + f.kcal, 0) &&
        c.items.length === nonRaidFoods.length
    );
  }, [nonRaidFoods, savedCombos]);

  const sealedDisplayTime = useMemo(() => {
    const iso = day.flexWindowSealed ? day.flexSealedAtIso : day.omadSealedAtIso;
    if (!iso) return null;
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return null;
    }
  }, [day.flexWindowSealed, day.flexSealedAtIso, day.omadSealedAtIso]);

  const handleSealAttempt = () => {
    if (totals.kcal < totals.crashFloorKcal || totals.fatG < 50) {
      haptic("tap");
      setSealBlockedMsg(
        `Seal blocked: Hit ${totals.crashFloorKcal} kcal & 50g Fat floor first (${totals.kcal} kcal, ${Math.round(totals.fatG)}g F).`
      );
      return;
    }
    setSealBlockedMsg(null);
    haptic("victory");
    playOmadSeal();
    emitVfx({ kind: "omad_seal", tone: day.dinnerOutMode ? "violet" : "cyan", intensity: 0.7 });
    onLockDinnerSkip(fuelDateKey);
  };

  return (
    <section
      id="fuel-card"
      data-testid="fuel-card"
      className="sys-panel rounded-2xl p-3 space-y-2.5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Utensils className="h-4 w-4 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-[14px] font-extrabold tracking-tight text-[var(--text-1)]">
                FUEL &amp; WINDOW
              </h3>
              <span className="pointer-events-none rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
                {contextShortLabel}
              </span>
            </div>
            <div className="font-mono text-[10px] text-[var(--text-3)]">
              {totals.kcal.toLocaleString()} /{" "}
              {totals.targetKcal.toLocaleString()} kcal · {totals.proteinG}g P ·{" "}
              {Math.round(totals.fatG)}g F · {Math.round(totals.carbsG)}g C
            </div>
          </div>
        </div>

        {/* Actions: Meal Plan + OMAD | Party / Outing Pill Toggle */}
        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenMealPlan && (
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onOpenMealPlan();
              }}
              className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-white/12 bg-white/[0.03] px-2 py-1.5 font-mono text-[10px] font-bold uppercase text-[var(--text-2)] transition hover:border-white/25"
            >
              <CalendarDays className="h-3.5 w-3.5 text-[var(--sys-accent-text,var(--sys-accent))]" />
              Plan
            </button>
          )}
          <div className="flex items-center rounded-xl border border-white/12 bg-white/[0.03] p-0.5">
            <button
              type="button"
              onClick={() => {
                if (day.dinnerOutMode) {
                  haptic("tap");
                  onToggleDinnerOut(false, fuelDateKey);
                }
              }}
              className={`min-h-[40px] rounded-lg px-2 font-mono text-[10px] font-bold uppercase transition ${
                !day.dinnerOutMode
                  ? "bg-[rgba(var(--sys-rgb),0.22)] text-[var(--text-1)]"
                  : "text-[var(--text-3)] hover:text-[var(--text-1)]"
              }`}
            >
              OMAD
            </button>
            <button
              type="button"
              onClick={() => {
                if (!day.dinnerOutMode) {
                  haptic("tap");
                  onToggleDinnerOut(true, fuelDateKey);
                }
              }}
              className={`min-h-[40px] rounded-lg px-2 font-mono text-[10px] font-bold uppercase transition ${
                day.dinnerOutMode
                  ? "bg-amber-500/25 text-amber-100"
                  : "text-[var(--text-3)] hover:text-[var(--text-1)]"
              }`}
            >
              Party / Out
            </button>
          </div>
        </div>
      </div>

      {/* Next-Morning "Yesterday Open?" 5s Capture Strip */}
      {!isViewingPriorNight &&
        yesterdayNeedsCloseout &&
        yesterdayKey &&
        onQuickCloseYesterday && (
          <div className="space-y-1.5 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.09)] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold text-[var(--text-1)]">
                [SYSTEM] Yesterday ({yesterdayKey}){" "}
                {yesterdayKcal > 0 ? `${yesterdayKcal} kcal logged` : "unlogged"} - capture in 5s?
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onQuickCloseYesterday("high_p");
                }}
                className="min-h-[38px] rounded-lg border border-white/15 bg-white/[0.06] px-2.5 font-mono text-[10px] font-bold text-[var(--text-1)]"
              >
                + High-P Out (~800/55P)
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onQuickCloseYesterday("party");
                }}
                className="min-h-[38px] rounded-lg border border-amber-400/35 bg-amber-500/14 px-2.5 font-mono text-[10px] font-bold text-amber-100"
              >
                + Party Night (~1100/45P)
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onQuickCloseYesterday("open_sheet");
                }}
                className="min-h-[38px] rounded-lg border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-2.5 font-mono text-[10px] font-bold text-[var(--text-1)]"
              >
                Type / Voice
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onQuickCloseYesterday("all_logged");
                }}
                className="min-h-[38px] rounded-lg border border-emerald-400/35 bg-emerald-500/14 px-2.5 font-mono text-[10px] font-bold text-emerald-200"
              >
                All Logged
              </button>
            </div>
          </div>
        )}

      {/* 00:00-03:59 Late Night Attribution Banner + 1-Tap Switch to Today */}
      {(lateNightInfo.isLateNightGrace || isViewingPriorNight) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] px-2.5 py-1.5">
          <span className="font-mono text-[10px] text-[var(--text-1)]">
            {isViewingPriorNight
              ? `Late-Night Grace: Logging into ${fuelDateKey}`
              : `00:00-03:59 window active (${todayKey})`}
          </span>
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              onSelectFuelDateKey(
                isViewingPriorNight ? todayKey : lateNightInfo.suggestedKey
              );
            }}
            className="min-h-[44px] rounded-lg border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] px-2.5 font-mono text-[10px] font-bold uppercase text-[var(--text-1)]"
          >
            {isViewingPriorNight ? "Switch to Today" : "Log to Prior Night"}
          </button>
        </div>
      )}

      {/* AB's <19:00 IST Water Gate Reminder */}
      {showAbsWaterGate && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-2.5 py-2 text-[11px] text-amber-100">
          <Droplets className="h-4 w-4 shrink-0 text-amber-300" />
          <span>
            High-Sodium Water Gate (&lt;19:00 IST): Front-load H2O + Salt/ORS
            before 7 PM so morning EMA stays clean.
          </span>
        </div>
      )}

      {/* Day Budget Bar + No Crash-Cut Bank Pill */}
      <div className="space-y-1.5">
        <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
            style={{
              transform: `scaleX(${kcalRatio})`,
              background: isOverKcal
                ? "var(--danger, #f43f5e)"
                : fuelAmberWarning
                  ? "var(--warning, #f59e0b)"
                  : "var(--sys-accent-text, var(--sys-accent))",
            }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
          <span className="pointer-events-none inline-flex items-center gap-1 text-[var(--text-3)]">
            {fuelAmberWarning && (
              <AlertTriangle className="h-3 w-3 text-amber-300" />
            )}
            Crash Floor: {totals.crashFloorKcal} kcal (Fat &gt;=50g)
          </span>
          <span
            className={`pointer-events-none rounded border px-1.5 py-0.5 text-[9px] font-bold ${
              weeklyBankKcal >= 0
                ? "border-emerald-400/35 bg-emerald-500/12 text-emerald-200"
                : "border-amber-400/35 bg-amber-500/12 text-amber-200"
            }`}
          >
            Bank: {weeklyBankKcal >= 0 ? "+" : ""}
            {Math.round(weeklyBankKcal)} kcal - No crash-cut
          </span>
        </div>
        {(hasLiftedToday || isRestDay) && (
          <p className="font-mono text-[10px] text-[var(--text-3)]">
            {hasLiftedToday && totals.proteinG < 140
              ? "Lift Day cue: clear 150g+ P via extra chicken, eggs, Skyr, or optional whey."
              : isRestDay
                ? "Rest Day cue: normal Hebe's or home protein + veggies banks ~300 kcal for outings."
                : "Lift Day cue: protein topped up - carbs support recovery & next bench push."}
          </p>
        )}
      </div>

      {/* Party / Outing Flex Budget Banner + 1-Tap Party Quick Strip */}
      {day.dinnerOutMode && !isWindowSealed && (
        <div className="space-y-2 rounded-xl border border-amber-400/35 bg-amber-500/10 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
            <span className="font-bold uppercase text-amber-200">
              Party / Outing Flex Active
            </span>
            <span className="text-amber-100 tabular-nums">
              Tonight Left: {Math.max(0, totals.targetKcal - totals.kcal)} kcal (
              {weeklyBankKcal >= 0 ? `+${Math.round(weeklyBankKcal)}` : Math.round(weeklyBankKcal)} Bank)
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PARTY_QUICK_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  haptic("tap");
                  if (item.presetId) {
                    onLogFoodPreset(item.presetId, 1, "dinner", fuelDateKey);
                  } else if (onLogQuickBucket) {
                    onLogQuickBucket(
                      "Party / Outing Plate (~650)",
                      item.kcal,
                      item.proteinG,
                      item.fatG ?? 26,
                      "dinner",
                      fuelDateKey
                    );
                  }
                }}
                className="min-h-[36px] rounded-lg border border-amber-300/30 bg-black/25 px-2 font-mono text-[10px] font-semibold text-[var(--text-1)] hover:border-amber-300/60"
              >
                + {item.short} ({item.kcal}{item.proteinG > 0 ? `/${item.proteinG}P` : ""})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 1-Tap "My Hebe's Order" Card (HSR Office Context) */}
      {context === "hsr_office" && onChangeHebeOrder && onLogHebeOrder && (
        <div className="space-y-2 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--sys-accent-text,var(--sys-accent))]">
              My Hebe&apos;s Order (HSR)
            </span>
            <span className="font-mono text-[10px] text-[var(--text-3)] tabular-nums">
              {hebePreview.kcal} kcal · {hebePreview.proteinG}P · {hebePreview.fatG}F
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "hebe_paprika_chicken_bowl", label: "Paprika Bowl" },
                { id: "hebe_garlic_chicken_bowl", label: "Garlic Bowl" },
                { id: "none", label: "No Bowl" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  haptic("tap");
                  onChangeHebeOrder({ ...hebeOrder, bowlId: opt.id });
                }}
                className={`min-h-[34px] rounded-lg border px-2 font-mono text-[10px] font-bold ${
                  hebeOrder.bowlId === opt.id
                    ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.22)] text-[var(--text-1)]"
                    : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
                }`}
              >
                {opt.label}
              </button>
            ))}

            {([0, 1, 2] as const).map((qty) => (
              <button
                key={`xc-${qty}`}
                type="button"
                onClick={() => {
                  haptic("tap");
                  onChangeHebeOrder({ ...hebeOrder, extraChickenQty: qty });
                }}
                className={`min-h-[34px] rounded-lg border px-2 font-mono text-[10px] font-bold ${
                  hebeOrder.extraChickenQty === qty
                    ? "border-emerald-400/50 bg-emerald-500/18 text-emerald-100"
                    : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
                }`}
              >
                {qty}x Chkn
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "omelette", label: "Chkn Omelette" },
                { id: "salsa", label: "Salsa Egg" },
                { id: "none", label: "No Egg" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  haptic("tap");
                  onChangeHebeOrder({ ...hebeOrder, eggSide: opt.id });
                }}
                className={`min-h-[34px] rounded-lg border px-2 font-mono text-[10px] font-bold ${
                  hebeOrder.eggSide === opt.id
                    ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.22)] text-[var(--text-1)]"
                    : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
                }`}
              >
                {opt.label}
              </button>
            ))}

            {hebeOrder.eggSide !== "none" && (
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onChangeHebeOrder({ ...hebeOrder, holdBread: !hebeOrder.holdBread });
                }}
                className={`min-h-[34px] rounded-lg border px-2 font-mono text-[10px] font-bold ${
                  hebeOrder.holdBread
                    ? "border-amber-400/50 bg-amber-500/18 text-amber-100"
                    : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
                }`}
              >
                {hebeOrder.holdBread ? "No Bread ON" : "Hold Bread"}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onChangeHebeOrder({ ...hebeOrder, withShake: !hebeOrder.withShake });
              }}
              className={`min-h-[34px] rounded-lg border px-2 font-mono text-[10px] font-bold ${
                hebeOrder.withShake
                  ? "border-violet-400/50 bg-violet-500/18 text-violet-100"
                  : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
              }`}
            >
              {hebeOrder.withShake ? "+Almond Shake (0 Sugar)" : "+Treat Shake"}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={hebePreview.presets.length === 0}
              onClick={() => {
                haptic("tap");
                onLogHebeOrder(hebeOrder, fuelDateKey);
              }}
              className="flex min-h-[42px] flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-bold disabled:opacity-40"
              style={{
                background: "var(--sys-cta-bg, var(--sys-accent-2))",
                borderColor: "rgba(var(--sys-rgb), 0.5)",
                color: "var(--sys-cta-fg, #ffffff)",
              }}
            >
              <span>Log Usual Hebe&apos;s</span>
              <span className="tabular-nums">
                {hebePreview.kcal} · {hebePreview.proteinG}P
              </span>
            </button>
            {onPartyPreGame && (
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  const preBowl =
                    hebeOrder.bowlId === "hebe_garlic_chicken_bowl"
                      ? "hebe_garlic_chicken_bowl"
                      : "hebe_paprika_chicken_bowl";
                  onPartyPreGame(preBowl, fuelDateKey);
                }}
                className="min-h-[42px] shrink-0 rounded-xl border border-amber-400/40 bg-amber-500/14 px-2.5 font-mono text-[10px] font-bold text-amber-100"
              >
                Party Pre-Game
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quick Actions Row (+ Next Meal & Repeat Yesterday) */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenFuelModal(nextSlot);
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-[11px] font-bold tracking-wider uppercase transition"
          style={{
            background:
              "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.9), rgba(var(--sys-rgb), 0.85)))",
            color: "var(--sys-cta-fg, #ffffff)",
            borderColor: "rgba(var(--sys-rgb), 0.5)",
          }}
        >
          <Plus className="h-4 w-4 shrink-0" />
          Next {nextSlot}
        </button>

        <button
          type="button"
          disabled={yesterdayFoodCount === 0}
          onClick={() => {
            haptic("tap");
            onRepeatYesterday();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 font-mono text-[11px] font-bold tracking-wider uppercase text-[var(--text-2)] transition hover:border-white/25 disabled:opacity-45"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
          Repeat Yesterday ({yesterdayFoodCount})
        </button>
      </div>

      {/* 1-Tap Rough Buckets (Zero-Arithmetic Logging) */}
      {onLogQuickBucket && (
        <div className="grid grid-cols-4 gap-1.5">
          {FUEL_BUCKETS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => {
                haptic("tap");
                onLogQuickBucket(
                  b.label,
                  b.kcal,
                  b.proteinG,
                  b.fatG,
                  b.slot ?? nextSlot,
                  fuelDateKey
                );
              }}
              className="flex min-h-[42px] flex-col items-center justify-center rounded-xl border border-white/12 bg-white/[0.03] px-1.5 py-1 text-center transition hover:border-[var(--border-accent)] active:scale-[0.98]"
            >
              <span className="text-[11px] font-bold text-[var(--text-1)] leading-tight">
                {b.short}
              </span>
              <span className="font-mono text-[9px] text-[var(--text-3)] tabular-nums">
                {b.kcal} · {b.proteinG}P
              </span>
            </button>
          ))}
        </div>
      )}

      {/* 1-Tap Saved Combos */}
      {savedCombos.length > 0 && onLogSavedCombo && (
        <div className="flex flex-wrap gap-1.5">
          {savedCombos.slice(0, 3).map((combo) => (
            <button
              key={combo.id}
              type="button"
              onClick={() => {
                haptic("tap");
                onLogSavedCombo(combo.id, nextSlot, fuelDateKey);
              }}
              className="flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.12)] px-2.5 py-1 text-left transition hover:border-[var(--sys-accent)]"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
              <span className="max-w-[140px] truncate text-[11px] font-bold text-[var(--text-1)]">
                {combo.label}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-2)] tabular-nums">
                {combo.totalKcal} · {combo.totalProteinG}P
              </span>
            </button>
          ))}
        </div>
      )}

      {/* 2-Sec Evening / Prior-Night Closeout Strip */}
      {showCloseoutPrompt && onSetIntakeConfidence && (
        <div className="space-y-1.5 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--text-1)]">
              Anything else eaten {isViewingPriorNight ? "that day" : "tonight"}?
            </span>
            <span className="font-mono text-[10px] text-[var(--text-3)] tabular-nums">
              {totals.kcal} kcal logged
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onSetIntakeConfidence(fuelDateKey, "complete");
              }}
              className="min-h-[36px] rounded-lg border border-emerald-400/40 bg-emerald-500/14 px-2.5 font-mono text-[10px] font-bold text-emerald-200"
            >
              Nothing else
            </button>
            {onLogQuickBucket && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onLogQuickBucket("High-P Outing (~800)", 800, 55, 32, "dinner", fuelDateKey);
                    onSetIntakeConfidence(fuelDateKey, "estimated");
                  }}
                  className="min-h-[36px] rounded-lg border border-white/15 bg-white/[0.04] px-2.5 font-mono text-[10px] font-bold text-[var(--text-1)]"
                >
                  + High-P Outing ~800
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onLogQuickBucket("Closeout Snack (~250)", 250, 6, 10, "dinner", fuelDateKey);
                    onSetIntakeConfidence(fuelDateKey, "estimated");
                  }}
                  className="min-h-[36px] rounded-lg border border-white/15 bg-white/[0.04] px-2.5 font-mono text-[10px] font-bold text-[var(--text-1)]"
                >
                  + Snack ~250
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onSetIntakeConfidence(fuelDateKey, "unlogged");
              }}
              className="min-h-[36px] rounded-lg border border-white/12 bg-white/[0.03] px-2.5 font-mono text-[10px] font-semibold text-[var(--text-3)]"
            >
              Unlogged day
            </button>
          </div>
        </div>
      )}

      {/* Food Tier Legend + Quick-Log Chips (HSR / Staple Foods / Recent Repeats) */}
      <FoodTierLegend compact />
      <div className="flex flex-wrap gap-2">
        {quickPresets.map((p) => {
          const tier = evaluateFoodViability(p.kcal, p.proteinG, p.tags).tier;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                haptic("tap");
                onLogFoodPreset(p.id, 1, nextSlot, fuelDateKey);
              }}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.03] px-2.5 py-1.5 text-left transition hover:border-white/25"
            >
              <span
                className={`pointer-events-none rounded px-1 py-0.5 font-mono text-[9px] font-bold ${tierBadgeStyle(
                  tier
                )}`}
              >
                {tier}
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-1)]">
                {p.shortLabel}
              </span>
              <span className="font-mono text-[10px] text-[var(--text-3)]">
                {p.proteinG}P
              </span>
            </button>
          );
        })}
        {frequentFoods.slice(0, 2).map((fq) =>
          fq.presetId ? (
            <button
              key={`fq-${fq.key}`}
              type="button"
              onClick={() => {
                haptic("tap");
                onLogFoodPreset(fq.presetId!, 1, nextSlot, fuelDateKey);
              }}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.1)] px-2.5 py-1.5 text-left transition hover:border-[var(--sys-accent)]"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
              <span className="max-w-[140px] truncate text-[11px] font-semibold text-[var(--text-1)]">
                {fq.label}
              </span>
            </button>
          ) : null
        )}
      </div>

      {/* Two-Stage Seal (520ms) OR Sealed + 1.2s Hold-to-Unlock */}
      {isWindowSealed ? (
        <div className="space-y-2 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] p-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-1)]">
            <span className="flex items-center gap-1.5 font-mono font-bold uppercase">
              <Check className="h-4 w-4 text-emerald-300" />
              {day.flexWindowSealed ? "2-MEAL WINDOW SEALED" : "OMAD SEALED"}{" "}
              {sealedDisplayTime ? `AT ${sealedDisplayTime}` : ""}
            </span>
            <span className="pointer-events-none font-mono text-[10px] text-emerald-300">
              +Armor Break Active
            </span>
          </div>
          <HoldProgressButton
            durationMs={1200}
            tone="amber"
            icon={<Unlock className="h-4 w-4 shrink-0" />}
            label="Hold 1.2s to Unlock Window"
            subLabel="3-choice intent"
            onComplete={onRequestUnlockIntent}
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          <HoldProgressButton
            durationMs={520}
            tone="indigo"
            icon={<Lock className="h-4 w-4 shrink-0" />}
            label="Hold 0.5s to Seal Fuel Window"
            subLabel={
              day.dinnerOutMode ? "Locks 2-Meal Flex + 30 XP" : "Locks OMAD Armor Break"
            }
            onComplete={handleSealAttempt}
          />
          {sealBlockedMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/45 bg-amber-500/14 px-2.5 py-2 text-[11px] text-amber-100">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>{sealBlockedMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Logged Food Rows (2-Line Rows with 44x44 Controls & gap-2) */}
      {(day.foods ?? []).length > 0 && (
        <div className="space-y-2 border-t border-white/10 pt-2.5">
          {(day.foods ?? []).map((entry) => {
            const mult = entry.multiplier ?? 1;
            const nextM = NEXT_MULT[mult] ?? 1;
            return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-2.5 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="pointer-events-none shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
                      {entry.slot}
                    </span>
                    <span className="truncate text-[12px] font-semibold text-[var(--text-1)]">
                      {entry.label}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-[var(--text-3)]">
                    {entry.kcal} kcal · {entry.proteinG}g P ·{" "}
                    {Math.round(entry.fatG ?? 0)}g F ·{" "}
                    {Math.round(entry.carbsG ?? 0)}g C
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      onUpdateFoodMultiplier(fuelDateKey, entry.id, nextM);
                    }}
                    className="min-h-[44px] min-w-[44px] rounded-lg border border-white/12 bg-white/[0.04] px-2 font-mono text-[11px] font-bold text-[var(--text-2)] hover:border-white/25"
                    aria-label={`Change multiplier for ${entry.label}`}
                  >
                    {mult}x
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      onRemoveFood(fuelDateKey, entry.id);
                    }}
                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-[var(--text-3)] hover:border-rose-400/45 hover:text-rose-200"
                    aria-label={`Remove ${entry.label}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
          {onSaveTodayCombo && nonRaidFoods.length >= 2 && !hasMatchingSavedCombo && (
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                const firstSpot = nonRaidFoods[0]?.spot?.split(",")[0]?.trim();
                const defaultName = firstSpot
                  ? `${firstSpot} Combo`
                  : `Usual ${nonRaidFoods.length}-Item Plate`;
                onSaveTodayCombo(defaultName, nonRaidFoods);
                setComboSavedNotice(`Saved "${defaultName}" as 1-tap combo`);
                setTimeout(() => setComboSavedNotice(null), 2600);
              }}
              className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.08)] px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-[var(--sys-accent-text,var(--sys-accent))] transition hover:bg-[rgba(var(--sys-rgb),0.14)]"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              Save Today&apos;s Plate as 1-Tap Combo ({nonRaidFoods.length} items)
            </button>
          )}
          {comboSavedNotice && (
            <p className="text-center font-mono text-[10px] text-emerald-300">
              {comboSavedNotice}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
