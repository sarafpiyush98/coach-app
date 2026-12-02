"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bluetooth,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Droplets,
  Lock,
  Moon,
  Pill,
  Plus,
  Scale,
  Shield,
  Sparkles,
  Timer,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { CombatSheet, formatRestDuration } from "@/components/combat-sheet";
import { DailyQuestModal } from "@/components/daily-quest-modal";
import { FuelSheet, tierBadgeStyle } from "@/components/fuel-sheet";
import { MealPlanSheet } from "@/components/meal-plan-sheet";
import { MuteToggle } from "@/components/mute-toggle";
import { ReadingSheet } from "@/components/reading-sheet";
import { WeightTrendChart } from "@/components/weight-trend-chart";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";
import { canUseWebBluetooth, readBleScaleWeight } from "@/lib/ble-scale";
import {
  ARENAS,
  computeNutritionCoachAdvice,
  CONTEXT_LIST,
  CONTEXTS,
  DEFAULT_WEEKLY_MEAL_PLAN,
  evaluateFoodViability,
  FOOD_PRESETS,
  getPrescribedWorkout,
  getPresetsForContext,
  getTodayWeekdayKey,
  MESOCYCLE_BLOCKS,
  normalizeGateRankInput,
  SPLITS,
  type ArenaId,
  type ContextId,
  type GateRankId,
  type PlannedMealItem,
  type SplitId,
} from "@/lib/monarch-catalog";
import {
  computeDailyQuestStatus,
  computeDeloadAdvisory,
  computeMovementStepEquiv,
  computeReadingStreak,
  computeStreakAndCombo,
  computeWeeklyAvgKcal,
  computeWeeklyCalorieBank,
  computeWeeklyTraining,
  computeWorkoutClock,
  createEmptyDay,
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  getAmbientShadow,
  getDailyReadingPages,
  getDailyTotals,
  getLastWorkoutEffort,
  isBellionUnlocked,
  levelFromMonarchXp,
  MOVEMENT_PRESETS,
  useMonarchStore,
  type DailyQuestId,
  type MovementKind,
} from "@/lib/monarch-store";
import { useTodayKey } from "@/lib/use-today-key";
import { DEFAULT_EMA_ALPHA, recomputeWeightTrend, shiftDateKey } from "@/lib/weight-engine";
import {
  haptic,
  playDailyQuestOpen,
  playLevelUp,
  playQuestComplete,
  playShadowArise,
  playSystemPing,
} from "@/lib/sounds";

function nowEpochMs(): number {
  return Date.now();
}

function formatSplitTitle(id: SplitId): string {
  if (id === "upper_a") return "Upper A";
  if (id === "lower_a") return "Lower A";
  if (id === "upper_b") return "Upper B";
  if (id === "lower_b") return "Lower B";
  if (id === "ul_combo_a") return "U+L A (Heavy)";
  if (id === "ul_combo_b") return "U+L B (Heavy)";
  if (id === "full_body_plus") return "Full Body +";
  return "Jog & Pool";
}

function formatArenaTitle(id: ArenaId): string {
  if (id === "cg_gym") return "CG Gym";
  if (id === "home_zero") return "Home";
  return "Hotel";
}

function DateTargetSwitcher({
  value,
  todayKey,
  yesterdayKey,
  canPickYesterday,
  ariaLabel,
  onChange,
}: {
  value: string;
  todayKey: string;
  yesterdayKey: string;
  canPickYesterday: boolean;
  ariaLabel: string;
  onChange: (dateKey: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange(todayKey)}
        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors ${
          value === todayKey
            ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd]"
            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        Today
      </button>
      <button
        type="button"
        disabled={!canPickYesterday}
        onClick={() => onChange(yesterdayKey)}
        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 ${
          value === yesterdayKey
            ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd]"
            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        Yesterday
      </button>
      <input
        type="date"
        aria-label={ariaLabel}
        min={EPOCH_START_DATE}
        max={todayKey}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v && v >= EPOCH_START_DATE && v <= todayKey) {
            onChange(v);
          }
        }}
        className="ml-auto h-7 px-2 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] focus:outline-none focus:border-[var(--border-accent)]"
      />
    </div>
  );
}

function SheetModal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--surface-1)] border-t sm:border border-[var(--border-accent)] p-5 pb-8 sm:pb-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">{title}</h3>
              <button
                onClick={onClose}
                className="h-8 w-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-white"
                aria-label={`Close ${title}`}
              >
                <X size={16} />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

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
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#8b5cf6]/45 via-[#3b6cf6]/45 to-[#8b5cf6]/65 transition-[width] ease-linear"
          style={{
            width: holding ? "100%" : "0%",
            transitionDuration: holding ? "520ms" : "120ms",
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

const noopSubscribe = () => () => {};

export default function CommandDeckPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const spawnFloat = useSystemFxStore((s) => s.spawnFloat);

  const hasHydrated = useMonarchStore((s) => s.hasHydrated);
  const webhookUrl = useMonarchStore((s) => s.webhookUrl);
  const syncWithLedger = useMonarchStore((s) => s.syncWithLedger);
  const maybeAutoDetectContext = useMonarchStore((s) => s.maybeAutoDetectContext);
  const setContext = useMonarchStore((s) => s.setContext);
  const clearSurvivalFloor = useMonarchStore((s) => s.clearSurvivalFloor);
  const logFoodPreset = useMonarchStore((s) => s.logFoodPreset);
  const lockDinnerSkip = useMonarchStore((s) => s.lockDinnerSkip);
  const claimDailyQuestSweep = useMonarchStore((s) => s.claimDailyQuestSweep);
  const dismissCoachBanner = useMonarchStore((s) => s.dismissCoachBanner);

  const [combatOpen, setCombatOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [fuelSheetOpen, setFuelSheetOpen] = useState(false);
  const [mealPlanOpen, setMealPlanOpen] = useState(false);
  const [readingSheetOpen, setReadingSheetOpen] = useState(false);
  const [readingSheetMode, setReadingSheetMode] = useState<"update" | "add">("update");
  const [stepsSheetOpen, setStepsSheetOpen] = useState(false);
  const [sleepSheetOpen, setSleepSheetOpen] = useState(false);
  const [contextSheetOpen, setContextSheetOpen] = useState(false);
  const [dailyQuestOpen, setDailyQuestOpen] = useState(false);
  const [dailyQuestMode, setDailyQuestMode] = useState<"briefing" | "complete">("briefing");
  const [weightEditorOpen, setWeightEditorOpen] = useState(false);
  const [draftWeight, setDraftWeight] = useState(EPOCH_BASELINE_KG);
  const [draftBf, setDraftBf] = useState("");
  const [draftBw, setDraftBw] = useState("");
  const [bleBusy, setBleBusy] = useState(false);
  const [blePendingConfirmKg, setBlePendingConfirmKg] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => nowEpochMs());
  const handledUrlRef = useRef(false);
  const autoOpenedQuestDayRef = useRef<string | null>(null);
  const autoClaimedSweepDayRef = useRef<string | null>(null);

  const bleReady = useSyncExternalStore(
    noopSubscribe,
    canUseWebBluetooth,
    () => false
  );

  const todayKey = useTodayKey();
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const canPickYesterday = yesterdayKey >= EPOCH_START_DATE;
  const [weightTargetDateKey, setWeightTargetDateKey] = useState<string>(todayKey);
  const [stepsTargetDateKey, setStepsTargetDateKey] = useState<string>(todayKey);
  const today = store.days[todayKey] ?? createEmptyDay(todayKey);
  const totals = getDailyTotals(today, store.kcalTarget, store.proteinTargetG);
  const weekly = useMemo(() => computeWeeklyTraining(store.days), [store.days]);
  const weeklyAvgKcal = useMemo(() => computeWeeklyAvgKcal(store.days), [store.days]);
  const calorieBank = useMemo(
    () => computeWeeklyCalorieBank(store.days, store.kcalTarget),
    [store.days, store.kcalTarget]
  );
  const deload = useMemo(
    () => computeDeloadAdvisory(store.days, store.lastDeloadDate),
    [store.days, store.lastDeloadDate]
  );
  const weightTrend = useMemo(
    () =>
      recomputeWeightTrend(
        store.days,
        EPOCH_BASELINE_KG,
        store.rawWeight,
        DEFAULT_EMA_ALPHA,
        todayKey
      ),
    [store.days, store.rawWeight, todayKey]
  );
  const directive = getAmbientShadow(store);
  const streakSummary = useMemo(() => computeStreakAndCombo(store.days), [store.days]);
  const bellionUnlocked = useMemo(() => isBellionUnlocked(store), [store]);
  const lvl = useMemo(
    () => levelFromMonarchXp(store.legacyXp + store.earnedXp),
    [store.legacyXp, store.earnedXp]
  );

  const books = store.books ?? [];
  const activeBook =
    books.find((b) => b.id === store.activeBookId) ??
    books.find((b) => b.status === "reading") ??
    books[0] ??
    null;
  const todayPages = getDailyReadingPages(today);
  const readingMin = store.readingMinPages || 5;
  const readingDone = todayPages >= readingMin;
  const readingStreak = useMemo(
    () => computeReadingStreak(store.days, readingMin),
    [store.days, readingMin]
  );
  const dailyQuest = useMemo(
    () => computeDailyQuestStatus(today, totals, readingMin, store.stepTarget || 12000),
    [today, totals, readingMin, store.stepTarget]
  );

  const todayWeekday = getTodayWeekdayKey();
  const weeklyPlan = store.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN;
  const todayPlan = weeklyPlan[todayWeekday];
  const dinnerOutMode = Boolean(
    today.dinnerOutMode ?? (todayPlan?.dinnerOut && !today.dinnerSkipped)
  );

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

  const mesocycleBlock = store.mesocycleBlock ?? "block_1";

  const activeResume = useMemo(() => {
    const sess = store.activeSession;
    if (!sess || sess.date !== todayKey) return null;
    const exercises = getPrescribedWorkout(sess.arena, sess.split, sess.gateRank, mesocycleBlock);
    const totalSets = exercises.reduce((acc, ex) => {
      const c = store.swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
      return acc + c;
    }, 0);
    const checkedSets = exercises.reduce((acc, ex) => {
      const c = store.swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
      const arr = sess.completedSets[ex.id] ?? [];
      return acc + arr.slice(0, c).filter(Boolean).length;
    }, 0);
    if (checkedSets === 0) return null;
    const sessClock = computeWorkoutClock(sess, nowMs);
    return {
      split: sess.split,
      arena: sess.arena,
      gateRank: normalizeGateRankInput(sess.gateRank as string),
      checkedSets,
      totalSets,
      lastSetAtMs: sess.lastSetAtMs,
      elapsedWorkoutSec: sessClock.elapsedWorkoutSec,
      elapsedRestSec: sessClock.elapsedRestSec,
      isPaused: sessClock.isPaused,
    };
  }, [store.activeSession, store.swappedExercises, mesocycleBlock, todayKey, nowMs]);

  useEffect(() => {
    if (!activeResume || activeResume.isPaused) return;
    const id = setInterval(() => setNowMs(nowEpochMs()), 1000);
    return () => clearInterval(id);
  }, [activeResume]);

  // Keep live OMAD fasting clock ticking every minute while sealed
  useEffect(() => {
    if (!today.dinnerSkipped || dinnerOutMode || activeResume) return;
    const id = setInterval(() => setNowMs(nowEpochMs()), 60_000);
    return () => clearInterval(id);
  }, [today.dinnerSkipped, dinnerOutMode, activeResume]);

  // Auto-pop [ ! QUEST INFO ] once per day after hydration (unless launched via shortcut)
  useEffect(() => {
    if (!hasHydrated || typeof window === "undefined") return;
    if (autoOpenedQuestDayRef.current === todayKey) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("quick") || params.get("sheet")) return;
    autoOpenedQuestDayRef.current = todayKey;

    const seenKey = `monarch-daily-quest-seen:${todayKey}`;
    if (!dailyQuest.allDone && !window.localStorage.getItem(seenKey)) {
      window.localStorage.setItem(seenKey, "1");
      const raf = requestAnimationFrame(() => {
        playDailyQuestOpen();
        setDailyQuestMode("briefing");
        setDailyQuestOpen(true);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [hasHydrated, todayKey, dailyQuest.allDone]);

  // Award +50 XP Daily Sweep Bonus when all 5 Daily Quests hit 5/5
  useEffect(() => {
    if (!hasHydrated) return;
    if (!dailyQuest.allDone || today.dailyQuestSweepXpAwarded) return;
    if (autoClaimedSweepDayRef.current === todayKey) return;
    autoClaimedSweepDayRef.current = todayKey;

    const raf = requestAnimationFrame(() => {
      const res = claimDailyQuestSweep();
      if (!res.alreadyClaimed) {
        playLevelUp();
        spawnFloat({ text: `+${res.xpAwarded} XP DAILY SWEEP!`, tone: "gold" });
        setDailyQuestMode("complete");
        setDailyQuestOpen(true);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [
    hasHydrated,
    todayKey,
    dailyQuest.allDone,
    today.dailyQuestSweepXpAwarded,
    claimDailyQuestSweep,
    spawnFloat,
  ]);

  const normGateRank = normalizeGateRankInput(store.gateRank as string);
  const prescribedPreview = useMemo(
    () => getPrescribedWorkout(store.arena, store.split, normGateRank, mesocycleBlock),
    [store.arena, store.split, normGateRank, mesocycleBlock]
  );

  const contextPresets = useMemo(
    () => getPresetsForContext(store.context),
    [store.context]
  );

  // Auto-detect context once per day on hydration
  useEffect(() => {
    if (!hasHydrated) return;
    maybeAutoDetectContext();
  }, [hasHydrated, maybeAutoDetectContext]);

  // Silent 2-way Google Sheet Ledger sync on mount, return from background, and reconnect
  useEffect(() => {
    if (!hasHydrated || !webhookUrl.trim()) return;
    syncWithLedger().catch(() => {});

    const onFocusOrOnline = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        syncWithLedger().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onFocusOrOnline);
    window.addEventListener("online", onFocusOrOnline);
    return () => {
      document.removeEventListener("visibilitychange", onFocusOrOnline);
      window.removeEventListener("online", onFocusOrOnline);
    };
  }, [hasHydrated, webhookUrl, syncWithLedger]);

  // Execute Android WebAPK shortcuts & Samsung Modes/Routines URL intents once hydrated
  useEffect(() => {
    if (!hasHydrated || handledUrlRef.current) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const quick = params.get("quick");
    const ctxParam = params.get("context") as ContextId | null;
    const sheet = params.get("sheet");

    if (!quick && !ctxParam && !sheet) return;
    handledUrlRef.current = true;

    if (ctxParam && CONTEXTS[ctxParam]) {
      setContext(ctxParam);
    }

    if (quick === "noskip") {
      const res = clearSurvivalFloor();
      playQuestComplete();
      addToast({
        title: res.alreadyCleared ? "GATE ALREADY GREEN" : "E-RANK FLOOR CLEARED",
        message: res.alreadyCleared
          ? "No-Skip streak already locked today."
          : `No-Skip protocol complete · +${res.xpAwarded} XP`,
        variant: "success",
      });
    } else if (quick === "salsa-stack") {
      setContext("hsr_office");
      logFoodPreset("hebe_salsa_chicken", 1);
      playQuestComplete();
      addToast({
        title: "SALSA EGG + CHICKEN LOGGED",
        message: "680 kcal · 65g P · HSR corridor",
        variant: "success",
      });
    } else if (quick === "seal-fast") {
      logFoodPreset("whey_skyr_seal", 1);
      lockDinnerSkip();
      playShadowArise();
      addToast({
        title: "5 PM SEAL + OMAD CLOSED",
        message: "+70g P · Early Fasting Seal active",
        variant: "quest",
      });
    } else if (quick === "abs-raid") {
      setContext("raid_social");
      logFoodPreset("abs_omad_raid", 1);
      playShadowArise();
      addToast({
        title: "GLUTTONY GATE: AB's RAID LOGGED",
        message: "1,550 kcal · 160g P OMAD · Window locked",
        variant: "warning",
      });
    }

    if (sheet === "gate") {
      requestAnimationFrame(() => setCombatOpen(true));
    }

    window.history.replaceState({}, "", "/");
  }, [
    hasHydrated,
    setContext,
    clearSurvivalFloor,
    logFoodPreset,
    lockDinnerSkip,
    addToast,
  ]);

  function openWeightEditor() {
    setWeightTargetDateKey(todayKey);
    setDraftWeight(store.rawWeight);
    setDraftBf(store.bodyFatPct ? String(store.bodyFatPct) : "");
    setDraftBw(store.bodyWaterPct ? String(store.bodyWaterPct) : "");
    setBlePendingConfirmKg(null);
    setWeightEditorOpen(true);
  }

  function openStepsSheet() {
    setStepsTargetDateKey(todayKey);
    setStepsSheetOpen(true);
  }

  function handleClear5mFloor(coords?: { x?: number; y?: number }) {
    const res = store.clearSurvivalFloor();
    if (res.alreadyCleared) {
      playSystemPing();
      addToast({
        title: "GATE ALREADY GREEN TODAY",
        message: "Streak is safe. Open Combat HUD if you want extra sets.",
        variant: "info",
      });
      return;
    }
    playQuestComplete();
    spawnFloat({ text: `+${res.xpAwarded} XP`, tone: "green", x: coords?.x, y: coords?.y });
    addToast({
      title: "E-RANK SURVIVAL FLOOR CLEARED",
      message: `No-Skip chain protected · +${res.xpAwarded} XP`,
      variant: "success",
    });
  }

  function handleQuickMove(
    kind: MovementKind,
    coords?: { x?: number; y?: number },
    targetDateKey?: string
  ) {
    const res = store.logQuickMovement(kind, targetDateKey);
    playQuestComplete();
    spawnFloat({
      text: `+${res.verticalGainM}m · +${res.xpAwarded} XP`,
      tone: "green",
      x: coords?.x,
      y: coords?.y,
    });
    const isBackfill = Boolean(targetDateKey && targetDateKey !== todayKey);
    addToast({
      title: `${MOVEMENT_PRESETS[kind].label.toUpperCase()} LOGGED${isBackfill ? ` (${targetDateKey})` : ""}`,
      message: `+${res.verticalGainM}m Kili ascent · +${res.xpAwarded} XP`,
      variant: "success",
    });
  }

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

  function handleSelectContext(ctxId: ContextId) {
    const targetArena =
      ctxId === "travel"
        ? "Hotel"
        : store.arena === "nomad_hotel"
          ? formatArenaTitle(CONTEXTS[ctxId].defaultArena)
          : formatArenaTitle(store.arena);
    store.setContext(ctxId);
    playSystemPing();
    addToast({
      title: `CONTEXT: ${CONTEXTS[ctxId].label}`,
      message: `Arena: ${targetArena} · Fuel picks updated`,
      variant: "info",
      duration: 2200,
    });
  }

  function handleToggleLowMana() {
    const next = !store.lowMana;
    store.toggleLowMana();
    playSystemPing();
    addToast({
      title: next ? "LOW MANA MODE ON" : "LOW MANA MODE OFF",
      message: next
        ? "Switched to 2 recovery sets @ RIR 2-3 (zero failure)."
        : "Restored Regular volume.",
      variant: "info",
      duration: 2400,
    });
  }

  function handleToggleDebloat() {
    const next = !store.debloatMode;
    store.toggleDebloat();
    playSystemPing();
    addToast({
      title: next ? "36H DE-BLOAT MODE ON" : "36H DE-BLOAT MODE OFF",
      message: next
        ? "Hydration & clean protein guard active."
        : "De-bloat guard cleared.",
      variant: "info",
      duration: 2400,
    });
  }

  function handleQuickPages(delta: number, coords?: { x?: number; y?: number }) {
    if (!activeBook) return;
    const targetPage = activeBook.currentPage + delta;
    const res = store.logBookPagesDelta(activeBook.id, delta);
    if (res.floorJustCleared) {
      playShadowArise();
      spawnFloat({
        text: `+${delta}p · +${res.xpAwarded} XP`,
        tone: "violet",
        x: coords?.x,
        y: coords?.y,
      });
      addToast({
        title: `DAILY READING FLOOR CLEARED (+${res.xpAwarded} XP)`,
        message: `${activeBook.title} · now p. ${targetPage} (${res.todayPages}/${readingMin}p today)`,
        variant: "quest",
        duration: 2400,
      });
    } else if (res.finishedBook) {
      playShadowArise();
      spawnFloat({ text: "TOME CLEARED!", tone: "gold", x: coords?.x, y: coords?.y });
      addToast({
        title: `FINISHED: ${activeBook.title.toUpperCase()}`,
        message: `Reached p. ${targetPage}`,
        variant: "success",
      });
    } else {
      playQuestComplete();
      spawnFloat({ text: `+${delta}p`, tone: "blue", x: coords?.x, y: coords?.y });
      addToast({
        title: `+${delta} PAGES LOGGED`,
        message: `${activeBook.title} · now p. ${targetPage} (${res.todayPages}/${readingMin}p today)`,
        variant: "success",
        duration: 2000,
      });
    }
  }

  function handleFoodChip(presetId: string, coords?: { x?: number; y?: number }) {
    const res = store.logFoodPreset(presetId, 1);
    if (res.isAbsRaid) {
      playShadowArise();
      spawnFloat({ text: `RAID +${res.xpAwarded} XP`, tone: "gold", x: coords?.x, y: coords?.y });
      addToast({
        title: `AB's LUNCH RAID LOGGED (+${res.xpAwarded} XP)`,
        message: "160g P single-sitting bolus · OMAD auto-sealed!",
        variant: "warning",
      });
    } else {
      playQuestComplete();
      spawnFloat({ text: `+${res.xpAwarded} XP`, tone: "green", x: coords?.x, y: coords?.y });
      addToast({
        title: res.label.toUpperCase(),
        message: `Logged cleanly · +${res.xpAwarded} XP`,
        variant: "success",
        duration: 2200,
      });
    }
  }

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

  function handleLockDinnerSkip(coords?: { x?: number; y?: number }) {
    const res = store.lockDinnerSkip();
    if (res.alreadyLocked) return;
    playShadowArise();
    spawnFloat({
      text: `SWIGGY INTERCEPTED · +${res.xpAwarded} XP`,
      tone: "violet",
      x: coords?.x,
      y: coords?.y,
    });
    addToast({
      title: "OMAD WINDOW SEALED",
      message: `Fasting window locked · +${res.xpAwarded} XP · Swiggy intercepted`,
      variant: "quest",
    });
  }

  function handleSaveWeight(overrideKg?: number) {
    const kgToSave = overrideKg ?? draftWeight;
    const bfNum = draftBf.trim() ? Number(draftBf) : null;
    const bwNum = draftBw.trim() ? Number(draftBw) : null;
    const res = store.logScaleWeight(kgToSave, bfNum, bwNum, weightTargetDateKey);
    playSystemPing();
    setBlePendingConfirmKg(null);
    setWeightEditorOpen(false);
    const isBackfill = weightTargetDateKey !== todayKey;
    addToast({
      title: `TREND UPDATED: ${res.ema} KG${isBackfill ? ` (${weightTargetDateKey})` : ""}`,
      message: `Raw ${res.raw} kg${bfNum ? ` · ${bfNum}% BF` : ""} smoothed deterministically`,
      variant: "info",
    });
  }

  async function handleBleScan() {
    if (bleBusy) return;
    setBleBusy(true);
    setBlePendingConfirmKg(null);
    try {
      const reading = await readBleScaleWeight();
      setDraftWeight(reading.weightKg);
      if (Math.abs(reading.weightKg - store.rawWeight) > 12) {
        setBlePendingConfirmKg(reading.weightKg);
        playSystemPing();
        addToast({
          title: `CONFIRM SCALE READ: ${reading.weightKg} KG`,
          message: "Large jump from last weight - confirm inside Weight sheet.",
          variant: "warning",
        });
        return;
      }
      handleSaveWeight(reading.weightKg);
    } catch (err) {
      addToast({
        title: "BLE SCALE READ CANCELLED",
        message: err instanceof Error ? err.message : "Could not read Bluetooth scale.",
        variant: "warning",
      });
    } finally {
      setBleBusy(false);
    }
  }

  function handleSetSamsungSteps(steps: number, allowLower = false) {
    const res = store.setSamsungSteps(steps, allowLower);
    playQuestComplete();
    addToast({
      title: `SAMSUNG STEPS: ${steps.toLocaleString()}`,
      message:
        res.xpAwarded > 0
          ? `Milestone cleared · +${res.verticalGainM}m Kili · +${res.xpAwarded} XP`
          : allowLower && steps === 0
            ? "Manual test steps cleared to 0."
            : "Step count synced cleanly.",
      variant: "success",
    });
  }

  function handleDirectiveAction() {
    if (!directive?.actionKind) return;
    if (directive.actionKind === "seal_whey") {
      handleFoodChip("whey_skyr_seal");
    } else if (directive.actionKind === "lock_skip") {
      handleLockDinnerSkip();
    } else if (directive.actionKind === "floor_5m") {
      handleClear5mFloor();
    } else if (directive.actionKind === "debloat_food") {
      handleFoodChip("hotel_debloat");
    }
  }

  function handleRitual(
    kind: "water" | "electrolytes" | "creatine",
    label: string,
    coords?: { x?: number; y?: number }
  ) {
    const res = store.toggleDailyRitual(kind);
    playSystemPing();
    if (res.done && res.xpAwarded > 0) {
      spawnFloat({
        text: `+${res.xpAwarded} XP`,
        tone: kind === "water" ? "green" : kind === "electrolytes" ? "blue" : "violet",
        x: coords?.x,
        y: coords?.y,
      });
      addToast({
        title: `${label.toUpperCase()} LOCKED (+${res.xpAwarded} XP)`,
        variant: "success",
        duration: 1600,
      });
    }
  }

  function handleStepWater(coords?: { x?: number; y?: number }) {
    const res = store.stepWaterLiters(1);
    playSystemPing();
    if (res.waterDone && res.xpAwarded > 0) {
      spawnFloat({
        text: `+${res.xpAwarded} XP`,
        tone: "green",
        x: coords?.x,
        y: coords?.y,
      });
      addToast({
        title: `4L WATER LOCKED (+${res.xpAwarded} XP)`,
        variant: "success",
        duration: 1600,
      });
    }
  }

  function handleCycleMealMultiplier(entryId: string, currentMult: number) {
    const cycle = [0.5, 1, 1.5, 2];
    const idx = cycle.indexOf(currentMult);
    const nextMult = idx === -1 ? 1 : cycle[(idx + 1) % cycle.length];
    store.updateFoodEntryMultiplier(todayKey, entryId, nextMult);
    playSystemPing();
  }

  function handleDailyQuestAction(id: DailyQuestId) {
    if (id === "gate") {
      setCombatOpen(true);
    } else if (id === "protein") {
      setFuelSheetOpen(true);
    } else if (id === "omad") {
      handleLockDinnerSkip();
    } else if (id === "reading") {
      setReadingSheetMode(activeBook ? "update" : "add");
      setReadingSheetOpen(true);
    } else if (id === "steps") {
      openStepsSheet();
    }
  }

  const activeSplitSpec =
    SPLITS.find((s) => s.id === store.split) ?? SPLITS[0];
  const coreSplits = SPLITS.filter((s) => s.tier === "core");
  const comboSplits = SPLITS.filter((s) => s.tier === "combo");
  const bonusSplits = SPLITS.filter((s) => s.tier === "bonus");
  const { rawSteps, sportStepEquiv, effectiveSteps } = computeMovementStepEquiv(today);
  const waterLiters = today.waterLiters ?? (today.waterDone ? 4 : 0);
  const workoutDoneToday =
    today.survivalFloorCleared ||
    today.workouts.length > 0 ||
    today.movements.length > 0 ||
    effectiveSteps >= 8000;
  const samsungSteps = rawSteps;
  const stepPct = Math.min(100, Math.round((effectiveSteps / Math.max(store.stepTarget, 1)) * 100));
  const currentHour = new Date(nowMs).getHours();
  const wfhStasisAlert = Boolean(
    store.context === "cg_home" &&
      currentHour >= 14 &&
      effectiveSteps < 2500 &&
      !today.workouts.length &&
      !today.movements.length &&
      !today.survivalFloorCleared
  );
  const proteinPct = Math.min(100, Math.round((totals.proteinG / totals.targetProteinG) * 100));
  const kcalPct = Math.min(100, Math.round((totals.kcal / totals.targetKcal) * 100));
  const overKcal = totals.kcal > totals.targetKcal + 150;
  const splitTitle = formatSplitTitle(store.split);
  const actionableDirective =
    directive && directive.soldier !== "Igris" ? directive : null;
  const sleepLowAlert = Boolean(
    today.sleepHours && today.sleepHours > 0 && today.sleepHours < 5.5 && !store.lowMana
  );
  const lastEffort = useMemo(() => getLastWorkoutEffort(store.days), [store.days]);
  const fatigueGuardAlert = Boolean(
    !sleepLowAlert &&
      !store.lowMana &&
      !workoutDoneToday &&
      lastEffort &&
      (lastEffort.effort === "fatigued" || lastEffort.consecutiveHard >= 2)
  );

  const quickThreePresets = useMemo(() => {
    const others = contextPresets.filter((p) => p.id !== "whey_skyr_seal");
    const seal = contextPresets.find((p) => p.id === "whey_skyr_seal");
    return [...others.slice(0, 2), ...(seal ? [seal] : [])].slice(0, 3);
  }, [contextPresets]);

  const rawVsEmaDelta = weightTrend.rawVsEmaDeltaKg;

  const fastingAnchorIso =
    today.dinnerSkipped && !dinnerOutMode
      ? today.omadSealedAtIso ?? today.foods[today.foods.length - 1]?.timeIso ?? null
      : null;
  const fastingMinutes = fastingAnchorIso
    ? Math.max(0, Math.floor((nowMs - new Date(fastingAnchorIso).getTime()) / 60_000))
    : null;
  const fastingLabel =
    fastingMinutes !== null
      ? `${Math.floor(fastingMinutes / 60)}h ${fastingMinutes % 60}m`
      : null;

  return (
    <div className="max-w-lg mx-auto px-5 pt-6 pb-24 space-y-4">
      {/* 1. SOLO LEVELING MINIMAL TOP BAR + LIVE XP RAIL */}
      <div className="space-y-2">
        <header className="h-11 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <h1 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold tracking-wider uppercase text-[var(--text-primary)] shrink-0">
              Monarch
            </h1>
            <Link
              href="/status"
              className="px-1.5 py-0.5 rounded-full bg-[#3b6cf6]/15 border border-[#3b6cf6]/40 font-mono text-[10px] font-semibold text-[#93c5fd] whitespace-nowrap shrink-0 hover:border-[#3b6cf6]"
              title={`Lv.${lvl.level} · ${lvl.rank.title} · Hunter Status`}
            >
              Lv.{lvl.level} ·{" "}
              {lvl.rank.title
                .replace("-Rank", "")
                .replace(" Level", "")
                .replace("Shadow ", "")}
            </Link>
            <button
              onClick={() => setContextSheetOpen(true)}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full bg-[var(--surface-2)] text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
            >
              <span>{CONTEXTS[store.context].shortLabel}</span>
              <ChevronDown size={11} />
            </button>
          </div>

          <button
            onClick={openWeightEditor}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-subtle)] font-mono tabular-nums text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-accent)] transition-colors whitespace-nowrap shrink-0"
            title={`Trend ${store.weightEma} kg · Raw ${store.rawWeight} kg`}
          >
            <Scale size={12} className="text-[var(--text-secondary)]" />
            <span>{store.weightEma} kg</span>
            {Math.abs(rawVsEmaDelta) >= 1.0 && (
              <span
                className={`text-[10px] ${
                  rawVsEmaDelta > 0 ? "text-[#fbbf24]" : "text-[#4ade80]"
                }`}
              >
                {rawVsEmaDelta > 0 ? `+${rawVsEmaDelta}` : rawVsEmaDelta}
              </span>
            )}
          </button>
        </header>

        {/* Live XP Progress Rail */}
        <Link href="/status" className="block group space-y-1">
          <div className="h-[3px] w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full progress-blue mana-bar-fill transition-all duration-500"
              style={{ width: `${Math.max(4, Math.round(lvl.progress))}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
            <span>
              XP {lvl.xpIntoLevel}/{lvl.currentLevelXp} · {streakSummary.comboMultiplier}x combo
            </span>
            <span>{lvl.xpNeeded} XP to Lv.{lvl.level + 1}</span>
          </div>
        </Link>

        {/* Compact [ ! DAILY QUEST · X/5 ] Trigger Strip */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={() => {
            playDailyQuestOpen();
            setDailyQuestMode(dailyQuest.allDone ? "complete" : "briefing");
            setDailyQuestOpen(true);
          }}
          className={`w-full px-3.5 py-2 rounded-xl border flex items-center justify-between gap-2.5 text-left transition-colors ${
            dailyQuest.allDone
              ? "bg-[#22c55e]/10 border-[#22c55e]/40"
              : "bg-[var(--surface-1)]/90 border-[#3b6cf6]/30 hover:border-[#3b6cf6]/55"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-widest shrink-0 ${
                dailyQuest.allDone ? "text-[#4ade80]" : "text-[#93c5fd]"
              }`}
            >
              [ ! ] DAILY QUEST
            </span>
            <div className="flex items-center gap-1">
              {dailyQuest.items.map((q) => (
                <span
                  key={q.id}
                  className={`h-1.5 w-3.5 rounded-full transition-colors ${
                    q.done
                      ? "bg-[#22c55e] shadow-[0_0_6px_rgba(34,197,94,0.65)]"
                      : "bg-[var(--surface-3)]"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0 font-mono text-[11px]">
            <span className={dailyQuest.allDone ? "text-[#4ade80] font-semibold" : "text-[#93c5fd]"}>
              {dailyQuest.completedCount}/{dailyQuest.totalCount}
            </span>
            <ChevronRight size={13} className="text-[var(--text-muted)]" />
          </div>
        </motion.button>
      </div>

      {/* 2. TODAY'S VITALS STRIP */}
      <section className="grid grid-cols-3 gap-2.5">
        <button
          onClick={openStepsSheet}
          className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5 text-left hover:border-[var(--border-accent)] transition-colors"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Steps</span>
            {today.hcStepsLive && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#22c55e]"
                title="Live Health Connect telemetry"
              />
            )}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 truncate">
            <span className="font-mono tabular-nums text-base font-semibold text-[var(--text-primary)]">
              {effectiveSteps.toLocaleString()}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              / {Math.round(store.stepTarget / 1000)}k
            </span>
          </div>
          {sportStepEquiv > 0 && (
            <p className="mt-0.5 font-mono text-[9px] text-[#93c5fd] truncate">
              Raw {(rawSteps / 1000).toFixed(1)}k + {(sportStepEquiv / 1000).toFixed(1)}k sport
            </p>
          )}
          <div className="mt-2.5 h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${stepPct > 0 ? "mana-bar-fill " : ""}${
                effectiveSteps >= 10000 ? "progress-green" : "progress-blue"
              }`}
              style={{ width: `${stepPct}%` }}
            />
          </div>
        </button>

        <button
          onClick={() => setFuelSheetOpen(true)}
          className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5 text-left hover:border-[var(--border-accent)] transition-colors"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">Protein</span>
          <div className="mt-1.5 flex items-baseline gap-1 truncate">
            <span className="font-mono tabular-nums text-base font-semibold text-[var(--text-primary)]">
              {totals.proteinG}g
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              / {totals.targetProteinG}g
            </span>
          </div>
          <div className="mt-2.5 h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${proteinPct > 0 ? "mana-bar-fill " : ""}${
                totals.proteinG >= totals.targetProteinG - 20 ? "progress-green" : "progress-blue"
              }`}
              style={{ width: `${proteinPct}%` }}
            />
          </div>
        </button>

        <button
          onClick={() => setFuelSheetOpen(true)}
          className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5 text-left hover:border-[var(--border-accent)] transition-colors"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">Calories</span>
          <div className="mt-1.5 flex items-baseline gap-1 truncate">
            <span className="font-mono tabular-nums text-base font-semibold text-[var(--text-primary)]">
              {totals.kcal}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              / {totals.targetKcal}
            </span>
          </div>
          <div className="mt-2.5 h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${kcalPct > 0 ? "mana-bar-fill " : ""}${
                overKcal ? "progress-red" : "progress-blue"
              }`}
              style={{ width: `${kcalPct}%` }}
            />
          </div>
        </button>
      </section>

      {/* DAILY OMAD & HYDRATION RITUALS STRIP */}
      <section className="grid grid-cols-4 gap-1.5">
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => handleStepWater({ x: e.clientX, y: e.clientY })}
          className={`h-9 px-2 rounded-xl border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
            waterLiters >= 4
              ? "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
              : waterLiters > 0
                ? "bg-[#3b6cf6]/15 border-[#3b6cf6]/35 text-[#93c5fd]"
                : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Droplets size={12} />
          <span className="font-mono">{waterLiters}/4L</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => handleRitual("electrolytes", "Electrolytes", { x: e.clientX, y: e.clientY })}
          className={`h-9 px-2 rounded-xl border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
            today.electrolytesDone
              ? "bg-[#3b6cf6]/15 border-[#3b6cf6]/35 text-[#93c5fd]"
              : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Zap size={12} />
          <span>Salt/ORS</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => handleRitual("creatine", "Creatine 5g", { x: e.clientX, y: e.clientY })}
          className={`h-9 px-2 rounded-xl border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
            today.creatineDone
              ? "bg-[#8b5cf6]/15 border-[#8b5cf6]/35 text-[#c4b5fd]"
              : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Pill size={12} />
          <span>Creatine</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.94 }}
          type="button"
          onClick={() => setSleepSheetOpen(true)}
          className={`h-9 px-2 rounded-xl border text-[11px] font-mono inline-flex items-center justify-center gap-1 transition-colors ${
            today.sleepHours && today.sleepHours < 5.5
              ? "bg-[#f59e0b]/15 border-[#f59e0b]/35 text-[#fbbf24]"
              : today.sleepHours
                ? "bg-[var(--surface-1)] border-[var(--border-accent)] text-[var(--text-primary)]"
                : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
          title="Tap to log or override sleep hours"
        >
          <Moon size={12} />
          <span>{today.sleepHours ? `${today.sleepHours}h` : "Sleep"}</span>
        </motion.button>
      </section>

      {/* OPTIONAL ACTIONABLE SYSTEM BANNERS */}
      {(store.coachBanner.trim() ||
        activeResume ||
        sleepLowAlert ||
        fatigueGuardAlert ||
        wfhStasisAlert ||
        deload.recommended ||
        actionableDirective) && (
        <div className="space-y-2.5">
          {wfhStasisAlert && (
            <button
              type="button"
              onClick={(e) => handleQuickMove("brisk_walk", { x: e.clientX, y: e.clientY })}
              className="w-full rounded-2xl px-4 py-3 bg-[#3b6cf6]/10 border border-[#3b6cf6]/35 flex items-center justify-between gap-2 text-left hover:border-[#3b6cf6]/60 transition-colors"
            >
              <span className="text-xs font-medium text-[#93c5fd]">
                WFH Stasis · 0 commute steps -&gt; 10m CG Loop Walk (+25 XP / +3k eq)
              </span>
              <ChevronRight size={14} className="text-[#60a5fa] shrink-0" />
            </button>
          )}
          {store.coachBanner.trim() && (
            <div className="rounded-2xl px-4 py-3 bg-[var(--surface-1)] border border-[#f59e0b]/35 flex items-center justify-between gap-3">
              <p className="text-xs text-[var(--text-primary)] leading-snug min-w-0">
                <span className="font-semibold text-[#fbbf24] mr-1.5">System Note:</span>
                {store.coachBanner}
              </p>
              <button
                type="button"
                onClick={dismissCoachBanner}
                className="shrink-0 w-7 h-7 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Dismiss system note"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {sleepLowAlert && (
            <div className="rounded-2xl px-4 py-3 bg-[#8b5cf6]/10 border border-[#8b5cf6]/35 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#c4b5fd]">
                  BERU · SHORT SLEEP DETECTED ({today.sleepHours}h)
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Switch to Low Mana (2 sets @ RIR 2-3) to protect recovery.
                </p>
              </div>
              <button
                onClick={handleToggleLowMana}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[#8b5cf6] text-white text-xs font-semibold"
              >
                Low Mana
              </button>
            </div>
          )}

          {fatigueGuardAlert && lastEffort && (
            <div className="rounded-2xl px-4 py-3 bg-[#8b5cf6]/10 border border-[#8b5cf6]/35 flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#c4b5fd]">
                  {lastEffort.effort === "fatigued"
                    ? "BERU · FATIGUE GUARD ACTIVE"
                    : `BERU · ${lastEffort.consecutiveHard} HARD SESSIONS LOGGED`}
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Take 2 recovery sets (Low Mana) or clear a 5m Floor today.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleToggleLowMana}
                  className="px-2.5 py-1.5 rounded-lg bg-[#8b5cf6] text-white text-xs font-semibold"
                >
                  Low Mana
                </button>
                <button
                  onClick={(e) => handleClear5mFloor({ x: e.clientX, y: e.clientY })}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] text-[#4ade80] text-xs font-medium"
                >
                  5m Floor
                </button>
              </div>
            </div>
          )}

          {deload.recommended && (
            <div className="rounded-2xl px-4 py-3 bg-[#f59e0b]/10 border border-[#f59e0b]/35 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#fbbf24]">
                  RECOVERY GATE · DELOAD DUE
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {deload.reason} Rotate Block 1 &lt;-&gt; Block 2 after deload.
                </p>
              </div>
              <button
                onClick={() => {
                  store.markDeloadWeek();
                  playSystemPing();
                  addToast({
                    title: "DELOAD WEEK STARTED",
                    message: "Switched to RIR 2-3 recovery volume for 7 days.",
                    variant: "info",
                  });
                }}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs font-medium text-[var(--text-primary)]"
              >
                Deload
              </button>
            </div>
          )}

          {activeResume && (
            <button
              onClick={() => {
                store.setSplit(activeResume.split);
                store.setArena(activeResume.arena);
                store.setGateRank(activeResume.gateRank);
                setCombatOpen(true);
              }}
              className="w-full rounded-2xl px-4 py-3 bg-[var(--surface-1)] border border-[#3b6cf6]/40 flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Timer size={15} className="text-[#60a5fa] shrink-0" />
                <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                  {formatSplitTitle(activeResume.split)} · {formatRestDuration(activeResume.elapsedWorkoutSec)} ·{" "}
                  {activeResume.checkedSets}/{activeResume.totalSets} sets
                  {activeResume.elapsedRestSec !== null
                    ? ` · Rest ${formatRestDuration(activeResume.elapsedRestSec)}`
                    : ""}
                  {activeResume.isPaused ? " (Paused)" : ""}
                </span>
              </div>
              <span className="text-xs font-semibold text-[#60a5fa] shrink-0">Resume</span>
            </button>
          )}

          {actionableDirective && (
            <div
              className={`rounded-2xl px-4 py-3 border flex items-center justify-between gap-3 ${
                actionableDirective.soldier === "Beru"
                  ? "bg-[#8b5cf6]/10 border-[#8b5cf6]/35"
                  : actionableDirective.soldier === "Tusk"
                    ? "bg-[#f59e0b]/10 border-[#f59e0b]/35"
                    : "bg-[var(--surface-1)] border-[var(--border-subtle)]"
              }`}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                  {actionableDirective.title}
                </p>
                <p className="text-xs text-[var(--text-secondary)] leading-snug mt-0.5">
                  {actionableDirective.message}
                </p>
              </div>
              {actionableDirective.actionLabel && (
                <button
                  onClick={handleDirectiveAction}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-3)]"
                >
                  {actionableDirective.actionKind === "seal_whey"
                    ? "Add Whey+Skyr"
                    : actionableDirective.actionKind === "lock_skip"
                      ? "Close OMAD"
                      : actionableDirective.actionKind === "floor_5m"
                        ? "5m Floor"
                        : "De-bloat meal"}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. TODAY'S GATE WORKOUT CARD */}
      <section className="rounded-2xl monarch-hero hud-corners p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span
              className={`text-xs font-medium ${
                weekly.coreDoneCount >= 3 ? "text-[#4ade80]" : "text-[var(--text-secondary)]"
              }`}
            >
              This week · {weekly.coreDoneCount}/3 min
            </span>
            <div className="flex items-center gap-1.5" aria-label="Weekly core workout progress">
              {coreSplits.map((sp) => {
                const done = (weekly.completedThisWeek[sp.id] ?? 0) > 0;
                const isNext = sp.id === weekly.nextCoreSplit;
                return (
                  <span
                    key={sp.id}
                    title={formatSplitTitle(sp.id)}
                    className={`w-2 h-2 rounded-full ${
                      done
                        ? "bg-[#22c55e]"
                        : isNext
                          ? "bg-[#3b6cf6]/40 ring-1 ring-[#3b6cf6]"
                          : "bg-[var(--surface-3)]"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <button
            onClick={() => setSwitchOpen((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#60a5fa] hover:text-[#93c5fd]"
          >
            <span>Change</span>
            {switchOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-2xl font-bold tracking-wide text-[var(--text-primary)]">
            {splitTitle}
          </h2>
          {workoutDoneToday ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#22c55e]/15 text-[#4ade80] text-[11px] font-medium">
              <Check size={11} /> Done
            </span>
          ) : today.restDay ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#3b6cf6]/15 text-[#93c5fd] text-[11px] font-medium">
              Rest day
            </span>
          ) : null}
        </div>

        <p className="mt-0.5 text-xs text-[var(--text-secondary)] leading-snug">
          {activeSplitSpec.focus} · {formatArenaTitle(store.arena)}
          {store.arena === "cg_gym" ? ` (${mesocycleBlock === "block_2" ? "B2" : "B1"})` : ""} ·{" "}
          {prescribedPreview.length} exercises
        </p>

        {/* Active Shadow Army Aura Pills */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono ${
              streakSummary.igrisShieldedThisWeek
                ? "bg-[#f59e0b]/10 border-[#f59e0b]/30 text-[#fbbf24]"
                : "bg-[#22c55e]/10 border-[#22c55e]/30 text-[#4ade80]"
            }`}
          >
            <Shield size={10} />
            <span>Igris: {streakSummary.igrisShieldedThisWeek ? "Shield Used" : "Armed"}</span>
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
        <div className="mt-4 bg-[var(--surface-0)] p-1 rounded-xl grid grid-cols-3 gap-1">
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
                className={`py-2 px-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? mode.id === "low_mana_rir2"
                      ? "bg-[#8b5cf6]/25 text-[#c4b5fd]"
                      : "bg-[var(--surface-2)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
            className="overflow-hidden mt-4 pt-4 border-t border-[var(--border-subtle)] space-y-3"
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
                      className={`py-2 px-1.5 rounded-xl text-xs font-medium border flex flex-col items-center gap-0.5 transition-colors ${
                        isSelected
                          ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <span className="flex items-center gap-1">
                        {doneCount > 0 && <Check size={11} className="text-[#4ade80]" />}
                        {formatSplitTitle(sp.id)}
                      </span>
                      {isNext && (
                        <span className="text-[10px] text-[#60a5fa]">Next</span>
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
                          ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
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
                          ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {doneCount > 0 && <Check size={11} className="text-[#4ade80]" />}
                      <span>{sp.id === "full_body_plus" ? "Day 5 · Full Body +" : "Day 6 · Jog & Pool"}</span>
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
                            ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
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
                        ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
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

        <motion.button
          whileTap={{ scale: 0.98 }}
          onClick={() => {
            haptic("tick");
            setCombatOpen(true);
          }}
          className="mt-4 h-12 w-full rounded-xl bg-[#3b6cf6] hover:bg-[#2a5be6] font-[family-name:var(--font-rajdhani)] uppercase tracking-wider font-bold text-sm text-white shadow-[0_0_22px_rgba(59,108,246,0.35)] transition-colors"
        >
          {activeResume
            ? `Resume ${splitTitle} (${activeResume.checkedSets}/${activeResume.totalSets})`
            : `Enter ${splitTitle} Gate`}
        </motion.button>

        {/* Quick Workout Modes: 5m No-Skip, Cardio & Rest */}
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={(e) => handleClear5mFloor({ x: e.clientX, y: e.clientY })}
            className={`h-9 px-1 rounded-xl text-[11px] font-medium border transition-colors truncate ${
              today.survivalFloorCleared
                ? "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            5m Floor
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={(e) => handleQuickMove("zone2_jog", { x: e.clientX, y: e.clientY })}
            className={`h-9 px-1 rounded-xl text-[11px] font-medium border transition-colors truncate ${
              today.movements.some((m) => m.kind === "zone2_jog")
                ? "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Jog
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={(e) => handleQuickMove("brisk_walk", { x: e.clientX, y: e.clientY })}
            className={`h-9 px-1 rounded-xl text-[11px] font-medium border transition-colors truncate ${
              today.movements.some((m) => m.kind === "brisk_walk")
                ? "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Walk
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={(e) => handleQuickMove("cg_swim", { x: e.clientX, y: e.clientY })}
            className={`h-9 px-1 rounded-xl text-[11px] font-medium border transition-colors truncate ${
              today.movements.some((m) => m.kind === "cg_swim")
                ? "bg-[#22c55e]/15 border-[#22c55e]/35 text-[#4ade80]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Pool
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={handleToggleRestDay}
            className={`h-9 px-1 rounded-xl text-[11px] font-medium border transition-colors truncate ${
              today.restDay
                ? "bg-[#3b6cf6]/15 border-[#3b6cf6]/40 text-[#93c5fd]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            Rest
          </motion.button>
        </div>

        {today.movements.length > 0 && (
          <p className="mt-2 text-[11px] text-[var(--text-muted)] truncate">
            Today: {today.movements.map((m) => m.label).join(" · ")}
          </p>
        )}
      </section>

      {/* 4. FUEL CARD */}
      <section className="rounded-2xl monarch-card p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold tracking-wide text-[var(--text-primary)]">
              Fuel · OMAD
            </h2>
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
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleToggleDinnerOut}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                dinnerOutMode
                  ? "bg-[#8b5cf6]/20 text-[#c4b5fd] border border-[#8b5cf6]/35"
                  : today.dinnerSkipped
                    ? "bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30"
                    : "bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
              title="Switch today between OMAD Default & Dinner Out budget"
            >
              {dinnerOutMode
                ? "OMAD · Dinner out"
                : today.dinnerSkipped
                  ? "OMAD sealed ✓"
                  : "OMAD · Default"}
            </button>
            <button
              onClick={() => setMealPlanOpen(true)}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
            >
              <Calendar size={11} />
              <span>Week plan</span>
            </button>
          </div>
        </div>

        {/* Coach Nutrition Advice */}
        <div
          className={`rounded-xl p-3 border flex items-center justify-between gap-3 ${
            coachAdvice.tone === "amber"
              ? "bg-[#f59e0b]/10 border-[#f59e0b]/30"
              : coachAdvice.tone === "emerald"
                ? "bg-[#22c55e]/10 border-[#22c55e]/30"
                : coachAdvice.tone === "violet"
                  ? "bg-[#8b5cf6]/10 border-[#8b5cf6]/30"
                  : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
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
              className="shrink-0 h-8 px-2.5 rounded-lg bg-[#3b6cf6] hover:bg-[#2f5ee5] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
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
              setFuelSheetOpen(true);
            }}
            className="h-11 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-sm font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus size={15} />
            <span>Log / build plate</span>
          </motion.button>

          {today.dinnerSkipped && !dinnerOutMode ? (
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <HoldToSealButton
                  sealed={true}
                  fastingLabel={fastingLabel}
                  onSeal={(coords) => handleLockDinnerSkip(coords)}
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
              onSeal={(coords) => handleLockDinnerSkip(coords)}
            />
          )}
        </div>

        {/* Top 3 Quick-Log Pills */}
        <div className="flex flex-wrap gap-2">
          {quickThreePresets.map((preset) => (
            <motion.button
              key={preset.id}
              whileTap={{ scale: 0.94 }}
              onClick={(e) => handleFoodChip(preset.id, { x: e.clientX, y: e.clientY })}
              className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              {preset.shortLabel}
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
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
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
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {entry.proteinG}g P · {entry.kcal} kcal
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCycleMealMultiplier(entry.id, entry.multiplier || 1)
                      }
                      className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] font-mono text-[10px] text-[#93c5fd]"
                      title="Tap to cycle portion multiplier (0.5x -> 1x -> 1.5x -> 2x)"
                    >
                      {entry.multiplier || 1}x
                    </button>
                    <button
                      onClick={() => store.removeFoodEntry(todayKey, entry.id)}
                      className="text-[var(--text-muted)] hover:text-[#ef4444]"
                      aria-label={`Remove ${entry.label}`}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. READING CARD */}
      <section className="rounded-2xl monarch-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen size={15} className="text-[#60a5fa]" />
            <h2 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold tracking-wide text-[var(--text-primary)]">
              Reading
            </h2>
            {readingStreak > 0 && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                · {readingStreak}d
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-medium ${
                readingDone
                  ? "bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/30"
                  : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
              }`}
            >
              {todayPages} / {readingMin} pages
            </span>
            <button
              onClick={() => {
                setReadingSheetMode(activeBook ? "update" : "add");
                setReadingSheetOpen(true);
              }}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              Books
            </button>
          </div>
        </div>

        {activeBook ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                  {activeBook.title}
                </p>
                <span className="font-mono tabular-nums text-xs text-[var(--text-secondary)] shrink-0">
                  p. {activeBook.currentPage}
                  {activeBook.totalPages ? ` / ${activeBook.totalPages}` : ""}
                </span>
              </div>
              {activeBook.totalPages && activeBook.totalPages > 0 && (
                <div className="h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
                  <div
                    className="h-full progress-blue mana-bar-fill transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((activeBook.currentPage / activeBook.totalPages) * 100)
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={(e) => handleQuickPages(5, { x: e.clientX, y: e.clientY })}
                className="h-10 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] transition-colors"
              >
                +5 pages
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={(e) => handleQuickPages(10, { x: e.clientX, y: e.clientY })}
                className="h-10 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] transition-colors"
              >
                +10 pages
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={() => {
                  haptic("tick");
                  setReadingSheetMode("update");
                  setReadingSheetOpen(true);
                }}
                className="h-10 rounded-xl bg-[var(--surface-0)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium text-[#60a5fa] transition-colors"
              >
                Update page
              </motion.button>
            </div>

            {(today.readingLogs ?? []).length > 0 && (
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Latest:{" "}
                {(() => {
                  const last = (today.readingLogs ?? [])[
                    (today.readingLogs ?? []).length - 1
                  ];
                  const sign =
                    last.pagesDelta > 0 ? `+${last.pagesDelta}` : `${last.pagesDelta}`;
                  return `p. ${last.fromPage} -> ${last.toPage} (${sign}p)`;
                })()}
              </p>
            )}
          </>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              Track your current book &amp; page (min {readingMin} pages/day).
            </p>
            <button
              onClick={() => {
                setReadingSheetMode("add");
                setReadingSheetOpen(true);
              }}
              className="shrink-0 h-9 px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
            >
              <Plus size={13} />
              <span>Add current book</span>
            </button>
          </div>
        )}
      </section>

      {/* MODULAR BOTTOM SHEETS */}
      <DailyQuestModal
        open={dailyQuestOpen}
        mode={dailyQuestMode}
        onClose={() => setDailyQuestOpen(false)}
        status={dailyQuest}
        igrisShieldedThisWeek={streakSummary.igrisShieldedThisWeek}
        waterDone={Boolean(today.waterDone)}
        electrolytesDone={Boolean(today.electrolytesDone)}
        creatineDone={Boolean(today.creatineDone)}
        onActionQuest={handleDailyQuestAction}
        onToggleRitual={handleRitual}
      />
      <CombatSheet open={combatOpen} onClose={() => setCombatOpen(false)} />
      <FuelSheet
        open={fuelSheetOpen}
        onClose={() => setFuelSheetOpen(false)}
      />
      <MealPlanSheet
        open={mealPlanOpen}
        onClose={() => setMealPlanOpen(false)}
      />
      <ReadingSheet
        open={readingSheetOpen}
        onClose={() => setReadingSheetOpen(false)}
        initialMode={readingSheetMode}
      />

      {/* BOTTOM SHEET: SCALE & BODY COMP (TREND-SHIELDED) */}
      <SheetModal
        open={weightEditorOpen}
        onClose={() => setWeightEditorOpen(false)}
        title="Weight & 14d Trend"
      >
        <DateTargetSwitcher
          value={weightTargetDateKey}
          todayKey={todayKey}
          yesterdayKey={yesterdayKey}
          canPickYesterday={canPickYesterday}
          ariaLabel="Log weight date"
          onChange={setWeightTargetDateKey}
        />

        <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--text-primary)]">
              Trend: <span className="font-mono text-[#60a5fa]">{store.weightEma} kg</span>
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              Best {store.bestWeightEma} kg · Raw {store.rawWeight} kg
            </span>
          </div>
          <WeightTrendChart series={weightTrend.series14d} height={110} compact />
          <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
            {weightTrend.fluctuationNote}
          </p>
        </div>

        {blePendingConfirmKg !== null && (
          <div className="p-3 rounded-xl bg-[#f59e0b]/15 border border-[#f59e0b]/40 space-y-2">
            <p className="text-xs font-semibold text-[#fbbf24]">
              BLE Scale read {blePendingConfirmKg} kg (large delta from {store.rawWeight} kg)
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => handleSaveWeight(blePendingConfirmKg)}
                className="flex-1 h-9 rounded-lg bg-[#f59e0b] text-[#0b0c10] text-xs font-semibold"
              >
                Confirm {blePendingConfirmKg} kg
              </button>
              <button
                onClick={() => setBlePendingConfirmKg(null)}
                className="h-9 px-3 rounded-lg bg-[var(--surface-2)] text-xs text-[var(--text-secondary)]"
              >
                Ignore
              </button>
            </div>
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-[var(--surface-0)] flex items-center justify-between gap-2">
          <div>
            <p className="text-xs text-[var(--text-secondary)]">Raw weigh-in (kg)</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Alpha 0.14 deterministic EMA
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-sm">
            <button
              onClick={() => setDraftWeight((w) => Math.round((w - 0.2) * 10) / 10)}
              className="h-9 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text-primary)]"
            >
              -0.2
            </button>
            <span className="min-w-[54px] text-center font-semibold">
              {draftWeight.toFixed(1)}
            </span>
            <button
              onClick={() => setDraftWeight((w) => Math.round((w + 0.2) * 10) / 10)}
              className="h-9 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text-primary)]"
            >
              +0.2
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <input
            type="number"
            step="0.1"
            placeholder="OKOK BF %"
            value={draftBf}
            onChange={(e) => setDraftBf(e.target.value)}
            className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
          <input
            type="number"
            step="0.1"
            placeholder="Water %"
            value={draftBw}
            onChange={(e) => setDraftBw(e.target.value)}
            className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => handleSaveWeight()}
            className="flex-1 h-11 rounded-xl bg-[#3b6cf6] text-white text-sm font-semibold"
          >
            Save weight
          </button>
          {bleReady && (
            <button
              onClick={handleBleScan}
              disabled={bleBusy}
              className="h-11 px-4 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Bluetooth size={14} className="text-[#4ade80]" />
              <span>{bleBusy ? "Stabilizing..." : "Scan BLE Scale"}</span>
            </button>
          )}
        </div>
      </SheetModal>

      {/* BOTTOM SHEET: MOVEMENT & STEPS */}
      <SheetModal
        open={stepsSheetOpen}
        onClose={() => setStepsSheetOpen(false)}
        title="Steps & activity"
      >
        <DateTargetSwitcher
          value={stepsTargetDateKey}
          todayKey={todayKey}
          yesterdayKey={yesterdayKey}
          canPickYesterday={canPickYesterday}
          ariaLabel="Log movement date"
          onChange={setStepsTargetDateKey}
        />

        {(() => {
          const stepsTargetDay =
            store.days[stepsTargetDateKey] ?? createEmptyDay(stepsTargetDateKey);
          const targetStepEquiv = computeMovementStepEquiv(stepsTargetDay);
          const targetMovements = stepsTargetDay.movements ?? [];
          const isStepsToday = stepsTargetDateKey === todayKey;

          return (
            <>
              <div className="p-3.5 rounded-xl bg-[var(--surface-0)] flex items-center justify-between">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isStepsToday && stepsTargetDay.hcStepsLive
                      ? "Samsung Health (Live) + Sport Equiv"
                      : `Movement (${stepsTargetDateKey})`}
                  </p>
                  <p className="font-mono tabular-nums text-lg font-semibold text-[var(--text-primary)] mt-0.5">
                    {targetStepEquiv.effectiveSteps.toLocaleString()} /{" "}
                    {store.stepTarget.toLocaleString()}
                  </p>
                  {targetStepEquiv.sportStepEquiv > 0 && (
                    <p className="font-mono text-[11px] text-[#93c5fd] mt-0.5">
                      Raw {targetStepEquiv.rawSteps.toLocaleString()} +{" "}
                      {targetStepEquiv.sportStepEquiv.toLocaleString()} sport eq
                    </p>
                  )}
                </div>
                {isStepsToday && stepsTargetDay.hcStepsLive && (
                  <span className="px-2.5 py-1 rounded-full bg-[#22c55e]/15 text-[#4ade80] text-xs font-medium">
                    Live
                  </span>
                )}
              </div>

              {targetMovements.length > 0 && (
                <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1.5">
                  <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Logged activities ({stepsTargetDateKey})
                  </p>
                  <div className="space-y-1.5">
                    {targetMovements.map((mv) => {
                      const eq = MOVEMENT_PRESETS[mv.kind]?.stepEquiv ?? 0;
                      return (
                        <div
                          key={mv.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] text-xs"
                        >
                          <div className="min-w-0">
                            <span className="text-[var(--text-primary)] font-medium truncate block">
                              {mv.label}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              +{mv.verticalGainM}m · +{mv.xpAwarded} XP
                              {eq > 0 ? ` · +${(eq / 1000).toFixed(1)}k eq` : ""}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => store.removeMovementEntry(stepsTargetDateKey, mv.id)}
                            className="p-1.5 text-[var(--text-muted)] hover:text-[#ef4444] shrink-0"
                            aria-label={`Delete ${mv.label}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                  Log activity (+Kilimanjaro vertical &amp; Zone-2 min)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(MOVEMENT_PRESETS) as MovementKind[]).map((kind) => {
                    const mp = MOVEMENT_PRESETS[kind];
                    return (
                      <button
                        key={kind}
                        onClick={() => {
                          handleQuickMove(kind, undefined, stepsTargetDateKey);
                          if (isStepsToday) setStepsSheetOpen(false);
                        }}
                        className="p-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-left transition-colors"
                      >
                        <p className="text-xs font-medium text-[var(--text-primary)]">{mp.label}</p>
                        <p className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">
                          +{mp.verticalGainM}m · +{mp.xp} XP
                          {mp.stepEquiv > 0 ? ` · +${(mp.stepEquiv / 1000).toFixed(1)}k eq` : ""}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {isStepsToday && !stepsTargetDay.hcStepsLive && (
                <div className="pt-2 border-t border-[var(--border-subtle)]">
                  <p className="text-xs text-[var(--text-muted)] mb-2">Manual step override</p>
                  <div className="grid grid-cols-4 gap-2 font-mono text-xs">
                    {samsungSteps > 0 ? (
                      <button
                        onClick={() => handleSetSamsungSteps(0, true)}
                        className="py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                      >
                        Reset 0
                      </button>
                    ) : (
                      <div />
                    )}
                    <button
                      onClick={() => handleSetSamsungSteps(samsungSteps + 2500)}
                      className="py-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)]"
                    >
                      +2.5k
                    </button>
                    <button
                      onClick={() => handleSetSamsungSteps(Math.max(samsungSteps, 10000))}
                      className="py-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)]"
                    >
                      10k
                    </button>
                    <button
                      onClick={() => handleSetSamsungSteps(Math.max(samsungSteps, 15000))}
                      className="py-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)]"
                    >
                      15k
                    </button>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </SheetModal>

      {/* BOTTOM SHEET: MANUAL SLEEP OVERRIDE */}
      <SheetModal
        open={sleepSheetOpen}
        onClose={() => setSleepSheetOpen(false)}
        title="Manual sleep log"
      >
        <p className="text-xs text-[var(--text-secondary)]">
          Log last night&apos;s sleep hours manually (under 5.5h triggers Beru Low Mana recovery guard).
        </p>
        <div className="grid grid-cols-3 gap-2 font-mono text-xs">
          {(
            [
              { label: "<5h (4.5)", value: 4.5 },
              { label: "5.5h", value: 5.5 },
              { label: "6.5h", value: 6.5 },
              { label: "7.5h", value: 7.5 },
              { label: "8h+ (8.0)", value: 8.0 },
              { label: "Clear", value: null },
            ] as Array<{ label: string; value: number | null }>
          ).map((opt) => {
            const active =
              opt.value === null ? !today.sleepHours : today.sleepHours === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => {
                  store.setManualSleepHours(opt.value, todayKey);
                  playSystemPing();
                  setSleepSheetOpen(false);
                }}
                className={`py-2.5 px-2 rounded-xl border font-medium transition-colors ${
                  active
                    ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd]"
                    : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--surface-3)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </SheetModal>

      {/* BOTTOM SHEET: CONTEXT & MODES */}
      <SheetModal
        open={contextSheetOpen}
        onClose={() => setContextSheetOpen(false)}
        title="Context & modes"
      >
        <div className="grid grid-cols-2 gap-2">
          {CONTEXT_LIST.map((ctx) => {
            const active = store.context === ctx.id;
            return (
              <button
                key={ctx.id}
                onClick={() => handleSelectContext(ctx.id)}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  active
                    ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                <p className="text-xs font-semibold">{ctx.label}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{ctx.sub}</p>
              </button>
            );
          })}
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[#60a5fa]">
              {CONTEXTS[store.context].label} rules
            </span>
            <span className="font-mono text-[var(--text-muted)]">
              Arena: {formatArenaTitle(store.arena)}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-snug">
            {CONTEXTS[store.context].avoidNote}
          </p>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            onClick={handleToggleLowMana}
            className="w-full p-3 rounded-xl bg-[var(--surface-0)] flex items-center justify-between text-left"
          >
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Low mana mode (Beru)
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Short sleep -&gt; 2 sets @ RIR 2-3 (no failure)
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                store.lowMana
                  ? "bg-[#8b5cf6]/25 text-[#c4b5fd]"
                  : "bg-[var(--surface-2)] text-[var(--text-muted)]"
              }`}
            >
              {store.lowMana ? "On" : "Off"}
            </span>
          </button>

          <button
            onClick={handleToggleDebloat}
            className="w-full p-3 rounded-xl bg-[var(--surface-0)] flex items-center justify-between text-left"
          >
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                36h de-bloat mode (Tusk)
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Highlights hydration &amp; lean food guard
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                store.debloatMode
                  ? "bg-[#f59e0b]/20 text-[#fbbf24]"
                  : "bg-[var(--surface-2)] text-[var(--text-muted)]"
              }`}
            >
              {store.debloatMode ? "On" : "Off"}
            </span>
          </button>

          <div className="w-full p-3 rounded-xl bg-[var(--surface-0)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-[#60a5fa]" />
              <div>
                <p className="text-xs font-medium text-[var(--text-primary)]">Sound cues</p>
                <p className="text-[11px] text-[var(--text-muted)]">Set timer chime &amp; completion tones</p>
              </div>
            </div>
            <MuteToggle />
          </div>
        </div>
      </SheetModal>
    </div>
  );
}
