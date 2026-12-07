"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Copy,
  RefreshCw,
  Scale,
  HeartPulse,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Sparkles,
  AlertTriangle,
  Wind,
} from "lucide-react";
import {
  DailyQuestModal,
  RecoveryGateCard,
} from "@/components/daily-quest-modal";
import { ActiveBossCard } from "@/components/deck/ActiveBossCard";
import { ActiveResumeBanner } from "@/components/deck/ActiveResumeBanner";
import {
  DeckModals,
  type DeckModalKind,
} from "@/components/deck/DeckModals";
import { FuelCard } from "@/components/deck/FuelCard";
import { FiveMinFloorModal } from "@/components/deck/FiveMinFloorModal";
import { formatArenaTitle, formatSplitTitle } from "@/components/deck/GateCard";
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
  () =>
    import("@/components/weekly-debrief-modal").then(
      (m) => m.WeeklyDebriefModal
    ),
  { ssr: false }
);

import {
  DEFAULT_HEBE_ORDER,
  FOOD_PRESETS,
  resolveHebeOrderPresets,
  type MealSlot,
} from "@/lib/catalog/foods";
import {
  ARENAS,
  CONTEXTS,
  SPLITS,
  getPrescribedWorkout,
  type ContextId,
} from "@/lib/catalog/workouts";
import {
  checkBossWeaknessMatch,
  computeAuthoritativeReadinessAndFatigue,
  computeDungeonRaidState,
  computeFloorGatedArmorBreak,
  computePlayerIdentity,
  computeWorkoutBossDamage,
} from "@/lib/boss-engine";
import {
  buildAiCoachBrief,
  computeSystemTacticalDirective,
} from "@/lib/analytics-engine";
import {
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  MOVEMENT_PRESETS,
  computeDailyQuestStatus,
  computeDeloadAdvisory,
  computeMovementStepEquiv,
  computePenaltyQuestStatus,
  computeReadingStreak,
  computeStreakAndCombo,
  computeWeeklyCalorieBank,
  computeWeeklyDebrief,
  createEmptyDay,
  getDailyReadingPages,
  getDailyTotals,
  getFrequentFoodKeys,
  getTodayKey,
  levelFromMonarchXp,
  questFloorProteinG,
} from "@/lib/store/selectors";
import {
  isActiveSessionAliveForDate,
  useMonarchStore,
} from "@/lib/monarch-store";
import type {
  DailyQuestId,
  FiveMinFloorTrackId,
  MovementKind,
  PenaltyQuestChoice,
  WorkoutLogSummary,
} from "@/lib/store/types";
import {
  playDailyQuestOpen,
  playLevelUp,
  playOmadSeal,
  playQuestComplete,
  playSystemPing,
} from "@/lib/sounds";
import {
  getNativeHealthConnectStatus,
  isNativeApk,
  requestNativeHealthConnectPermissions,
  syncNativeHealthConnect,
} from "@/lib/native-bridge";
import { useTodayKey } from "@/lib/use-today-key";
import {
  DEFAULT_EMA_ALPHA,
  diffCalendarDays,
  recomputeWeightTrend,
  shiftDateKey,
} from "@/lib/weight-engine";
import { emitVfx } from "@/lib/vfx-bus";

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
  const maybeAutoDetectContext = useMonarchStore(
    (s) => s.maybeAutoDetectContext
  );
  const syncWeeklySplitReset = useMonarchStore(
    (s) => s.syncWeeklySplitReset
  );
  const setContext = useMonarchStore((s) => s.setContext);
  const clearSurvivalFloor = useMonarchStore((s) => s.clearSurvivalFloor);
  const logFoodPreset = useMonarchStore((s) => s.logFoodPreset);
  const lockDinnerSkip = useMonarchStore((s) => s.lockDinnerSkip);
  const claimDailyQuestSweep = useMonarchStore((s) => s.claimDailyQuestSweep);

  const [deckModal, setDeckModal] = useState<DeckModalKind>("none");
  const [briefFallbackText, setBriefFallbackText] = useState("");
  const [combatOpen, setCombatOpen] = useState(false);
  const [fuelSheetOpen, setFuelSheetOpen] = useState(false);
  const [fuelSheetDateOverride, setFuelSheetDateOverride] = useState<string | null>(null);
  const [mealPlanOpen, setMealPlanOpen] = useState(false);
  const [readingSheetOpen, setReadingSheetOpen] = useState(false);
  const [readingSheetMode, setReadingSheetMode] = useState<
    "update" | "add" | "log" | "books"
  >("log");
  const [dailyQuestOpen, setDailyQuestOpen] = useState(false);
  const [dailyQuestMode, setDailyQuestMode] = useState<"system" | "debrief">(
    "system"
  );
  const [weeklyDebriefOpen, setWeeklyDebriefOpen] = useState(false);
  const [fiveMinFloorOpen, setFiveMinFloorOpen] = useState(false);
  const [fiveMinFloorTrack, setFiveMinFloorTrack] = useState<
    FiveMinFloorTrackId | undefined
  >(undefined);
  const [queueOpen, setQueueOpen] = useState(false);
  const [syncingLedger, setSyncingLedger] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => nowEpochMs());

  const handledUrlRef = useRef(false);
  const autoClaimedSweepDayRef = useRef<string | null>(null);

  const todayKey = useTodayKey();
  const [fuelDateOverride, setFuelDateOverride] = useState<string | null>(null);
  const fuelDateKey = fuelDateOverride ?? todayKey;

  const isClientHydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );

  // Visible-only 60s clock tick (pauses cleanly when tab/WebView is hidden)
  useEffect(() => {
    const tickIfVisible = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      setNowMs(nowEpochMs());
    };
    const interval = setInterval(tickIfVisible, 60_000);
    const onVisibility = () => {
      if (!document.hidden) setNowMs(nowEpochMs());
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      clearInterval(interval);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
    };
  }, []);

  const nowDate = useMemo(() => new Date(nowMs), [nowMs]);
  const refDate = useMemo(() => dateKeyToLocalNoon(todayKey), [todayKey]);
  const currentHour = nowDate.getHours();

  const today = store.days[todayKey] ?? createEmptyDay(todayKey);
  const fuelDay = store.days[fuelDateKey] ?? createEmptyDay(fuelDateKey);
  const totals = getDailyTotals(today, store.kcalTarget, store.proteinTargetG);
  const fuelTotals = getDailyTotals(
    fuelDay,
    store.kcalTarget,
    store.proteinTargetG
  );

  const yesterdayKey = useMemo(() => shiftDateKey(fuelDateKey, -1), [fuelDateKey]);
  const yesterdayRec = store.days[yesterdayKey];
  const yesterdayKcal = useMemo(
    () => (yesterdayRec?.foods ?? []).reduce((s, f) => s + (f.kcal || 0), 0),
    [yesterdayRec]
  );
  const yesterdayNeedsCloseout = Boolean(
    yesterdayKey >= EPOCH_START_DATE &&
      !yesterdayRec?.dinnerSkipped &&
      !yesterdayRec?.flexWindowSealed &&
      !yesterdayRec?.intakeConfidence &&
      yesterdayKcal < 1200
  );
  const priorCalendarDayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);
  const priorCalendarRec = store.days[priorCalendarDayKey];
  const supercompensationArmed = Boolean(
    priorCalendarRec?.restDay && (priorCalendarRec.workouts?.length ?? 0) === 0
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

  const calorieBank = useMemo(
    () => computeWeeklyCalorieBank(store.days, store.kcalTarget, refDate),
    [store.days, store.kcalTarget, refDate]
  );

  const deload = useMemo(
    () => computeDeloadAdvisory(store.days, store.lastDeloadDate, refDate),
    [store.days, store.lastDeloadDate, refDate]
  );

  const penaltyStatus = useMemo(
    () => computePenaltyQuestStatus(store.days, refDate),
    [store.days, refDate]
  );

  const weeklyDebrief = useMemo(() => {
    const debriefDate = todayKey === getTodayKey() ? nowDate : refDate;
    return computeWeeklyDebrief(
      {
        days: store.days,
        rawWeight: store.rawWeight,
        weightEma: store.weightEma,
        lastDebriefWeekKey: store.lastDebriefWeekKey,
      },
      debriefDate
    );
  }, [
    store.days,
    store.rawWeight,
    store.weightEma,
    store.lastDebriefWeekKey,
    todayKey,
    nowDate,
    refDate,
  ]);

  const streakSummary = useMemo(
    () => computeStreakAndCombo(store.days, refDate),
    [store.days, refDate]
  );

  const lvl = useMemo(
    () => levelFromMonarchXp(store.legacyXp + store.earnedXp),
    [store.legacyXp, store.earnedXp]
  );

  const readiness = useMemo(
    () => computeAuthoritativeReadinessAndFatigue(store, nowDate),
    [store, nowDate]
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
    () => computeDungeonRaidState(store.days, todayKey, store),
    [store, todayKey]
  );

  const armorBreak = useMemo(
    () =>
      computeFloorGatedArmorBreak(today, store.kcalTarget, store.proteinTargetG),
    [today, store.kcalTarget, store.proteinTargetG]
  );

  const mesocycleBlock = store.mesocycleBlock ?? "block_1";
  const effectiveGateRank = store.lowMana ? "low_mana_rir2" : store.gateRank;
  const prescribedExercises = useMemo(
    () =>
      getPrescribedWorkout(
        store.arena,
        store.split,
        effectiveGateRank,
        mesocycleBlock
      ),
    [store.arena, store.split, effectiveGateRank, mesocycleBlock]
  );

  const previewSets = useMemo(
    () =>
      prescribedExercises.reduce(
        (acc, ex) => acc + (store.swappedExercises[ex.id] ? ex.swap.sets : ex.sets),
        0
      ),
    [prescribedExercises, store.swappedExercises]
  );

  const syntheticPreviewWo = useMemo<WorkoutLogSummary>(
    () => ({
      id: "preview",
      timeIso: nowDate.toISOString(),
      split: store.split,
      arena: store.arena,
      gateRank: effectiveGateRank,
      setsCompleted: Math.max(1, previewSets),
      xpAwarded: 0,
      tonnageKg: Math.max(2500, previewSets * 420),
    }),
    [nowDate, store.split, store.arena, effectiveGateRank, previewSets]
  );

  const weaknessTags = useMemo(
    () =>
      checkBossWeaknessMatch(raid.currentBoss.id, syntheticPreviewWo, today),
    [raid.currentBoss.id, syntheticPreviewWo, today]
  );

  // Single authoritative boss damage estimator (duplicate client estDamage deleted)
  const estDamage = useMemo(
    () =>
      computeWorkoutBossDamage(syntheticPreviewWo, {
        day: today,
        boss: raid.currentBoss,
        bossHpPct: raid.currentBossHpPct,
        comboMultiplier: streakSummary.comboMultiplier,
        extractedShadowIds: store.extractedShadowIds,
        shadowGrades: store.shadowGrades,
        fatigueBand: readiness.fatigueBand,
        trendKg: weightTrend.latestEmaKg,
        kcalTarget: store.kcalTarget,
        proteinTargetG: store.proteinTargetG,
        equippedTitleId: store.equippedTitleId,
        streakDayAtLog: streakSummary.activeStreak,
        abyssalCyclesCleared: raid.abyssalCycle,
        priorDayWasRest: supercompensationArmed,
      }).damage,
    [
      syntheticPreviewWo,
      today,
      raid.currentBoss,
      raid.currentBossHpPct,
      raid.abyssalCycle,
      streakSummary.comboMultiplier,
      streakSummary.activeStreak,
      supercompensationArmed,
      store.extractedShadowIds,
      store.shadowGrades,
      store.kcalTarget,
      store.proteinTargetG,
      store.equippedTitleId,
      readiness.fatigueBand,
      weightTrend.latestEmaKg,
    ]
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
  const readingDmg = readingDone
    ? Math.min(1000, 500 + (todayPages - readingMin) * 25)
    : 500;
  const readingStreak = useMemo(
    () => computeReadingStreak(store.days, readingMin, refDate),
    [store.days, readingMin, refDate]
  );

  const dailyQuest = useMemo(
    () =>
      computeDailyQuestStatus(
        today,
        totals,
        readingMin,
        store.stepTarget || 12000
      ),
    [today, totals, readingMin, store.stepTarget]
  );

  const tier1FloorMet = dailyQuest.items.some(
    (it) =>
      (it.id === "gate" ||
        it.id === "reading" ||
        it.id === "protein" ||
        it.id === "steps") &&
      it.done
  );

  // 30d Tier-1 Consistency percentage clamped at EPOCH_START_DATE
  const consistency30dPct = useMemo(() => {
    const rawStart = shiftDateKey(todayKey, -29);
    const startKey = rawStart < EPOCH_START_DATE ? EPOCH_START_DATE : rawStart;
    if (todayKey < EPOCH_START_DATE) return 100;
    const spanDays = Math.max(1, diffCalendarDays(startKey, todayKey) + 1);
    let hitDays = 0;
    const proteinFloor = questFloorProteinG(store.proteinTargetG || 165);
    for (let i = 0; i < spanDays; i++) {
      const k = shiftDateKey(startKey, i);
      const d = store.days[k];
      if (!d) continue;
      const dTot = getDailyTotals(d, store.kcalTarget, store.proteinTargetG);
      const dSteps = computeMovementStepEquiv(d).effectiveSteps;
      const held =
        (d.workouts?.length ?? 0) > 0 ||
        d.survivalFloorCleared ||
        (d.movements?.length ?? 0) > 0 ||
        Boolean(d.restDay) ||
        Boolean(d.amnestyTagged) ||
        getDailyReadingPages(d) >= readingMin ||
        dSteps >= (store.stepTarget || 12000) ||
        dTot.proteinG >= proteinFloor;
      if (held) hitDays += 1;
    }
    return Math.min(100, Math.round((hitDays / spanDays) * 100));
  }, [
    todayKey,
    store.days,
    store.kcalTarget,
    store.proteinTargetG,
    store.stepTarget,
    readingMin,
  ]);

  const frequentFoods = useMemo(
    () => getFrequentFoodKeys(store.days, 4),
    [store.days]
  );

  const activeResumeProgress = useMemo(() => {
    const sess = store.activeSession;
    if (!sess || !isActiveSessionAliveForDate(sess, todayKey)) return null;
    const exercises = getPrescribedWorkout(
      sess.arena,
      sess.split,
      sess.gateRank,
      mesocycleBlock
    );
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
        return (
          acc +
          (sess.completedSets[ex.id] ?? []).slice(0, c).filter(Boolean).length
        );
      }, 0) +
      bonusList.reduce((acc, b) => acc + b.sets.filter((s) => s.done).length, 0);
    if (checkedSets === 0) return null;
    return { sess, checkedSets, totalSets };
  }, [store.activeSession, store.swappedExercises, mesocycleBlock, todayKey]);

  // Single authoritative System Tactical Directive (max 1 card <= 110px in Fold-1)
  const primaryDirective = useMemo(
    () => computeSystemTacticalDirective(store, nowDate),
    [store, nowDate]
  );

  // Secondary queued advisories (collapsed behind Queue badge until user expands)
  const queueItems = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; kind: "debrief" | "deload" | "coach" | "recovery" }> = [];
    if (penaltyStatus.active && primaryDirective?.id !== "penalty_active") {
      items.push({
        id: "queued_recovery",
        title: "Recovery Gate Pending",
        detail: `Clear ${penaltyStatus.missedDateKey ?? "prior day"} calmly or activate 2d Amnesty.`,
        kind: "recovery",
      });
    }
    if (weeklyDebrief.shouldPromptBanner) {
      items.push({
        id: "queued_debrief",
        title: `Weekly Debrief (${weeklyDebrief.weekKey})`,
        detail: `${weeklyDebrief.coreGatesCleared}/4 core gates + TDEE check-in ready.`,
        kind: "debrief",
      });
    }
    if (deload.recommended && deload.reason) {
      items.push({
        id: "queued_deload",
        title: "Deload Advisory",
        detail: deload.reason,
        kind: "deload",
      });
    }
    if (store.coachBanner && store.coachBanner !== store.dismissedBannerText) {
      items.push({
        id: "queued_coach",
        title: "Coach Note",
        detail: store.coachBanner,
        kind: "coach",
      });
    }
    return items;
  }, [
    penaltyStatus.active,
    penaltyStatus.missedDateKey,
    primaryDirective?.id,
    weeklyDebrief.shouldPromptBanner,
    weeklyDebrief.weekKey,
    weeklyDebrief.coreGatesCleared,
    deload.recommended,
    deload.reason,
    store.coachBanner,
    store.dismissedBannerText,
  ]);

  // Daily Quest modal is pull-based on tap (no nagging morning auto-popup)

  // Auto-claim 5/5 Sweep XP if 5/5 reached naturally
  useEffect(() => {
    if (
      !hasHydrated ||
      systemModalOpen ||
      !dailyQuest.allDone ||
      today.dailyQuestSweepXpAwarded
    ) {
      return;
    }
    if (autoClaimedSweepDayRef.current === todayKey) return;
    autoClaimedSweepDayRef.current = todayKey;
    const raf = requestAnimationFrame(() => {
      const res = claimDailyQuestSweep();
      if (!res.alreadyClaimed) {
        playLevelUp();
        spawnFloat({ text: `+${res.xpAwarded} XP DAILY SWEEP!`, tone: "gold" });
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

  // Fresh-APK cloud snapshot restore when local state is empty
  useEffect(() => {
    if (!hasHydrated || !webhookUrl.trim() || typeof window === "undefined") return;
    try {
      if (window.sessionStorage.getItem("monarch-auto-restore-checked")) return;
    } catch {
      return;
    }
    const snap = useMonarchStore.getState();
    const totalWorkouts = Object.values(snap.days ?? {}).reduce(
      (sum, d) => sum + (d?.workouts?.length ?? 0),
      0
    );
    if (totalWorkouts === 0 && Object.keys(snap.exerciseLogs ?? {}).length <= 1) {
      snap
        .restoreSnapshotFromLedger()
        .then((res) => {
          try {
            window.sessionStorage.setItem("monarch-auto-restore-checked", "1");
          } catch {
            // ignore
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
        // ignore
      }
    }
  }, [hasHydrated, webhookUrl, addToast]);

  useEffect(() => {
    if (!hasHydrated) return;
    maybeAutoDetectContext();
    const res = syncWeeklySplitReset();
    if (res.reset) {
      addToast({
        title: "NEW WEEK -> UPPER A",
        message: "Weekly rotation reset cleanly to Upper A.",
        variant: "info",
        duration: 2800,
      });
    }
  }, [hasHydrated, todayKey, maybeAutoDetectContext, syncWeeklySplitReset, addToast]);

  // Silent 2-way ledger sync on Web visibility & online events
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

  // Shortcut URL intent handler (?quick=... & ?context=...)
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
        title: res.alreadyCleared ? "GATE ALREADY GREEN" : "5M FLOOR CLEARED",
        message: res.alreadyCleared
          ? "Floor already locked today."
          : `+${res.xpAwarded} XP`,
        variant: "success",
      });
    } else if (quick === "salsa-stack") {
      setContext("hsr_office");
      logFoodPreset("hebe_salsa_chicken", 1);
      playQuestComplete();
    } else if (quick === "seal-fast") {
      logFoodPreset("whey_skyr_seal", 1);
      lockDinnerSkip();
      playOmadSeal();
    } else if (quick === "abs-raid") {
      setContext("raid_social");
      logFoodPreset("abs_omad_raid", 1);
      playOmadSeal();
    }

    if (sheet === "gate") requestAnimationFrame(() => setCombatOpen(true));
    window.history.replaceState({}, "", "/");
  }, [
    hasHydrated,
    setContext,
    clearSurvivalFloor,
    logFoodPreset,
    lockDinnerSkip,
    addToast,
  ]);

  // Handlers
  function handleClear5mFloor(track: FiveMinFloorTrackId = "bw_circuit") {
    const res = store.clearSurvivalFloor(track);
    if (res.alreadyCleared) {
      playSystemPing();
      addToast({
        title: "FLOOR ALREADY SECURED",
        message: "Tier 1 Daily Floor is already green today.",
        variant: "info",
      });
      return;
    }
    playQuestComplete();
    emitVfx({ kind: "set_lock_spark", tone: "emerald", intensity: 0.7 });
    spawnFloat({ text: `+${res.xpAwarded} XP FLOOR`, tone: "green" });
    addToast({
      title: "5M HOME FLOOR CLEARED",
      message: `+${res.xpAwarded} XP · Streak protected`,
      variant: "success",
    });
  }

  function handleQuickMove(kind: MovementKind) {
    const res = store.logQuickMovement(kind, todayKey);
    playQuestComplete();
    emitVfx({ kind: "slash_burst", tone: "cyan", intensity: 0.55 });
    spawnFloat({
      text:
        res.bossDamageDealt > 0
          ? `-${res.bossDamageDealt.toLocaleString()} DMG · +${res.xpAwarded} XP`
          : `+${res.xpAwarded} XP`,
      tone: "green",
    });
    addToast({
      title: `${MOVEMENT_PRESETS[kind].label} Logged`,
      message: `-${res.bossDamageDealt.toLocaleString()} Boss DMG · +${res.xpAwarded} XP`,
      variant: "success",
    });
  }

  function handleRitual(kind: "water" | "electrolytes" | "creatine") {
    const res = store.toggleDailyRitual(kind);
    playSystemPing();
    if (res.done && res.xpAwarded > 0) {
      spawnFloat({ text: `+${res.xpAwarded} XP`, tone: "green" });
    }
  }

  function handleClearRecoveryGate(choice: PenaltyQuestChoice) {
    const res = store.clearPenaltyQuest(choice);
    if (res.alreadyCleared) return;
    playQuestComplete();
    addToast({
      title: "Recovery Gate Reached",
      message: `Vanguard cadence reignited (+${res.xpAwarded} XP).`,
      variant: "success",
    });
  }

  function handleDailyQuestAction(id: DailyQuestId) {
    setDailyQuestOpen(false);
    if (id === "gate") setCombatOpen(true);
    else if (id === "protein") setFuelSheetOpen(true);
    else if (id === "omad") {
      const el = document.getElementById("fuel-card");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (id === "reading") {
      setReadingSheetMode(activeBook ? "log" : "add");
      setReadingSheetOpen(true);
    } else if (id === "steps") {
      setDeckModal("steps");
    }
  }

  async function handleCopyBriefV2() {
    const brief = buildAiCoachBrief(store, todayKey);
    try {
      await navigator.clipboard.writeText(brief);
      playSystemPing();
      addToast({
        title: "Brief v2 Copied",
        message: "Live metrics & 14d adherence ready to paste.",
        variant: "success",
      });
    } catch {
      setBriefFallbackText(brief);
      setDeckModal("brief_fallback");
    }
  }

  async function handleTapSync() {
    if (syncingLedger) return;
    setSyncingLedger(true);
    try {
      if (isNativeApk()) {
        const hcStatus = getNativeHealthConnectStatus();
        if (hcStatus.grantedCount > 0) {
          syncNativeHealthConnect(14);
        } else {
          requestNativeHealthConnectPermissions();
        }
        const syncRes = await syncWithLedger();
        const backupRes = await useMonarchStore
          .getState()
          .backupSnapshotToLedger();
        addToast({
          title:
            syncRes.ok && backupRes.ok ? "SYNC COMPLETE" : "SYNC STATUS",
          message:
            syncRes.ok && backupRes.ok
              ? "Health Connect + Ledger + Drive updated."
              : syncRes.message,
          variant: syncRes.ok && backupRes.ok ? "success" : "warning",
        });
        return;
      }

      const res = await syncWithLedger();
      addToast({
        title: res.ok ? "LEDGER SYNCED" : "SYNC STATUS",
        message: res.message,
        variant: res.ok ? "success" : "warning",
      });
    } finally {
      setSyncingLedger(false);
    }
  }

  function handleDirectiveAction() {
    if (!primaryDirective?.actionKind) return;
    switch (primaryDirective.actionKind) {
      case "night_bridge":
        setDeckModal("shadow_guard");
        break;
      case "recovery_gate":
        setDeckModal("readiness");
        break;
      case "penalty_quest":
        setQueueOpen(true);
        break;
      case "seal_whey":
        setFuelSheetDateOverride(todayKey);
        setFuelSheetOpen(true);
        break;
      case "debloat_walk":
        setDeckModal("steps");
        break;
      case "open_combat":
        setCombatOpen(true);
        break;
      case "open_fuel":
        setFuelSheetOpen(true);
        break;
    }
  }

  // Parity fix: pending sync dot tracks pendingSyncDates identically on APK and Web
  const hasPendingSync =
    isClientHydrated && (store.pendingSyncDates?.length ?? 0) > 0;
  const { rawSteps, sportStepEquiv, effectiveSteps } =
    computeMovementStepEquiv(today);

  const vanguardGuardArmed = !streakSummary.phoenixUsedThisWeek;

  const splitShort =
    SPLITS.find((s) => s.id === store.split)?.shortLabel ??
    formatSplitTitle(store.split);
  const arenaShort =
    ARENAS.find((a) => a.id === store.arena)?.shortLabel ??
    formatArenaTitle(store.arena);
  const contextShort = CONTEXTS[store.context]?.shortLabel ?? "CG";
  const modeShort =
    effectiveGateRank === "low_mana_rir2"
      ? "Low Mana"
      : effectiveGateRank === "express_2x"
        ? "2x Exp"
        : "RIR 1-2";

  const crashOrFatAlert =
    currentHour >= 18
      ? totals.kcal > 0 && totals.kcal < totals.crashFloorKcal
        ? `Low Energy <${totals.crashFloorKcal} Floor (Blocked)`
        : totals.kcal >= 800 && totals.fatG < 50
          ? `Fat Floor ${Math.round(totals.fatG)}/50g (Blocked)`
          : null
      : null;

  const fatigueToneClass =
    readiness.fatigueBand === "CRITICAL"
      ? "border-rose-400/50 bg-rose-500/18 text-rose-200"
      : readiness.fatigueBand === "STRAINED"
        ? "border-amber-400/50 bg-amber-500/18 text-amber-200"
        : "border-emerald-400/35 bg-emerald-500/12 text-emerald-200";

  const directiveToneStyle =
    primaryDirective?.tone === "violet"
      ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
      : primaryDirective?.tone === "amber"
        ? "border-amber-400/45 bg-amber-500/14 text-amber-100"
        : primaryDirective?.tone === "emerald"
          ? "border-emerald-400/45 bg-emerald-500/14 text-emerald-100"
          : "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.12)] text-[var(--text-1)]";

  return (
    <main className="mx-auto max-w-md px-3.5 pt-2 pb-[calc(80px+env(safe-area-inset-bottom))] space-y-2">
      {/* 1. Top Bar (44px tall; Utility cluster <= 294px; Context moved into Boss drawer) */}
      <header className="flex h-11 items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="font-mono text-[15px] font-black tracking-[0.14em] uppercase text-[var(--text-1)]">
            MONARCH
          </span>
        </div>

        <div className="flex max-w-[294px] shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyBriefV2}
            aria-label="Copy AI Coach Brief v2"
            title="Copy AI Coach Brief v2"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-[var(--surface-1)] text-[var(--sys-accent-text,var(--sys-accent))] transition hover:border-white/25"
          >
            <Copy className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleTapSync}
            aria-label={
              hasPendingSync
                ? `Sync (${store.pendingSyncDates.length} pending)`
                : "Sync Ledger & Health Connect"
            }
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-[var(--surface-1)] text-[var(--text-2)] transition hover:border-white/25"
          >
            <RefreshCw
              className={`h-4 w-4 ${syncingLedger ? "animate-spin" : ""}`}
            />
            <span
              className={`pointer-events-none absolute top-2 right-2 h-2 w-2 rounded-full ${
                hasPendingSync ? "bg-amber-400" : "bg-emerald-400"
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => setDeckModal("weight")}
            className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-[var(--surface-1)] px-2.5 font-mono text-[12px] font-extrabold tabular-nums text-[var(--text-1)] transition hover:border-white/25"
          >
            <Scale className="h-3.5 w-3.5 text-[var(--sys-accent-text,var(--sys-accent))]" />
            <span>{weightTrend.latestEmaKg.toFixed(1)} kg</span>
          </button>
        </div>
      </header>

      {/* 2. Player Identity & Daily Quest Strip (<= 134px) */}
      <section className="sys-panel rounded-2xl p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/status"
            className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center rounded-xl px-1.5 transition hover:bg-white/[0.03]"
          >
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[13px] font-black text-[var(--sys-accent-text,var(--sys-accent))]">
                LV.{lvl.level}
              </span>
              <span className="truncate text-[13px] font-extrabold text-[var(--text-1)]">
                {identity.jobClass}
              </span>
            </div>
            <div className="truncate font-mono text-[10px] text-[var(--text-3)]">
              {identity.rankTitle} · {identity.equippedTitle.name}
            </div>
          </Link>

          <Link
            href="/status#store"
            className="flex min-h-[44px] shrink-0 items-center rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 font-mono text-[11px] font-extrabold tabular-nums text-amber-200"
          >
            {identity.goldBalance.toLocaleString()} G
          </Link>

          <button
            type="button"
            onClick={() => setDeckModal("readiness")}
            className={`flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border px-2.5 font-mono text-[10px] font-bold uppercase ${fatigueToneClass}`}
          >
            <HeartPulse className="h-3.5 w-3.5" />
            <span>FATIGUE {readiness.fatigueScore}</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1 px-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
                style={{
                  transform: `scaleX(${Math.max(0.02, Math.min(1, lvl.progress / 100))})`,
                  background: "var(--sys-accent-text, var(--sys-accent))",
                }}
              />
            </div>
            <div className="truncate font-mono text-[10px] text-[var(--text-3)]">
              Streak {streakSummary.activeStreak}d · Guard:{" "}
              {vanguardGuardArmed ? "ARMED" : "SPENT"} · 30d:{" "}
              {consistency30dPct}%
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              playDailyQuestOpen();
              setDailyQuestMode("system");
              setDailyQuestOpen(true);
            }}
            className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 font-mono text-[10px] font-bold uppercase ${
              dailyQuest.allDone
                ? "border-emerald-400/45 bg-emerald-500/18 text-emerald-200"
                : tier1FloorMet
                  ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] text-[var(--text-1)]"
                  : "border-white/15 bg-white/[0.04] text-[var(--text-1)]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>
              {tier1FloorMet ? "FLOOR OK" : "QUEST"} {dailyQuest.completedCount}/
              {dailyQuest.totalCount}
            </span>
          </button>
        </div>
      </section>

      {/* 3. Merged ActiveBossCard (<= 305px collapsed) */}
      <ActiveBossCard
        raid={raid}
        splitLabel={splitShort}
        arenaShortLabel={arenaShort}
        contextShortLabel={contextShort}
        modeShortLabel={modeShort}
        armorBreak={armorBreak}
        weaknessTags={weaknessTags}
        crashOrFatAlert={crashOrFatAlert}
        questFloorProteinG={questFloorProteinG(totals.targetProteinG)}
        estDamage={estDamage}
        hasActiveSession={Boolean(activeResumeProgress)}
        activeSessionDoneSets={activeResumeProgress?.checkedSets}
        activeSessionTotalSets={activeResumeProgress?.totalSets}
        isRestDay={Boolean(today.restDay)}
        supercompensationArmed={supercompensationArmed}
        survivalFloorCleared={Boolean(today.survivalFloorCleared)}
        vanguardGuardArmed={vanguardGuardArmed}
        equippedTitleName={identity.equippedTitle.name}
        fatigueBand={readiness.fatigueBand}
        todayMovements={today.movements ?? []}
        rawSteps={rawSteps}
        hcStepsLive={Boolean(today.hcStepsLive)}
        onClearSurvivalFloor={() => {
          setFiveMinFloorTrack(today.restDay ? "mobility_5m" : "bw_circuit");
          setFiveMinFloorOpen(true);
        }}
        onOpenFiveMinFloor={(track) => {
          setFiveMinFloorTrack(track ?? (today.restDay ? "mobility_5m" : "bw_circuit"));
          setFiveMinFloorOpen(true);
        }}
        onToggleRestDay={() => {
          const out = store.toggleRestDay();
          playSystemPing();
          addToast({
            title: out.isRest ? "RECOVERY DAY ACTIVE" : "REST DAY CLEARED",
            message: out.isRest
              ? out.xpAwarded > 0
                ? `+${out.xpAwarded} XP · Supercomp +10% DMG armed for next lift`
                : "Supercomp +10% DMG armed for next lift"
              : "Training mode restored.",
            variant: out.isRest ? "quest" : "info",
            duration: 2400,
          });
        }}
        onLogMovement={handleQuickMove}
        onRemoveMovement={(entryId) =>
          store.removeMovementEntry(todayKey, entryId)
        }
        onOpenStepsModal={() => setDeckModal("steps")}
        onStrike={() => setCombatOpen(true)}
      />

      {/* 4. Single SystemTacticalDirective (<= 110px) + Optional Queue Expander */}
      {(primaryDirective || queueItems.length > 0) && (
        <section
          data-testid="system-tactical-directive"
          className={`rounded-2xl border p-2.5 ${
            primaryDirective
              ? directiveToneStyle
              : "border-white/12 bg-[var(--surface-1)] text-[var(--text-1)]"
          }`}
        >
          {primaryDirective ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold tracking-wider uppercase">
                  {primaryDirective.id === "shadow_guard" ? (
                    <Wind className="h-3 w-3 shrink-0" />
                  ) : primaryDirective.tone === "amber" ? (
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                  ) : (
                    <Sparkles className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">{primaryDirective.title}</span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug opacity-90">
                  {primaryDirective.body}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {primaryDirective.actionLabel && (
                  <button
                    type="button"
                    onClick={handleDirectiveAction}
                    className="min-h-[44px] rounded-xl border border-white/25 bg-black/30 px-2.5 font-mono text-[10px] font-bold uppercase text-white"
                  >
                    {primaryDirective.actionLabel}
                  </button>
                )}
                {queueItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueueOpen((v) => !v)}
                    aria-label="Toggle queued system advisories"
                    className="flex min-h-[44px] items-center gap-1 rounded-xl border border-white/15 bg-black/25 px-2 font-mono text-[10px] font-bold"
                  >
                    <span>+{queueItems.length}</span>
                    {queueOpen ? (
                      <ChevronUp className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setQueueOpen((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 px-1 font-mono text-[11px] font-bold"
            >
              <span>System Queue ({queueItems.length} waiting)</span>
              {queueOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          )}

          {queueOpen && queueItems.length > 0 && (
            <div className="mt-2 space-y-2 border-t border-white/15 pt-2">
              {queueItems.map((q) =>
                q.kind === "recovery" ? (
                  <RecoveryGateCard
                    key={q.id}
                    missedDateKey={penaltyStatus.missedDateKey}
                    lowMana={store.lowMana}
                    amnestyBlocks={store.amnestyBlocks ?? 2}
                    amnestyPaused={penaltyStatus.amnestyPaused}
                    consistency30dPct={consistency30dPct}
                    currentHour={currentHour}
                    onClear={handleClearRecoveryGate}
                    onActivateAmnesty={() => {
                      const res = store.activateAmnestyPause(
                        penaltyStatus.missedDateKey ?? undefined
                      );
                      addToast({
                        title: res.ok
                          ? "2-Day Amnesty Activated"
                          : "Amnesty Unavailable",
                        message: res.ok
                          ? `Remaining blocks: ${res.remaining}`
                          : res.reason,
                        variant: res.ok ? "info" : "warning",
                      });
                    }}
                  />
                ) : (
                  <div
                    key={q.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-black/30 px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold">{q.title}</div>
                      <div className="text-[10px] opacity-80">{q.detail}</div>
                    </div>
                    {q.kind === "debrief" && (
                      <button
                        type="button"
                        onClick={() => setWeeklyDebriefOpen(true)}
                        className="min-h-[44px] shrink-0 rounded-lg border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.18)] text-[var(--text-1)] px-2.5 font-mono text-[10px] font-bold uppercase"
                      >
                        Open
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          )}
        </section>
      )}

      {/* 5. VitalsStrip (2x2 56px KPI grid = 120px + 44px Ritual row -> Fold-1 closes <= 805px) */}
      <VitalsStrip
        effectiveSteps={effectiveSteps}
        rawSteps={rawSteps}
        sportStepEquiv={sportStepEquiv}
        stepTarget={store.stepTarget || 12000}
        hcStepsLive={Boolean(today.hcStepsLive)}
        swimBeforeLiftViolation={Boolean(today.swimBeforeLiftViolation)}
        totals={totals}
        todayPages={todayPages}
        readingMin={readingMin}
        readingDmg={readingDmg}
        waterLiters={today.waterLiters ?? (today.waterDone ? 4 : 0)}
        waterDone={Boolean(today.waterDone)}
        electrolytesDone={Boolean(today.electrolytesDone)}
        creatineDone={Boolean(today.creatineDone)}
        sleepHours={today.sleepUnionHours ?? today.sleepHours ?? null}
        sleepDebtHours7d={readiness.sleepDebtHours7d}
        hasHighSodiumLink={Boolean(
          today.highSodiumRaidDate === todayKey ||
            (today.foods ?? []).some((f) => f.isAbsRaid)
        )}
        currentHour={currentHour}
        onOpenSteps={() => setDeckModal("steps")}
        onOpenFuel={() => setFuelSheetOpen(true)}
        onOpenReading={() => {
          setReadingSheetMode("log");
          setReadingSheetOpen(true);
        }}
        onOpenReadiness={() => setDeckModal("readiness")}
        onStepWater={(delta = 1) => store.stepWaterLiters(delta)}
        onToggleRitual={handleRitual}
      />

      {/* -------------------- FOLD-2 (BELOW THE FOLD) -------------------- */}
      {activeResumeProgress && (
        <ActiveResumeBanner
          activeSession={activeResumeProgress.sess}
          onResume={() => setCombatOpen(true)}
        />
      )}

      <FuelCard
        todayKey={todayKey}
        fuelDateKey={fuelDateKey}
        day={fuelDay}
        totals={fuelTotals}
        context={store.context}
        contextShortLabel={contextShort}
        weeklyBankKcal={calorieBank.bufferKcal}
        frequentFoods={frequentFoods}
        yesterdayFoodCount={(yesterdayRec?.foods ?? []).length}
        onSelectFuelDateKey={(nextKey) =>
          setFuelDateOverride(nextKey === todayKey ? null : nextKey)
        }
        onOpenFuelModal={() => {
          setFuelSheetDateOverride(fuelDateKey);
          setFuelSheetOpen(true);
        }}
        onOpenMealPlan={() => setMealPlanOpen(true)}
        onLogFoodPreset={(presetId, mult, slot, dateKey) => {
          const res = store.logFoodPreset(presetId, mult, slot, dateKey);
          playQuestComplete();
          addToast({
            title: res.label,
            message: `+${res.xpAwarded} XP`,
            variant: "success",
            duration: 2000,
          });
        }}
        onUpdateFoodMultiplier={(dateKey, entryId, nextMult) =>
          store.updateFoodEntryMultiplier(dateKey, entryId, nextMult)
        }
        onRemoveFood={(dateKey, entryId) =>
          store.removeFoodEntry(dateKey, entryId)
        }
        onRepeatYesterday={() => {
          const res = store.repeatYesterdayMeals(fuelDateKey);
          playQuestComplete();
          addToast({
            title: `Repeated ${res.count} meals`,
            message: `${res.totalKcal} kcal · ${res.totalProteinG}g P`,
            variant: "success",
          });
        }}
        onToggleDinnerOut={(enabled, dateKey) =>
          store.setTodayDinnerOutMode(enabled, dateKey ?? fuelDateKey)
        }
        onLockDinnerSkip={(dateKey) => {
          const res = store.lockFuelWindow(dateKey ?? fuelDateKey);
          if (!res.alreadyLocked) {
            addToast({
              title: res.mode === "flex" ? "2-Meal Window Sealed" : "OMAD Window Sealed",
              message: `+${res.xpAwarded} XP · Fuel window locked`,
              variant: "quest",
            });
          }
        }}
        onRequestUnlockIntent={() => setDeckModal("omad_unlock")}
        currentHour={currentHour}
        savedCombos={store.savedCombos ?? []}
        hebeOrder={store.lastHebeOrder ?? DEFAULT_HEBE_ORDER}
        onChangeHebeOrder={(next) => store.setLastHebeOrder(next)}
        onLogHebeOrder={(prefs, dateKey) => {
          const resolved = resolveHebeOrderPresets(prefs);
          if (resolved.presets.length === 0) return;
          const res = store.logFoodBatch(
            resolved.presets.map((item) => ({
              presetId: item.id,
              label: item.shortLabel,
              kcal: item.kcal,
              proteinG: item.proteinG,
              carbsG: item.carbsG,
              fatG: item.fatG,
              fiberG: item.fiberG,
              multiplier: 1,
              slot: "lunch" as MealSlot,
              spot: item.spot,
            })),
            "lunch",
            dateKey
          );
          store.setLastHebeOrder(prefs);
          playQuestComplete();
          addToast({
            title: "HEBE'S ORDER LOGGED",
            message: `${res.totalProteinG}g P · ${res.totalKcal} kcal · +${res.xpAwarded} XP`,
            variant: "success",
            duration: 2200,
          });
        }}
        onPartyPreGame={(bowlId, dateKey) => {
          const bowl = FOOD_PRESETS.find((p) => p.id === bowlId);
          const extra = FOOD_PRESETS.find((p) => p.id === "hebe_addon_chicken");
          const items = [bowl, extra].filter((p): p is NonNullable<typeof p> => Boolean(p));
          if (items.length === 0) return;
          const res = store.logFoodBatch(
            items.map((item) => ({
              presetId: item.id,
              label: item.shortLabel,
              kcal: item.kcal,
              proteinG: item.proteinG,
              carbsG: item.carbsG,
              fatG: item.fatG,
              fiberG: item.fiberG,
              multiplier: 1,
              slot: "lunch" as MealSlot,
              spot: item.spot,
            })),
            "lunch",
            dateKey
          );
          store.setTodayDinnerOutMode(true, dateKey);
          playQuestComplete();
          const left = Math.max(0, fuelTotals.targetKcal - (fuelTotals.kcal + res.totalKcal));
          addToast({
            title: "PARTY PRE-GAME LOGGED",
            message: `${res.totalKcal} kcal (${res.totalProteinG}P) · ~${left} kcal left tonight`,
            variant: "quest",
            duration: 2600,
          });
        }}
        yesterdayKey={yesterdayKey}
        yesterdayKcal={yesterdayKcal}
        yesterdayNeedsCloseout={yesterdayNeedsCloseout}
        onQuickCloseYesterday={(action) => {
          if (action === "open_sheet") {
            setFuelSheetDateOverride(yesterdayKey);
            setFuelSheetOpen(true);
            return;
          }
          if (action === "all_logged") {
            store.setDayIntakeConfidence(yesterdayKey, "complete");
            playSystemPing();
            addToast({
              title: "YESTERDAY MARKED COMPLETE",
              message: `${yesterdayKey} finalized.`,
              variant: "info",
              duration: 2000,
            });
            return;
          }
          const kcal = action === "party" ? 1100 : 800;
          const proteinG = action === "party" ? 45 : 55;
          const fatG = action === "party" ? 44 : 32;
          const label =
            action === "party" ? "Party Night (~1100)" : "High-P Outing (~800)";
          const res = store.logCustomFood(label, kcal, proteinG, "dinner", yesterdayKey, {
            fatG,
          });
          store.setTodayDinnerOutMode(true, yesterdayKey);
          store.setDayIntakeConfidence(yesterdayKey, "estimated");
          playQuestComplete();
          addToast({
            title: `${label} LOGGED`,
            message: `${yesterdayKey} · +${res.xpAwarded} XP`,
            variant: "success",
            duration: 2200,
          });
        }}
        hasLiftedToday={(fuelDay.workouts?.length ?? 0) > 0}
        isRestDay={Boolean(fuelDay.restDay)}
        onLogQuickBucket={(label, kcal, proteinG, fatG, slot, dateKey) => {
          const res = store.logCustomFood(label, kcal, proteinG, slot, dateKey, { fatG });
          playQuestComplete();
          addToast({
            title: label,
            message: `${proteinG}g P · ${kcal} kcal · +${res.xpAwarded} XP`,
            variant: "success",
            duration: 2000,
          });
        }}
        onSaveTodayCombo={(label, entries) => {
          const saved = store.saveMealCombo(label, entries);
          if (saved) {
            playSystemPing();
            addToast({
              title: "1-TAP COMBO SAVED",
              message: `${saved.label} (${saved.totalKcal} kcal · ${saved.totalProteinG}g P)`,
              variant: "success",
              duration: 2200,
            });
          }
        }}
        onLogSavedCombo={(comboId, slot, dateKey) => {
          const res = store.logMealCombo(comboId, slot, dateKey);
          if (res.count > 0) {
            playQuestComplete();
            addToast({
              title: `COMBO LOGGED (${res.count} items)`,
              message: `+${res.xpAwarded} XP`,
              variant: "success",
              duration: 2000,
            });
          }
        }}
        onSetIntakeConfidence={(dateKey, status) => {
          store.setDayIntakeConfidence(dateKey, status);
          playSystemPing();
          addToast({
            title:
              status === "complete"
                ? "DAY MARKED COMPLETE"
                : status === "unlogged"
                  ? "DAY MARKED UNLOGGED"
                  : "CLOSEOUT LOGGED",
            message: `${dateKey} intake status saved.`,
            variant: "info",
            duration: 2000,
          });
        }}
      />

      <ReadingCard
        todayKey={todayKey}
        activeBook={activeBook}
        todayPages={todayPages}
        readingMin={readingMin}
        todayLogs={today.readingLogs ?? []}
        readingStreak={readingStreak}
        redGateChallenge={store.activeRedGateKeyChallenge}
        currentHour={currentHour}
        onLogPagesDelta={(bookId, delta) => store.logBookPagesDelta(bookId, delta)}
        onRemoveReadingEntry={(dateKey, entryId) =>
          store.removeReadingEntry(dateKey, entryId)
        }
        onOpenReadingSheet={(mode) => {
          setReadingSheetMode(mode);
          setReadingSheetOpen(true);
        }}
      />

      {/* Modals & Sub-Sheets */}
      <DeckModals
        activeModal={deckModal}
        onClose={() => setDeckModal("none")}
        onSwitchModal={(next) => setDeckModal(next)}
        onOpenFuelForProtein={() => setFuelSheetOpen(true)}
        fuelDateKey={fuelDateKey}
        briefFallbackText={briefFallbackText}
      />

      <DailyQuestModal
        open={dailyQuestOpen}
        mode={dailyQuestMode}
        onClose={() => setDailyQuestOpen(false)}
        status={dailyQuest}
        vanguardGuardArmed={vanguardGuardArmed}
        waterDone={Boolean(today.waterDone)}
        waterLiters={today.waterLiters ?? 0}
        electrolytesDone={Boolean(today.electrolytesDone)}
        creatineDone={Boolean(today.creatineDone)}
        currentHour={currentHour}
        missedDateKey={penaltyStatus.missedDateKey}
        penaltyActive={penaltyStatus.active}
        lowMana={store.lowMana}
        amnestyBlocks={store.amnestyBlocks ?? 2}
        consistency30dPct={consistency30dPct}
        onClearRecoveryGate={handleClearRecoveryGate}
        onActivateAmnesty={() =>
          store.activateAmnestyPause(penaltyStatus.missedDateKey ?? undefined)
        }
        onActionQuest={handleDailyQuestAction}
        onToggleRitual={handleRitual}
        onClaimSweep={() => claimDailyQuestSweep()}
        sweepClaimed={Boolean(today.dailyQuestSweepXpAwarded)}
      />

      <CombatSheet open={combatOpen} onClose={() => setCombatOpen(false)} />
      <FuelSheet
        open={fuelSheetOpen}
        onClose={() => {
          setFuelSheetOpen(false);
          setFuelSheetDateOverride(null);
        }}
        initialTab="quick"
        initialDateKey={fuelSheetDateOverride}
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
      <WeeklyDebriefModal
        open={weeklyDebriefOpen}
        onClose={() => setWeeklyDebriefOpen(false)}
      />
      <FiveMinFloorModal
        open={fiveMinFloorOpen}
        isRestDay={Boolean(today.restDay)}
        alreadyCleared={Boolean(today.survivalFloorCleared)}
        initialTrack={fiveMinFloorTrack}
        onClose={() => setFiveMinFloorOpen(false)}
        onComplete={(track) => handleClear5mFloor(track)}
      />
    </main>
  );
}
