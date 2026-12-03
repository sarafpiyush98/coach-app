"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { ChevronDown, ChevronRight, Scale, X } from "lucide-react";
import { DailyQuestModal, PenaltyQuestCard } from "@/components/daily-quest-modal";
import { ActiveBossCard } from "@/components/deck/ActiveBossCard";
import { DeckModals } from "@/components/deck/DeckModals";
import { FuelCard } from "@/components/deck/FuelCard";
import { formatSplitTitle, GateCard } from "@/components/deck/GateCard";
import { ReadingCard } from "@/components/deck/ReadingCard";
import { VitalsStrip } from "@/components/deck/VitalsStrip";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";

const CombatSheet = dynamic(
  () => import("@/components/combat-sheet").then((m) => m.CombatSheet),
  { ssr: false }
);
const FuelSheet = dynamic(
  () => import("@/components/fuel-sheet").then((m) => m.FuelSheet),
  { ssr: false }
);
const MealPlanSheet = dynamic(
  () => import("@/components/meal-plan-sheet").then((m) => m.MealPlanSheet),
  { ssr: false }
);
const ReadingSheet = dynamic(
  () => import("@/components/reading-sheet").then((m) => m.ReadingSheet),
  { ssr: false }
);
const WeeklyDebriefModal = dynamic(
  () => import("@/components/weekly-debrief-modal").then((m) => m.WeeklyDebriefModal),
  { ssr: false }
);
import {
  CONTEXTS,
  DEFAULT_WEEKLY_MEAL_PLAN,
  getPrescribedWorkout,
  getTodayWeekdayKey,
  normalizeGateRankInput,
  resolveExerciseProgressKey,
  type ContextId,
} from "@/lib/monarch-catalog";
import {
  computeDailyQuestStatus,
  computeDeloadAdvisory,
  computeDungeonRaidState,
  computeMovementStepEquiv,
  computePenaltyQuestStatus,
  computePlayerIdentity,
  computeReadingStreak,
  computeStreakAndCombo,
  computeWeeklyAvgKcal,
  computeWeeklyCalorieBank,
  computeWeeklyDebrief,
  computeWeeklyTraining,
  computeWorkoutBossDamage,
  createEmptyDay,
  EPOCH_BASELINE_KG,
  getAmbientShadow,
  getDailyReadingPages,
  getDailyTotals,
  getLastWorkoutEffort,
  getTodayKey,
  isActiveSessionAliveForDate,
  isBellionUnlocked,
  levelFromMonarchXp,
  MOVEMENT_PRESETS,
  useMonarchStore,
  type DailyQuestId,
  type FatigueBand,
  type MovementKind,
  type PenaltyQuestChoice,
} from "@/lib/monarch-store";
import {
  playDailyQuestOpen,
  playLevelUp,
  playQuestComplete,
  playShadowArise,
  playSystemPing,
} from "@/lib/sounds";
import {
  getNativeHealthConnectStatus,
  isNativeApk,
  requestNativeHealthConnectPermissions,
  syncNativeHealthConnect,
} from "@/lib/native-bridge";
import { useTodayKey } from "@/lib/use-today-key";
import { DEFAULT_EMA_ALPHA, recomputeWeightTrend, shiftDateKey } from "@/lib/weight-engine";

const noopSubscribe = () => () => {};

function nowEpochMs(): number {
  return Date.now();
}

function dateKeyToLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (y && m && d) {
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  return new Date();
}

export default function CommandDeckPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const spawnFloat = useSystemFxStore((s) => s.spawnFloat);

  const hasHydrated = useMonarchStore((s) => s.hasHydrated);
  const webhookUrl = useMonarchStore((s) => s.webhookUrl);
  const syncWithLedger = useMonarchStore((s) => s.syncWithLedger);
  const systemModalOpen = useSystemFxStore((s) =>
    Boolean(s.gateClearedModal || s.levelUpModal || s.ariseModal)
  );
  const maybeAutoDetectContext = useMonarchStore((s) => s.maybeAutoDetectContext);
  const setContext = useMonarchStore((s) => s.setContext);
  const clearSurvivalFloor = useMonarchStore((s) => s.clearSurvivalFloor);
  const logFoodPreset = useMonarchStore((s) => s.logFoodPreset);
  const lockDinnerSkip = useMonarchStore((s) => s.lockDinnerSkip);
  const claimDailyQuestSweep = useMonarchStore((s) => s.claimDailyQuestSweep);
  const dismissCoachBanner = useMonarchStore((s) => s.dismissCoachBanner);

  const [combatOpen, setCombatOpen] = useState(false);
  const [fuelSheetOpen, setFuelSheetOpen] = useState(false);
  const [mealPlanOpen, setMealPlanOpen] = useState(false);
  const [readingSheetOpen, setReadingSheetOpen] = useState(false);
  const [readingSheetMode, setReadingSheetMode] = useState<"update" | "add">("update");
  const [stepsSheetOpen, setStepsSheetOpen] = useState(false);
  const [contextSheetOpen, setContextSheetOpen] = useState(false);
  const [dailyQuestOpen, setDailyQuestOpen] = useState(false);
  const [dailyQuestMode, setDailyQuestMode] = useState<"briefing" | "complete">("briefing");
  const [weeklyDebriefOpen, setWeeklyDebriefOpen] = useState(false);
  const [weightEditorOpen, setWeightEditorOpen] = useState(false);
  const [changeSplitOpen, setChangeSplitOpen] = useState(false);
  const [syncingLedger, setSyncingLedger] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => nowEpochMs());
  const handledUrlRef = useRef(false);
  const autoOpenedQuestDayRef = useRef<string | null>(null);
  const autoClaimedSweepDayRef = useRef<string | null>(null);
  const nativeApk = useSyncExternalStore(
    noopSubscribe,
    () => isNativeApk(),
    () => false
  );

  const todayKey = useTodayKey();
  const refDate = useMemo(() => dateKeyToLocalNoon(todayKey), [todayKey]);
  const today = store.days[todayKey] ?? createEmptyDay(todayKey);
  const totals = getDailyTotals(today, store.kcalTarget, store.proteinTargetG);
  const weekly = useMemo(
    () => computeWeeklyTraining(store.days, refDate),
    [store.days, refDate]
  );
  const weeklyAvgKcal = useMemo(
    () => computeWeeklyAvgKcal(store.days, refDate),
    [store.days, refDate]
  );
  const calorieBank = useMemo(
    () => computeWeeklyCalorieBank(store.days, store.kcalTarget, refDate),
    [store.days, store.kcalTarget, refDate]
  );
  const deload = useMemo(
    () => computeDeloadAdvisory(store.days, store.lastDeloadDate, refDate),
    [store.days, store.lastDeloadDate, refDate]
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
  const directive = getAmbientShadow(store, refDate);
  const penaltyStatus = useMemo(
    () => computePenaltyQuestStatus(store.days, refDate),
    [store.days, refDate]
  );
  const weeklyDebrief = useMemo(() => {
    const debriefDate = todayKey === getTodayKey() ? new Date() : refDate;
    return computeWeeklyDebrief(
      {
        days: store.days,
        rawWeight: store.rawWeight,
        weightEma: store.weightEma,
        lastDebriefWeekKey: store.lastDebriefWeekKey,
      },
      debriefDate
    );
  }, [store.days, store.rawWeight, store.weightEma, store.lastDebriefWeekKey, todayKey, refDate]);
  const streakSummary = useMemo(
    () => computeStreakAndCombo(store.days, refDate),
    [store.days, refDate]
  );
  const bellionUnlocked = useMemo(
    () =>
      isBellionUnlocked({
        legacyXp: store.legacyXp,
        earnedXp: store.earnedXp,
        weightEma: store.weightEma,
      }),
    [store.legacyXp, store.earnedXp, store.weightEma]
  );
  const lvl = useMemo(
    () => levelFromMonarchXp(store.legacyXp + store.earnedXp),
    [store.legacyXp, store.earnedXp]
  );
  const identity = useMemo(
    () =>
      computePlayerIdentity(
        {
          legacyXp: store.legacyXp,
          earnedXp: store.earnedXp,
          days: store.days,
          legacyWorkouts: store.legacyWorkouts,
          extractedShadowIds: store.extractedShadowIds,
          lowMana: store.lowMana,
          totalPrs: store.totalPrs,
          goldSpent: store.goldSpent,
          benchBest: store.benchBest,
          exerciseLogs: store.exerciseLogs,
          bestActiveStreak: store.bestActiveStreak,
          equippedTitleId: store.equippedTitleId,
          unlockedThemeIds: store.unlockedThemeIds,
          activeThemeId: store.activeThemeId,
        },
        refDate
      ),
    [
      store.legacyXp,
      store.earnedXp,
      store.days,
      store.legacyWorkouts,
      store.extractedShadowIds,
      store.lowMana,
      store.totalPrs,
      store.goldSpent,
      store.benchBest,
      store.exerciseLogs,
      store.bestActiveStreak,
      store.equippedTitleId,
      store.unlockedThemeIds,
      store.activeThemeId,
      refDate,
    ]
  );
  const raid = useMemo(
    () => computeDungeonRaidState(store.days, todayKey),
    [store.days, todayKey]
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
    () => computeReadingStreak(store.days, readingMin, refDate),
    [store.days, readingMin, refDate]
  );
  const dailyQuest = useMemo(
    () => computeDailyQuestStatus(today, totals, readingMin, store.stepTarget || 12000),
    [today, totals, readingMin, store.stepTarget]
  );

  const todayWeekday = getTodayWeekdayKey(refDate);
  const weeklyPlan = store.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN;
  const todayPlan = weeklyPlan[todayWeekday];
  const dinnerOutMode = Boolean(
    today.dinnerOutMode ?? (todayPlan?.dinnerOut && !today.dinnerSkipped)
  );

  const mesocycleBlock = store.mesocycleBlock ?? "block_1";
  const activeResumeProgress = useMemo(() => {
    const sess = store.activeSession;
    if (!sess || !isActiveSessionAliveForDate(sess, todayKey)) return null;
    const exercises = getPrescribedWorkout(sess.arena, sess.split, sess.gateRank, mesocycleBlock);
    const extraSetsByEx = sess.extraSetsByEx ?? {};
    const bonusList = sess.bonusExercises ?? [];
    const totalSets =
      exercises.reduce((acc, ex) => {
        const base = store.swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
        return acc + Math.max(1, Math.min(6, base + (extraSetsByEx[ex.id] ?? 0)));
      }, 0) + bonusList.reduce((acc, b) => acc + b.sets.length, 0);
    const checkedSets =
      exercises.reduce((acc, ex) => {
        const base = store.swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
        const c = Math.max(1, Math.min(6, base + (extraSetsByEx[ex.id] ?? 0)));
        return acc + (sess.completedSets[ex.id] ?? []).slice(0, c).filter(Boolean).length;
      }, 0) + bonusList.reduce((acc, b) => acc + b.sets.filter((s) => s.done).length, 0);
    if (checkedSets === 0) return null;
    return { checkedSets, totalSets };
  }, [store.activeSession, store.swappedExercises, mesocycleBlock, todayKey]);

  const yesterdayRec = store.days[shiftDateKey(todayKey, -1)];
  const isOvernightFasting =
    !today.dinnerSkipped &&
    today.foods.length === 0 &&
    Boolean(yesterdayRec?.dinnerSkipped);

  // Lightweight 60s clock for OMAD fasting duration & afternoon nudge
  const needsMinuteClock =
    (today.dinnerSkipped && !dinnerOutMode) ||
    isOvernightFasting ||
    (store.context === "cg_home" &&
      !today.workouts.length &&
      !today.movements.length &&
      !today.survivalFloorCleared);
  useEffect(() => {
    if (!needsMinuteClock) return;
    const id = setInterval(() => setNowMs(nowEpochMs()), 60_000);
    return () => clearInterval(id);
  }, [needsMinuteClock]);

  // Auto-pop [ ! QUEST INFO ] once per day after hydration (unless launched via shortcut or system modal open)
  useEffect(() => {
    if (!hasHydrated || systemModalOpen || typeof window === "undefined") return;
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
  }, [hasHydrated, systemModalOpen, todayKey, dailyQuest.allDone]);

  // Award +50 XP Daily Sweep Bonus when all 5 Daily Quests hit 5/5 (defer while system modal open)
  useEffect(() => {
    if (!hasHydrated || systemModalOpen || !dailyQuest.allDone || today.dailyQuestSweepXpAwarded) {
      return;
    }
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
    systemModalOpen,
    todayKey,
    dailyQuest.allDone,
    today.dailyQuestSweepXpAwarded,
    claimDailyQuestSweep,
    spawnFloat,
  ]);

  // Fresh-APK cloud snapshot auto-restore when local store has no completed workouts/lifts yet
  useEffect(() => {
    if (!hasHydrated || !webhookUrl.trim() || typeof window === "undefined") return;
    try {
      if (window.sessionStorage.getItem("monarch-auto-restore-checked")) return;
    } catch {
      // ignore sessionStorage errors
    }
    const snap = useMonarchStore.getState();
    const totalWorkouts = Object.values(snap.days ?? {}).reduce(
      (sum, d) => sum + (d?.workouts?.length ?? 0),
      0
    );
    const loggedExercises = Object.keys(snap.exerciseLogs ?? {}).length;
    if (totalWorkouts === 0 && loggedExercises <= 1) {
      snap
        .restoreSnapshotFromLedger()
        .then((res) => {
          try {
            window.sessionStorage.setItem("monarch-auto-restore-checked", "1");
          } catch {
            // ignore sessionStorage errors
          }
          if (res.ok) {
            addToast({
              title: "CLOUD BACKUP RESTORED",
              message: res.message,
              variant: "success",
            });
          }
        })
        .catch(() => {});
    } else {
      try {
        window.sessionStorage.setItem("monarch-auto-restore-checked", "1");
      } catch {
        // ignore sessionStorage errors
      }
    }
  }, [hasHydrated, webhookUrl, addToast]);

  useEffect(() => {
    if (!hasHydrated) return;
    maybeAutoDetectContext();
  }, [hasHydrated, maybeAutoDetectContext]);

  // Silent 2-way Google Sheet Ledger sync on mount, return from background, and reconnect (web only; APK uses direct Health Connect + silent cloud backup)
  useEffect(() => {
    if (!hasHydrated || !webhookUrl.trim() || isNativeApk()) return;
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
    if (!hasHydrated || handledUrlRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const quick = params.get("quick");
    const ctxParam = params.get("context") as ContextId | null;
    const sheet = params.get("sheet");
    if (!quick && !ctxParam && !sheet) return;
    handledUrlRef.current = true;

    if (ctxParam && CONTEXTS[ctxParam]) setContext(ctxParam);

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
        message: "470 kcal · 50g P · HSR corridor",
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

    if (sheet === "gate") requestAnimationFrame(() => setCombatOpen(true));
    window.history.replaceState({}, "", "/");
  }, [hasHydrated, setContext, clearSurvivalFloor, logFoodPreset, lockDinnerSkip, addToast]);

  function handleClear5mFloor(coords?: { x?: number; y?: number }) {
    const hadFloorOrWorkout = today.survivalFloorCleared || today.workouts.length > 0;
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
    const dmg = hadFloorOrWorkout ? 0 : 1800;
    playQuestComplete();
    spawnFloat({
      text:
        dmg > 0
          ? `-${dmg.toLocaleString()} BOSS DMG · +${res.xpAwarded} XP`
          : `+${res.xpAwarded} XP`,
      tone: "green",
      x: coords?.x,
      y: coords?.y,
    });
    addToast({
      title: "E-RANK SURVIVAL FLOOR CLEARED",
      message:
        dmg > 0
          ? `-${dmg.toLocaleString()} BOSS DMG · +${res.xpAwarded} XP`
          : `No-Skip chain protected · +${res.xpAwarded} XP`,
      variant: "success",
    });
  }

  function handleQuickMove(
    kind: MovementKind,
    coords?: { x?: number; y?: number },
    targetDateKey?: string
  ) {
    const res = store.logQuickMovement(kind, targetDateKey);
    const dmg = res.bossDamageDealt;
    playQuestComplete();
    spawnFloat({
      text:
        dmg > 0
          ? `-${dmg.toLocaleString()} BOSS DMG · +${res.xpAwarded} XP`
          : `+${res.xpAwarded} XP`,
      tone: "green",
      x: coords?.x,
      y: coords?.y,
    });
    const isBackfill = Boolean(targetDateKey && targetDateKey !== todayKey);
    addToast({
      title: `${MOVEMENT_PRESETS[kind].label.toUpperCase()} LOGGED${isBackfill ? ` (${targetDateKey})` : ""}`,
      message:
        dmg > 0
          ? `-${dmg.toLocaleString()} BOSS DMG · +${res.xpAwarded} XP`
          : `+${res.xpAwarded} XP`,
      variant: "success",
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

  function handleDirectiveAction() {
    if (!directive?.actionKind) return;
    if (directive.actionKind === "seal_whey") handleFoodChip("whey_skyr_seal");
    else if (directive.actionKind === "lock_skip") handleLockDinnerSkip();
    else if (directive.actionKind === "floor_5m") handleClear5mFloor();
    else if (directive.actionKind === "debloat_food") handleFoodChip("hotel_debloat");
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

  function handleClearPenaltyQuest(
    choice: PenaltyQuestChoice,
    label: string,
    coords?: { x?: number; y?: number }
  ) {
    const res = store.clearPenaltyQuest(choice);
    if (res.alreadyCleared) return;
    playShadowArise();
    spawnFloat({
      text: `+${res.xpAwarded} XP STREAK RESTORED`,
      tone: "gold",
      x: coords?.x,
      y: coords?.y,
    });
    addToast({
      title: "PENALTY QUEST CLEARED",
      message: `${label} logged · +${res.xpAwarded} XP · Streak restored`,
      variant: "success",
    });
  }

  function handleDailyQuestAction(id: DailyQuestId) {
    if (id === "gate") setCombatOpen(true);
    else if (id === "protein") setFuelSheetOpen(true);
    else if (id === "omad") handleLockDinnerSkip();
    else if (id === "reading") {
      setReadingSheetMode(activeBook ? "update" : "add");
      setReadingSheetOpen(true);
    } else if (id === "steps") setStepsSheetOpen(true);
  }

  async function handleTapSync() {
    if (syncingLedger) return;
    setSyncingLedger(true);
    try {
      if (isNativeApk()) {
        const hcStatus = getNativeHealthConnectStatus();
        if (hcStatus.sdkStatus === "apk_update_required") {
          addToast({
            title: "APK INSTALL REQUIRED",
            message:
              "OTA updated the UI, but Health Connect needs Monarch-v3.6.4.apk installed once.",
            variant: "warning",
            duration: 3600,
          });
          return;
        }
        let hcPulled = false;
        if (hcStatus.grantedCount > 0) {
          syncNativeHealthConnect(14);
          hcPulled = true;
        } else {
          requestNativeHealthConnectPermissions();
        }
        const syncRes = await syncWithLedger();
        const backupRes = await useMonarchStore.getState().backupSnapshotToLedger();
        if (syncRes.ok && backupRes.ok) {
          playSystemPing();
          addToast({
            title: hcPulled ? "HEALTH CONNECT + LEDGER SYNCED" : "LEDGER + BACKUP SYNCED",
            message: hcPulled
              ? "Synced Health Connect, MONARCH_LEDGER, and Drive backup."
              : "Synced MONARCH_LEDGER and Drive backup (grant Health Connect for steps/sleep).",
            variant: "success",
            duration: 2600,
          });
        } else {
          const failureReason = !syncRes.ok
            ? `Ledger sync: ${syncRes.message}`
            : `Drive backup: ${backupRes.message}`;
          addToast({
            title: "CLOUD SYNC ISSUE",
            message: hcPulled
              ? `Health Connect pulled locally, but ${failureReason}`
              : failureReason,
            variant: "warning",
            duration: 3600,
          });
        }
        return;
      }

      const res = await syncWithLedger();
      if (res.ok) {
        playSystemPing();
        addToast({
          title: "LEDGER SYNCED",
          message: res.message,
          variant: "success",
          duration: 2000,
        });
      } else {
        addToast({
          title: "SYNC STATUS",
          message: res.message,
          variant: "warning",
          duration: 2600,
        });
      }
    } finally {
      setSyncingLedger(false);
    }
  }

  const hasPendingSync = nativeApk ? false : (store.pendingSyncDates?.length ?? 0) > 0;
  const { rawSteps, sportStepEquiv, effectiveSteps } = computeMovementStepEquiv(today);
  const workoutDoneToday =
    today.survivalFloorCleared ||
    today.workouts.length > 0 ||
    today.movements.length > 0 ||
    effectiveSteps >= 8000;
  const wfhStasisAlert = Boolean(
    store.context === "cg_home" &&
      new Date(nowMs).getHours() >= 14 &&
      effectiveSteps < 2500 &&
      !today.workouts.length &&
      !today.movements.length &&
      !today.survivalFloorCleared
  );
  const actionableDirective = directive && directive.soldier !== "Igris" ? directive : null;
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
  const rawVsEmaDelta = weightTrend.rawVsEmaDeltaKg;
  const fastingAnchorIso =
    today.dinnerSkipped && !dinnerOutMode
      ? today.omadSealedAtIso ?? today.foods[today.foods.length - 1]?.timeIso ?? null
      : isOvernightFasting
        ? yesterdayRec?.omadSealedAtIso ??
          yesterdayRec?.foods?.[yesterdayRec.foods.length - 1]?.timeIso ??
          null
        : null;
  const fastingMinutes = fastingAnchorIso
    ? Math.max(0, Math.floor((nowMs - new Date(fastingAnchorIso).getTime()) / 60_000))
    : null;
  const fastingLabel =
    fastingMinutes !== null ? `${Math.floor(fastingMinutes / 60)}h ${fastingMinutes % 60}m` : null;

  const armorBroken = Boolean(today.dinnerSkipped || totals.proteinG >= 140);
  const splitTitle = formatSplitTitle(store.split);
  const estDamage = useMemo(() => {
    const normRank = normalizeGateRankInput(store.gateRank as string);
    const prescribed = getPrescribedWorkout(store.arena, store.split, normRank, mesocycleBlock);
    let estSets = 0;
    let estTonnage = 0;
    for (const ex of prescribed) {
      const isSwapped = Boolean(store.swappedExercises[ex.id]);
      const sets = isSwapped ? ex.swap.sets : ex.sets;
      const repsStr = isSwapped ? ex.swap.reps : ex.reps;
      const repsMatch = repsStr.match(/\d+/);
      const repCount = repsMatch ? parseInt(repsMatch[0], 10) : 8;
      const progKey = resolveExerciseProgressKey(ex, isSwapped);
      const loggedW = store.exerciseLogs?.[progKey]?.lastWeightKg;
      const defaultW = isSwapped ? (ex.swap.defaultWeightKg ?? 0) : (ex.defaultWeightKg ?? 0);
      const bw = isSwapped ? ex.swap.bodyweightOnly : ex.bodyweightOnly;
      const w = bw ? 0 : (loggedW && loggedW > 0 ? loggedW : defaultW);
      estSets += sets;
      estTonnage += sets * repCount * w;
    }
    return computeWorkoutBossDamage(
      {
        id: "est",
        timeIso: "",
        split: store.split,
        arena: store.arena,
        gateRank: normRank,
        setsCompleted: estSets,
        tonnageKg: Math.round(estTonnage),
        xpAwarded: 0,
      },
      armorBroken
    ).damage;
  }, [store.arena, store.split, store.gateRank, mesocycleBlock, store.swappedExercises, store.exerciseLogs, armorBroken]);

  const fatigueChipStyle: Record<FatigueBand, string> = {
    FRESH: "bg-[#22c55e]/12 border-[#22c55e]/40 text-[#4ade80]",
    STEADY: "bg-[#00d4ff]/12 border-[#00d4ff]/40 text-[#67e8f9]",
    STRAINED: "bg-[#f59e0b]/15 border-[#f59e0b]/45 text-[#fbbf24]",
    CRITICAL: "bg-[#ef4444]/15 border-[#ef4444]/45 text-[#fca5a5]",
  };

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-5 pt-3 pb-24 space-y-3">
      {/* 1. SOLO LEVELING PLAYER CHROME + SYSTEM STATUS STRIP + DAILY QUEST */}
      <div className="space-y-2.5">
        {/* Row 1: Top Utility Bar */}
        <header className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold tracking-wider uppercase text-[var(--text-primary)] shrink-0">
              MONARCH
            </h1>
            <button
              onClick={() => setContextSheetOpen(true)}
              className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
            >
              <span>{CONTEXTS[store.context].shortLabel}</span>
              <ChevronDown size={11} />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleTapSync}
              disabled={syncingLedger}
              className="h-9 w-9 rounded-full bg-[var(--surface-1)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] flex items-center justify-center transition-colors shrink-0 disabled:opacity-60"
              aria-label={
                nativeApk
                  ? "Health Connect and cloud backup - tap to sync"
                  : hasPendingSync
                    ? `Sync ledger (${store.pendingSyncDates.length} pending)`
                    : "Ledger synced - tap to sync"
              }
              title={
                syncingLedger
                  ? nativeApk
                    ? "Syncing Health Connect..."
                    : "Syncing ledger..."
                  : nativeApk
                    ? "Health Connect + Cloud Backup - tap to sync now"
                    : hasPendingSync
                      ? `${store.pendingSyncDates.length} pending day(s) - tap to sync`
                      : "Synced - tap to sync now"
              }
            >
              <span
                className={`w-2 h-2 rounded-full transition-colors ${
                  syncingLedger
                    ? "bg-[var(--sys-accent)] animate-pulse"
                    : hasPendingSync
                      ? "bg-[#f59e0b] shadow-[0_0_6px_rgba(245,158,11,0.65)]"
                      : "bg-[#22c55e] shadow-[0_0_6px_rgba(34,197,94,0.55)]"
                }`}
              />
            </button>

            <button
              onClick={() => setWeightEditorOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--surface-1)] border border-[var(--border-subtle)] font-mono tabular-nums text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-accent)] transition-colors whitespace-nowrap shrink-0"
              title={`Trend ${store.weightEma} kg · Raw ${store.rawWeight} kg`}
            >
              <Scale size={11} className="text-[var(--text-secondary)]" />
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
          </div>
        </header>

        {/* Row 2: Dedicated Solo Leveling Player Level Strip */}
        {!hasHydrated ? (
          <div
            className="sys-panel rounded-xl px-3 py-2.5 space-y-2 animate-pulse"
            aria-label="Loading hunter status"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span
                  className="font-[family-name:var(--font-rajdhani)] text-base font-bold leading-none shrink-0"
                  style={{ color: "var(--sys-accent)" }}
                >
                  LV. --
                </span>
                <span className="h-4 w-16 rounded bg-[var(--surface-2)]" />
                <span className="h-3.5 w-24 rounded bg-[var(--surface-2)]" />
              </div>
              <div className="shrink-0 flex items-center gap-1.5">
                <span className="h-5 w-14 rounded-full bg-[var(--surface-2)]" />
                <span className="h-5 w-20 rounded-full bg-[var(--surface-2)]" />
              </div>
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-[var(--surface-2)]" />
              <div className="flex items-center justify-between gap-2">
                <span className="h-2.5 w-24 rounded bg-[var(--surface-2)]" />
                <span className="h-2.5 w-20 rounded bg-[var(--surface-2)]" />
              </div>
            </div>
          </div>
        ) : (
        <div className="sys-panel rounded-xl px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <Link
              href="/status"
              className="flex items-center gap-1.5 min-w-0 flex-1"
              title={`LV. ${lvl.level} · ${lvl.rank.title} · ${identity.jobClass} · Hunter Status`}
            >
              <span
                className="font-[family-name:var(--font-rajdhani)] text-base font-bold leading-none shrink-0"
                style={{ color: "var(--sys-accent)" }}
              >
                LV. {lvl.level}
              </span>
              <span
                className="px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold uppercase shrink-0"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.4)",
                  color: "var(--sys-accent)",
                }}
              >
                {lvl.rank.title}
              </span>
              <span className="truncate min-w-0 text-[11px] font-medium text-[var(--text-secondary)]">
                {identity.jobClass}
              </span>
            </Link>

            <div className="shrink-0 flex items-center gap-1.5">
              <Link
                href="/status#store"
                className="px-2 py-0.5 rounded-full bg-[#f59e0b]/12 border border-[#f59e0b]/40 font-mono tabular-nums text-[10px] font-semibold text-[#fbbf24] hover:bg-[#f59e0b]/20 transition-colors whitespace-nowrap"
                title="Open System Store"
              >
                {identity.goldBalance.toLocaleString()} G
              </Link>
              <span
                className={`px-2 py-0.5 rounded-full border font-mono tabular-nums text-[10px] font-semibold whitespace-nowrap ${
                  fatigueChipStyle[identity.fatigueBand]
                }`}
                title={`Fatigue ${identity.fatigueScore}/100 · ${identity.fatigueBand}`}
              >
                FATIGUE {identity.fatigueScore}
              </span>
            </div>
          </div>

          <Link href="/status" className="block space-y-1 group">
            <div className="h-1.5 w-full rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                className="h-full progress-blue mana-bar-fill transition-all duration-500"
                style={{ width: `${Math.max(4, Math.round(lvl.progress))}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-[var(--text-muted)] group-hover:text-[var(--text-secondary)] transition-colors">
              <span className="truncate min-w-0">
                XP {lvl.xpIntoLevel}/{lvl.currentLevelXp} · {streakSummary.comboMultiplier}x
              </span>
              <span className="shrink-0">
                {lvl.xpNeeded} XP to LV.{lvl.level + 1}
              </span>
            </div>
          </Link>
        </div>
        )}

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
              : "sys-panel hover:border-[var(--border-accent)]"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-widest shrink-0 ${
                dailyQuest.allDone ? "text-[#4ade80]" : ""
              }`}
              style={dailyQuest.allDone ? undefined : { color: "var(--sys-accent)" }}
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
            <span
              className={dailyQuest.allDone ? "text-[#4ade80] font-semibold" : "font-semibold"}
              style={dailyQuest.allDone ? undefined : { color: "var(--sys-accent)" }}
            >
              {dailyQuest.completedCount}/{dailyQuest.totalCount}
            </span>
            <ChevronRight size={13} className="text-[var(--text-muted)]" />
          </div>
        </motion.button>
      </div>

      {/* 2. ACTIVE DUNGEON BOSS ENCOUNTER (HERO CENTERPIECE) */}
      <ActiveBossCard
        raid={raid}
        armorBroken={armorBroken}
        splitTitle={splitTitle}
        estDamage={estDamage}
        activeResume={activeResumeProgress}
        workoutDoneToday={workoutDoneToday}
        changeSplitOpen={changeSplitOpen}
        onEnterGate={() => setCombatOpen(true)}
        onToggleChangeSplit={() => setChangeSplitOpen((v) => !v)}
      />

      {/* 3. TACTICAL LOADOUT & QUICK STRIKE */}
      <GateCard
        today={today}
        weekly={weekly}
        igrisShieldedThisWeek={streakSummary.igrisShieldedThisWeek}
        bellionUnlocked={bellionUnlocked}
        workoutDoneToday={workoutDoneToday}
        switchOpen={changeSplitOpen}
        onClear5mFloor={handleClear5mFloor}
        onQuickMove={handleQuickMove}
      />

      {/* OPTIONAL ACTIONABLE SYSTEM BANNERS */}
      {((penaltyStatus.active && !penaltyStatus.clearedToday) ||
        weeklyDebrief.shouldPromptBanner ||
        store.coachBanner.trim() ||
        sleepLowAlert ||
        fatigueGuardAlert ||
        wfhStasisAlert ||
        deload.recommended ||
        actionableDirective) && (
        <div className="space-y-2.5">
          {penaltyStatus.active && !penaltyStatus.clearedToday && (
            <PenaltyQuestCard
              missedDateKey={penaltyStatus.missedDateKey}
              onClear={handleClearPenaltyQuest}
            />
          )}
          {weeklyDebrief.shouldPromptBanner && (
            <div
              className="rounded-2xl px-4 py-3 border flex items-center justify-between gap-2.5"
              style={{
                backgroundColor: "rgba(var(--sys-rgb), 0.1)",
                borderColor: "rgba(var(--sys-rgb), 0.42)",
              }}
            >
              <div className="min-w-0">
                <p
                  className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider truncate"
                  style={{ color: "var(--sys-accent)" }}
                >
                  SOVEREIGN WEEKLY DEBRIEF READY
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {weeklyDebrief.coreGatesCleared}/3 core gates · {weeklyDebrief.totalWorkouts} sessions · {weeklyDebrief.weightEmaKg} kg EMA
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    playSystemPing();
                    setWeeklyDebriefOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: "var(--sys-accent-2)",
                    borderColor: "rgba(var(--sys-rgb), 0.55)",
                    color: "var(--sys-cta-fg, #ffffff)",
                  }}
                >
                  Open Report
                </button>
                <button
                  type="button"
                  onClick={() => store.dismissWeeklyDebrief(weeklyDebrief.weekKey)}
                  className="w-7 h-7 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="Dismiss weekly debrief banner"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          )}
          {wfhStasisAlert && (
            <button
              type="button"
              onClick={(e) => handleQuickMove("brisk_walk", { x: e.clientX, y: e.clientY })}
              className="w-full rounded-2xl px-4 py-3 border flex items-center justify-between gap-2 text-left transition-colors hover:opacity-90"
              style={{
                backgroundColor: "rgba(var(--sys-rgb), 0.09)",
                borderColor: "rgba(var(--sys-rgb), 0.35)",
              }}
            >
              <span className="text-xs font-medium" style={{ color: "var(--sys-accent)" }}>
                WFH Stasis · 0 commute steps -&gt; 10m CG Loop Walk (+25 XP / +3k eq)
              </span>
              <ChevronRight size={14} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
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

      {/* 4. TODAY'S VITALS STRIP & RITUALS */}
      <VitalsStrip
        todayKey={todayKey}
        today={today}
        totals={totals}
        rawSteps={rawSteps}
        sportStepEquiv={sportStepEquiv}
        effectiveSteps={effectiveSteps}
        stepTarget={store.stepTarget}
        onOpenSteps={() => setStepsSheetOpen(true)}
        onOpenFuel={() => setFuelSheetOpen(true)}
        onToggleRitual={handleRitual}
      />

      {/* 5. FUEL CARD */}
      <FuelCard
        todayKey={todayKey}
        today={today}
        totals={totals}
        weeklyAvgKcal={weeklyAvgKcal}
        calorieBank={calorieBank}
        dinnerOutMode={dinnerOutMode}
        fastingLabel={fastingLabel}
        onOpenFuelSheet={() => setFuelSheetOpen(true)}
        onOpenMealPlan={() => setMealPlanOpen(true)}
        onFoodChip={handleFoodChip}
        onLockDinnerSkip={handleLockDinnerSkip}
      />

      {/* 5. READING CARD */}
      <ReadingCard
        today={today}
        activeBook={activeBook}
        todayPages={todayPages}
        readingMin={readingMin}
        readingDone={readingDone}
        readingStreak={readingStreak}
        onOpenReadingSheet={(mode) => {
          setReadingSheetMode(mode);
          setReadingSheetOpen(true);
        }}
      />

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
        penaltyStatus={penaltyStatus}
        onClearPenaltyQuest={handleClearPenaltyQuest}
      />
      {weeklyDebriefOpen && (
        <WeeklyDebriefModal
          open
          onClose={() => setWeeklyDebriefOpen(false)}
        />
      )}
      {combatOpen && (
        <CombatSheet open onClose={() => setCombatOpen(false)} />
      )}
      {fuelSheetOpen && (
        <FuelSheet open onClose={() => setFuelSheetOpen(false)} />
      )}
      {mealPlanOpen && (
        <MealPlanSheet open onClose={() => setMealPlanOpen(false)} />
      )}
      {readingSheetOpen && (
        <ReadingSheet
          open
          onClose={() => setReadingSheetOpen(false)}
          initialMode={readingSheetMode}
        />
      )}

      <DeckModals
        todayKey={todayKey}
        samsungSteps={rawSteps}
        weightTrend={weightTrend}
        weightEditorOpen={weightEditorOpen}
        onCloseWeight={() => setWeightEditorOpen(false)}
        stepsSheetOpen={stepsSheetOpen}
        onCloseSteps={() => setStepsSheetOpen(false)}
        contextSheetOpen={contextSheetOpen}
        onCloseContext={() => setContextSheetOpen(false)}
        onQuickMove={handleQuickMove}
        onToggleLowMana={handleToggleLowMana}
      />
    </div>
  );
}
