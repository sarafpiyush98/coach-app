"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  Info,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Timer,
  Trash2,
  Wind,
} from "lucide-react";
import { CombatClockHeader } from "@/components/combat/CombatClockHeader";
import {
  ARENAS,
  computeWarmupSets,
  formatBarbellPlateBreakdown,
  GATE_RANKS,
  getPrescribedWorkout,
  getSplitWarmupRoutine,
  inferExerciseMetadata,
  normalizeGateRankInput,
  parseMinRepTarget,
  resolveExerciseProgressKey,
  SPLITS,
  type ArenaId,
  type EquipmentType,
  type ExerciseSpec,
  type GateRankId,
  type SplitId,
} from "@/lib/monarch-catalog";
import {
  computeExerciseProgressionTarget,
  detectExerciseStalls,
  extractExerciseHistory,
  resolveBenchWavePrescription,
  TECHNIQUE_FACTOR,
} from "@/lib/analytics-engine";
import {
  computeAuthoritativeReadinessAndFatigue,
  computeDungeonRaidState,
  computePlayerIdentity,
  computeWorkoutBossDamage,
  SYSTEM_TITLES,
} from "@/lib/boss-engine";
import { calibratedE1rm } from "@/lib/store/selectors";
import type { JointFlagId, TechniqueId } from "@/lib/store/types";
import {
  computeStreakAndCombo,
  epley1Rm,
  formatRestDuration,
  getLastWorkoutEffort,
  getTodayKey,
  hasActiveSessionProgress,
  isActiveSessionAliveForDate,
  useMonarchStore,
  type ActiveSetDraft,
  type LoggedExerciseDetail,
  type LoggedSetDetail,
} from "@/lib/monarch-store";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { useTodayKey } from "@/lib/use-today-key";
import {
  dispatchCue,
  playPrCrit,
  playQuestComplete,
  playSetLock,
  playSystemPing,
} from "@/lib/sounds";
import { emitVfx } from "@/lib/vfx-bus";
import {
  cancelNativeRestNotification,
  scheduleNativeRestNotification,
  setNativeKeepScreenOn,
} from "@/lib/native-bridge";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";

export { formatRestDuration };

interface CombatSheetProps {
  open: boolean;
  onClose: () => void;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

const JOINT_FLAG_OPTIONS: Array<{ id: JointFlagId; label: string }> = [
  { id: "shoulder_pinch", label: "Shoulder" },
  { id: "elbow_ache", label: "Elbow" },
  { id: "lower_back_tight", label: "Low Back" },
  { id: "knee_ache", label: "Knee" },
];

const TECHNIQUE_OPTIONS: Array<{ id: TechniqueId; shortLabel: string; factor: number }> = [
  { id: "standard", shortLabel: "Std 1.0x", factor: TECHNIQUE_FACTOR.standard },
  { id: "tempo_3s", shortLabel: "3s Tmp", factor: TECHNIQUE_FACTOR.tempo_3s },
  { id: "pause_2s", shortLabel: "2s Pause", factor: TECHNIQUE_FACTOR.pause_2s },
  { id: "rep_1_5", shortLabel: "1.5 Rep", factor: TECHNIQUE_FACTOR.rep_1_5 },
];

function nowEpochMs(): number {
  return Date.now();
}

function formatSplitHeading(id: SplitId): string {
  if (id === "upper_a") return "Upper A";
  if (id === "lower_a") return "Lower A";
  if (id === "upper_b") return "Upper B";
  if (id === "lower_b") return "Lower B";
  if (id === "ul_combo_a") return "U+L A (7-Lift)";
  if (id === "ul_combo_b") return "U+L B (7-Lift)";
  if (id === "full_body_plus") return "Full Body +";
  return "Jog & Pool";
}

function formatEquipmentBadge(equipmentType: EquipmentType): string {
  switch (equipmentType) {
    case "cable_1to1":
      return "1:1";
    case "dumbbell_pair":
      return "2x";
    case "dumbbell_single":
      return "1x DB";
    case "cable_2to1":
      return "2:1";
    case "bw_weighted":
      return "BW+Load";
    case "bw_only":
      return "BW Only";
    case "barbell_20kg":
      return "Barbell";
    case "machine":
      return "Machine";
  }
}

function isOcclusionExercise(ex: ExerciseSpec, isSwapped: boolean): boolean {
  if (!isSwapped) {
    return ex.id === "hm_occlusion" || ex.id === "nm_wall_squat";
  }
  return /wall sit|occlusion/i.test(ex.swap.name);
}

function formatCompactRestBtn(sec: number): string {
  if (sec < 120) return `${sec}s`;
  if (sec % 60 === 0) return `${sec / 60}m`;
  return `${sec}s`;
}

export function CombatSheet({ open, onClose }: CombatSheetProps) {
  return (
    <AnimatePresence>
      {open && <CombatSheetBody onClose={onClose} />}
    </AnimatePresence>
  );
}

function CombatSheetBody({ onClose }: { onClose: () => void }) {
  const split = useMonarchStore((s) => s.split);
  const arena = useMonarchStore((s) => s.arena);
  const gateRank = useMonarchStore((s) => s.gateRank);
  const mesocycleBlock = useMonarchStore((s) => s.mesocycleBlock ?? "block_1");
  const benchBest = useMonarchStore((s) => s.benchBest);
  const exerciseLogs = useMonarchStore((s) => s.exerciseLogs);
  const exerciseNotes = useMonarchStore((s) => s.exerciseNotes ?? {});
  const days = useMonarchStore((s) => s.days);
  const swappedExercises = useMonarchStore((s) => s.swappedExercises);
  const activeSession = useMonarchStore((s) => s.activeSession);
  const breathGuard = useMonarchStore((s) => s.breathGuard);
  const kcalTarget = useMonarchStore((s) => s.kcalTarget);
  const proteinTargetG = useMonarchStore((s) => s.proteinTargetG);
  const legacyXp = useMonarchStore((s) => s.legacyXp);
  const earnedXp = useMonarchStore((s) => s.earnedXp);
  const legacyWorkouts = useMonarchStore((s) => s.legacyWorkouts);
  const extractedShadowIds = useMonarchStore((s) => s.extractedShadowIds);
  const lowMana = useMonarchStore((s) => s.lowMana);
  const totalPrs = useMonarchStore((s) => s.totalPrs);
  const equippedTitleId = useMonarchStore((s) => s.equippedTitleId);
  const unlockedThemeIds = useMonarchStore((s) => s.unlockedThemeIds);
  const activeThemeId = useMonarchStore((s) => s.activeThemeId);
  const consumableWhetstoneCount = useMonarchStore((s) => s.consumableWhetstoneCount ?? 0);
  const consumableShadowBannerCount = useMonarchStore((s) => s.consumableShadowBannerCount ?? 0);

  const setSplit = useMonarchStore((s) => s.setSplit);
  const setArena = useMonarchStore((s) => s.setArena);
  const setGateRank = useMonarchStore((s) => s.setGateRank);
  const toggleExerciseSwap = useMonarchStore((s) => s.toggleExerciseSwap);
  const setExerciseNote = useMonarchStore((s) => s.setExerciseNote);
  const syncActiveSession = useMonarchStore((s) => s.syncActiveSession);
  const setActiveSetLog = useMonarchStore((s) => s.setActiveSetLog);
  const adjustActiveExerciseSets = useMonarchStore((s) => s.adjustActiveExerciseSets);
  const addBonusExercise = useMonarchStore((s) => s.addBonusExercise);
  const updateBonusExerciseSet = useMonarchStore((s) => s.updateBonusExerciseSet);
  const removeBonusExercise = useMonarchStore((s) => s.removeBonusExercise);
  const toggleActiveSet = useMonarchStore((s) => s.toggleActiveSet);
  const toggleWarmupDrill = useMonarchStore((s) => s.toggleWarmupDrill);
  const toggleWarmupSet = useMonarchStore((s) => s.toggleWarmupSet);
  const toggleActiveSessionPause = useMonarchStore((s) => s.toggleActiveSessionPause);
  const startActiveRestTimer = useMonarchStore((s) => s.startActiveRestTimer);
  const extendActiveRestTimer = useMonarchStore((s) => s.extendActiveRestTimer);
  const clearActiveRestTimer = useMonarchStore((s) => s.clearActiveRestTimer);
  const discardActiveSession = useMonarchStore((s) => s.discardActiveSession);
  const toggleRestDay = useMonarchStore((s) => s.toggleRestDay);
  const completeGateWorkout = useMonarchStore((s) => s.completeGateWorkout);
  const toggleBreathGuard = useMonarchStore((s) => s.toggleBreathGuard);
  const equipTitle = useMonarchStore((s) => s.equipTitle);
  const addToast = useToastStore((s) => s.add);
  const spawnFloat = useSystemFxStore((s) => s.spawnFloat);
  const showGateCleared = useSystemFxStore((s) => s.showGateCleared);

  const todayKey = useTodayKey();
  const normRank = normalizeGateRankInput(gateRank as string);

  const exercises = useMemo(
    () => getPrescribedWorkout(arena, split, normRank, mesocycleBlock),
    [arena, split, normRank, mesocycleBlock]
  );
  const warmupDrills = useMemo(() => getSplitWarmupRoutine(split), [split]);
  const lastEffort = useMemo(() => getLastWorkoutEffort(days), [days]);

  const readinessSummary = useMemo(
    () =>
      computeAuthoritativeReadinessAndFatigue({
        days,
        breathGuard,
        kcalTarget,
        proteinTargetG,
      }),
    [days, breathGuard, kcalTarget, proteinTargetG]
  );

  const playerIdentity = useMemo(
    () =>
      computePlayerIdentity({
        legacyXp,
        earnedXp,
        days,
        legacyWorkouts,
        extractedShadowIds,
        lowMana,
        totalPrs,
        benchBest,
        exerciseLogs,
        equippedTitleId,
        unlockedThemeIds,
        activeThemeId,
        breathGuard,
        kcalTarget,
        proteinTargetG,
      }),
    [
      legacyXp,
      earnedXp,
      days,
      legacyWorkouts,
      extractedShadowIds,
      lowMana,
      totalPrs,
      benchBest,
      exerciseLogs,
      equippedTitleId,
      unlockedThemeIds,
      activeThemeId,
      breathGuard,
      kcalTarget,
      proteinTargetG,
    ]
  );

  const stallMap = useMemo(
    () => detectExerciseStalls(days, null, todayKey),
    [days, todayKey]
  );

  const breathGuardActive = Boolean(
    breathGuard?.active || readinessSummary.breathGuardAutoTrigger
  );

  const [wakeActive, setWakeActive] = useState<boolean>(false);
  const [openTips, setOpenTips] = useState<Record<string, boolean>>({});
  const [openJointEx, setOpenJointEx] = useState<Record<string, boolean>>({});
  const [warmupManualOpen, setWarmupManualOpen] = useState<boolean | null>(null);
  const [expandedDoneEx, setExpandedDoneEx] = useState<Record<string, boolean>>({});
  const [spotterConfirmed, setSpotterConfirmed] = useState<boolean>(false);
  const [orderOverridden, setOrderOverridden] = useState<boolean>(false);
  const [jointFlags, setJointFlags] = useState<JointFlagId[]>([]);
  const [techniqueByEx, setTechniqueByEx] = useState<Record<string, TechniqueId>>({});
  const [repsEditedKeys, setRepsEditedKeys] = useState<Record<string, boolean>>({});
  const [useWhetstone, setUseWhetstone] = useState<boolean>(false);
  const [useShadowBanner, setUseShadowBanner] = useState<boolean>(false);

  // Isolated 60s Nasal Breathing Primer (4s In / 6s Out)
  const [primerStartedMs, setPrimerStartedMs] = useState<number | null>(null);
  const [primerNowMs, setPrimerNowMs] = useState<number>(() => Date.now());

  // Isolated 45s -> 15s -> 15s Occlusion Timer
  const [occlusionTimer, setOcclusionTimer] = useState<{
    exKey: string;
    startedAtMs: number;
  } | null>(null);
  const [occlusionNowMs, setOcclusionNowMs] = useState<number>(() => Date.now());
  const occlusionPingStageRef = useRef<number>(0);

  const [zeroFinishPrompt, setZeroFinishPrompt] = useState(false);
  const [confirmPartialFinish, setConfirmPartialFinish] = useState(false);
  const [confirmSwapId, setConfirmSwapId] = useState<string | null>(null);
  const [confirmResetFooter, setConfirmResetFooter] = useState(false);
  const [confirmDeleteBonusId, setConfirmDeleteBonusId] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{
    key: string;
    field: "weight" | "reps";
    value: string;
  } | null>(null);
  const [openNoteKey, setOpenNoteKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [bonusPanelOpen, setBonusPanelOpen] = useState(false);
  const [bonusName, setBonusName] = useState("");
  const [bonusMuscle, setBonusMuscle] = useState("Chest");
  const [bonusEquipment, setBonusEquipment] = useState<"load" | "bw">("load");
  const [bonusSets, setBonusSets] = useState("3");
  const [bonusWeight, setBonusWeight] = useState("20");
  const [bonusReps, setBonusReps] = useState("12");

  const wakeRef = useRef<WakeLockSentinelLike | null>(null);
  const scheduleRestNotificationRef = useRef<(fallbackSec?: number) => void>(() => {});
  const primerPingedRef = useRef<boolean>(false);

  const activeSessionHasProgress = Boolean(
    isActiveSessionAliveForDate(activeSession, todayKey) &&
      hasActiveSessionProgress(activeSession)
  );

  const sessionMismatch = Boolean(
    activeSessionHasProgress &&
      activeSession &&
      (activeSession.split !== split ||
        activeSession.arena !== arena ||
        normalizeGateRankInput(activeSession.gateRank as string) !== normRank)
  );

  // Sync IndexedDB activeSession cleanly on mount / switch
  useEffect(() => {
    if (!activeSession || !isActiveSessionAliveForDate(activeSession, todayKey)) {
      syncActiveSession({ reset: true, split, arena, gateRank: normRank });
    } else if (
      !activeSessionHasProgress &&
      (activeSession.split !== split ||
        activeSession.arena !== arena ||
        normalizeGateRankInput(activeSession.gateRank as string) !== normRank)
    ) {
      syncActiveSession({ reset: true, split, arena, gateRank: normRank });
    }
  }, [arena, split, normRank, todayKey, activeSession, activeSessionHasProgress, syncActiveSession]);

  useEffect(() => {
    if (!confirmSwapId) return;
    const t = setTimeout(() => setConfirmSwapId(null), 3000);
    return () => clearTimeout(t);
  }, [confirmSwapId]);

  useEffect(() => {
    if (!confirmPartialFinish) return;
    const t = setTimeout(() => setConfirmPartialFinish(false), 4000);
    return () => clearTimeout(t);
  }, [confirmPartialFinish]);

  useEffect(() => {
    if (!confirmResetFooter) return;
    const t = setTimeout(() => setConfirmResetFooter(false), 3500);
    return () => clearTimeout(t);
  }, [confirmResetFooter]);

  useEffect(() => {
    if (!confirmDeleteBonusId) return;
    const t = setTimeout(() => setConfirmDeleteBonusId(null), 3000);
    return () => clearTimeout(t);
  }, [confirmDeleteBonusId]);

  // Isolated 60s Nasal Primer ticker
  useEffect(() => {
    if (!primerStartedMs) return;
    const id = setInterval(() => {
      const now = Date.now();
      setPrimerNowMs(now);
      const elapsedSec = Math.floor((now - primerStartedMs) / 1000);
      if (elapsedSec >= 60 && !primerPingedRef.current) {
        primerPingedRef.current = true;
        playSystemPing();
      }
    }, 250);
    return () => clearInterval(id);
  }, [primerStartedMs]);

  // Isolated 45s -> 15s -> 15s Occlusion sequence ticker
  useEffect(() => {
    if (!occlusionTimer) return;
    const id = setInterval(() => {
      const now = Date.now();
      setOcclusionNowMs(now);
      const elapsedSec = Math.floor((now - occlusionTimer.startedAtMs) / 1000);
      if (elapsedSec >= 45 && occlusionPingStageRef.current < 1) {
        occlusionPingStageRef.current = 1;
        playSystemPing();
      } else if (elapsedSec >= 60 && occlusionPingStageRef.current < 2) {
        occlusionPingStageRef.current = 2;
        playSystemPing();
      } else if (elapsedSec >= 75 && occlusionPingStageRef.current < 3) {
        occlusionPingStageRef.current = 3;
        playSetLock();
      }
    }, 250);
    return () => clearInterval(id);
  }, [occlusionTimer]);

  // Keep native APK screen awake while Combat HUD is mounted
  useEffect(() => {
    setNativeKeepScreenOn(true);
    return () => {
      setNativeKeepScreenOn(false);
    };
  }, []);

  // Keep S25 Ultra screen awake & auto-reacquire on return from background apps
  useEffect(() => {
    let cancelled = false;
    const requestWake = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      const nav = navigator as unknown as {
        wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> };
      };
      nav.wakeLock
        ?.request("screen")
        .then((sentinel) => {
          if (cancelled) {
            sentinel.release().catch(() => {});
          } else {
            wakeRef.current = sentinel;
            setWakeActive(true);
          }
        })
        .catch(() => setWakeActive(false));
    };

    requestWake();
    const onVis = () => {
      if (document.visibilityState === "visible") requestWake();
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      wakeRef.current?.release().catch(() => {});
      wakeRef.current = null;
    };
  }, []);

  useModalBackDismiss(true, onClose);

  const completedSets = activeSession?.completedSets ?? {};
  const extraSetsByEx = activeSession?.extraSetsByEx ?? {};
  const bonusExercises = activeSession?.bonusExercises ?? [];
  const setLogsMap = activeSession?.setLogs ?? {};
  const draftLoads = activeSession?.draftLoads ?? {};
  const completedWarmupDrills = activeSession?.completedWarmupDrillIds ?? [];
  const completedWarmupSetKeys = activeSession?.completedWarmupSetKeys ?? [];
  const restAfterSetSec = activeSession?.restAfterSetSec ?? {};

  const clampRestTarget = useCallback(
    (sec: number): number => {
      const minSec = breathGuardActive ? 90 : 15;
      return Math.max(minSec, sec);
    },
    [breathGuardActive]
  );

  const rawRestTargetSec = activeSession?.activeRestTargetSec ?? 90;
  const targetSec = clampRestTarget(rawRestTargetSec || 90);

  const benchRefE1rm = useMemo(() => {
    const benchHistory = extractExerciseHistory(days, "cg_bench_heavy");
    const prevBench = exerciseLogs?.cg_bench_heavy;
    return Math.max(
      benchBest?.e1rm ?? 0,
      benchHistory[benchHistory.length - 1]?.bestE1rm ?? 0,
      prevBench ? calibratedE1rm(prevBench.lastWeightKg, prevBench.lastReps) : 0,
      70
    );
  }, [days, exerciseLogs, benchBest]);

  const soloBenchCapKg = useMemo(() => {
    const under85 = Math.floor((benchRefE1rm * 0.84) / 2.5) * 2.5;
    return Math.min(77.5, Math.max(40, under85));
  }, [benchRefE1rm]);

  const clampBenchWeightIfSolo = useCallback(
    (
      isBenchHeavy: boolean,
      proposedWeightKg: number
    ): { weightKg: number; clamped: boolean } => {
      if (!isBenchHeavy || spotterConfirmed) {
        return { weightKg: proposedWeightKg, clamped: false };
      }
      if (proposedWeightKg >= 80 || proposedWeightKg >= benchRefE1rm * 0.85) {
        return { weightKg: soloBenchCapKg, clamped: true };
      }
      return { weightKg: proposedWeightKg, clamped: false };
    },
    [spotterConfirmed, benchRefE1rm, soloBenchCapKg]
  );

  function resolveSetList(
    ex: ExerciseSpec,
    completedMap: Record<string, boolean[]> = completedSets
  ) {
    const isSwapped = Boolean(swappedExercises[ex.id]);
    const activeTrackLoad = isSwapped ? Boolean(ex.swap.trackLoad) : Boolean(ex.trackLoad);
    const activeBodyweightOnly = isSwapped
      ? Boolean(ex.swap.bodyweightOnly)
      : Boolean(ex.bodyweightOnly);
    const baseSets = isSwapped ? ex.swap.sets : ex.sets;
    const activeSets = Math.max(1, Math.min(6, baseSets + (extraSetsByEx[ex.id] ?? 0)));
    const progKey = resolveExerciseProgressKey(ex, isSwapped);
    const prev = exerciseLogs?.[progKey];
    const draft = draftLoads[progKey];
    const stepKg = isSwapped ? (ex.swap.stepKg ?? 2.5) : (ex.stepKg ?? 2.5);
    const isBarbellLift = Boolean(
      isSwapped ? ex.swap.isBarbellCompound : ex.isBarbellCompound
    );
    const isDumbbellLift = Boolean(
      arena === "cg_gym" && stepKg === 2.5 && !isBarbellLift && !activeBodyweightOnly
    );
    const isBenchHeavy = Boolean(ex.trackBench && !isSwapped && progKey === "cg_bench_heavy");

    const meta = inferExerciseMetadata(ex, arena);
    const history = extractExerciseHistory(days, progKey);
    const progression = computeExerciseProgressionTarget({
      ex,
      history,
      arena,
      lowMana: normRank === "low_mana_rir2",
      fatigueBand: readinessSummary.fatigueBand,
      spotterConfirmed,
      jointFlags,
      stallState: stallMap[progKey]?.state,
    });
    const benchWave = isBenchHeavy
      ? resolveBenchWavePrescription(benchRefE1rm, spotterConfirmed)
      : undefined;

    const maxCap =
      normRank === "express_2x"
        ? (ex.maxRepsLowTime ??
          Math.min((ex.maxRepsRegular ?? 15) + 2, 16))
        : (ex.maxRepsRegular ?? 15);
    const hitCapLastTime = Boolean(
      prev &&
        prev.lastReps >= maxCap &&
        prev.allSetsAtCap !== false &&
        !activeBodyweightOnly &&
        !ex.timeBased
    );
    const dbCapped = Boolean(
      isDumbbellLift && prev && prev.lastWeightKg >= 25 && hitCapLastTime
    );
    const canAutoBump = Boolean(
      hitCapLastTime &&
        normRank !== "low_mana_rir2" &&
        lastEffort?.effort !== "fatigued" &&
        !(isDumbbellLift && prev && prev.lastWeightKg >= 25)
    );
    const recoveryHeld = Boolean(
      hitCapLastTime && (normRank === "low_mana_rir2" || lastEffort?.effort === "fatigued")
    );

    const baseFallbackWeight = activeBodyweightOnly
      ? 0
      : canAutoBump && prev
        ? prev.lastWeightKg + stepKg
        : isSwapped
          ? (prev?.lastWeightKg ?? ex.swap.defaultWeightKg ?? 15)
          : isBenchHeavy
            ? (benchWave?.setPrescriptions[0]?.weightKg ??
              prev?.lastWeightKg ??
              activeSession?.benchWeight ??
              benchBest.weightKg ??
              55)
            : ex.trackBench && !isSwapped
              ? (prev?.lastWeightKg ?? ex.defaultWeightKg ?? 50)
              : (prev?.lastWeightKg ?? ex.defaultWeightKg ?? 20);

    let fallbackWeight = dbCapped ? Math.min(25, baseFallbackWeight) : baseFallbackWeight;
    let lowManaScaled = false;
    if (normRank === "low_mana_rir2" && !activeBodyweightOnly && !draft && prev?.lastWeightKg) {
      const floorKg = isBarbellLift ? 20 : stepKg;
      const rawScaled = prev.lastWeightKg * 0.9;
      const snapped = isBarbellLift
        ? Math.max(floorKg, 20 + Math.round((rawScaled - 20) / stepKg) * stepKg)
        : Math.max(floorKg, Math.round(rawScaled / stepKg) * stepKg);
      if (snapped < prev.lastWeightKg) {
        fallbackWeight = snapped;
        lowManaScaled = true;
      }
    }

    const activeRepsStr = isSwapped ? ex.swap.reps : ex.reps;
    const minRepTarget = parseMinRepTarget(activeRepsStr);
    const fallbackReps = canAutoBump
      ? minRepTarget
      : (prev?.lastReps ?? minRepTarget ?? 10);

    const baseWeight = draft?.weightKg ?? fallbackWeight;
    const baseReps = draft?.reps ?? fallbackReps;
    const savedSetArr = setLogsMap[progKey] ?? [];
    const savedDoneArr = completedMap[ex.id] ?? [];

    const setList: ActiveSetDraft[] = Array.from({ length: activeSets }, (_, i) => {
      const waveSet = benchWave?.setPrescriptions[i] ?? benchWave?.setPrescriptions[benchWave.setPrescriptions.length - 1];
      const seededWeight =
        savedSetArr[i]?.weightKg ??
        (isBenchHeavy && waveSet && !draft ? waveSet.weightKg : baseWeight);
      const rawReps =
        savedSetArr[i]?.reps ??
        (isBenchHeavy && waveSet && !draft ? parseMinRepTarget(waveSet.reps) : baseReps);
      const { weightKg: safeWeight } = clampBenchWeightIfSolo(isBenchHeavy, seededWeight);
      return {
        weightKg: safeWeight,
        reps: rawReps,
        done: Boolean(savedDoneArr[i]),
        repsCustomized: Boolean(
          savedSetArr[i]?.repsCustomized || repsEditedKeys[`${progKey}:${i}`]
        ),
      };
    });

    return {
      progKey,
      isSwapped,
      activeTrackLoad,
      activeBodyweightOnly,
      baseSets,
      activeSets,
      isBarbellLift,
      isDumbbellLift,
      isBenchHeavy,
      stepKg,
      setList,
      prev,
      meta,
      progression,
      benchWave,
      autoBumped: Boolean(canAutoBump && !draft && savedSetArr.length === 0),
      recoveryHeld,
      dbCapped,
      lowManaScaled: Boolean(lowManaScaled && savedSetArr.length === 0),
    };
  }

  const totalSets =
    exercises.reduce((acc, ex) => {
      const base = swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
      return acc + Math.max(1, Math.min(6, base + (extraSetsByEx[ex.id] ?? 0)));
    }, 0) + bonusExercises.reduce((acc, b) => acc + b.sets.length, 0);

  const doneSets = sessionMismatch
    ? 0
    : exercises.reduce((acc, ex) => {
        const base = swappedExercises[ex.id] ? ex.swap.sets : ex.sets;
        const count = Math.max(1, Math.min(6, base + (extraSetsByEx[ex.id] ?? 0)));
        const arr = completedSets[ex.id] ?? [];
        return acc + arr.slice(0, count).filter(Boolean).length;
      }, 0) + bonusExercises.reduce((acc, b) => acc + b.sets.filter((s) => s.done).length, 0);

  const warmupOpen = warmupManualOpen ?? doneSets === 0;

  // Compute deduplicated live compound CRIT map (1..12 reps, <= 2 unique exercises per session)
  // and BW REP BEST flags cleanly. Never attach CRIT to !activeTrackLoad exercises.
  const prAudit = (() => {
    const critBestIdxByProgKey: Record<string, number> = {};
    const doneCritProgKeys: string[] = [];
    const bwBestIdxByProgKey: Record<string, number> = {};

    for (const ex of exercises) {
      const resolved = resolveSetList(ex);
      const { progKey, activeTrackLoad, activeBodyweightOnly, setList, prev } = resolved;
      if (!activeTrackLoad || !prev) continue;

      if (activeBodyweightOnly) {
        let topIdx = -1;
        let topReps = prev.bestReps;
        setList.forEach((s, i) => {
          if (s.reps > topReps) {
            topReps = s.reps;
            topIdx = i;
          }
        });
        if (topIdx !== -1) bwBestIdxByProgKey[progKey] = topIdx;
      } else if (prev.bestE1rm > 0) {
        const minDelta = Math.max(0.5, prev.bestE1rm * 0.01);
        let topIdx = -1;
        let topE1rm = prev.bestE1rm + minDelta;
        let hasDoneCrit = false;
        setList.forEach((s, i) => {
          if (s.reps < 1 || s.reps > 12 || s.weightKg <= 0) return;
          const e1 = epley1Rm(s.weightKg, s.reps);
          if (e1 >= topE1rm) {
            topE1rm = e1;
            topIdx = i;
          }
          if (s.done && e1 >= prev.bestE1rm + minDelta) {
            hasDoneCrit = true;
          }
        });
        if (hasDoneCrit && !doneCritProgKeys.includes(progKey) && doneCritProgKeys.length < 2) {
          doneCritProgKeys.push(progKey);
        }
        if (topIdx !== -1) {
          const eligibleBySessionCap =
            doneCritProgKeys.includes(progKey) || doneCritProgKeys.length < 2;
          if (eligibleBySessionCap) {
            critBestIdxByProgKey[progKey] = topIdx;
          }
        }
      }
    }
    return { critBestIdxByProgKey, bwBestIdxByProgKey };
  })();

  function computeUpNextLabel(
    completedMap: Record<string, boolean[]>,
    bonusList: typeof bonusExercises
  ): string | null {
    for (const ex of exercises) {
      const { isSwapped, activeTrackLoad, activeBodyweightOnly, setList } =
        resolveSetList(ex, completedMap);
      const nextIdx = setList.findIndex((item) => !item.done);
      if (nextIdx !== -1) {
        const name = isSwapped ? ex.swap.name : ex.name;
        const item = setList[nextIdx];
        const spec = activeTrackLoad
          ? activeBodyweightOnly
            ? `BW x ${item.reps}`
            : `${item.weightKg}kg x ${item.reps}`
          : "";
        return `${name} · Set ${nextIdx + 1}${spec ? ` (${spec})` : ""}`;
      }
    }
    for (const bonus of bonusList) {
      const nextIdx = bonus.sets.findIndex((s) => !s.done);
      if (nextIdx !== -1) {
        const item = bonus.sets[nextIdx];
        return `${bonus.name} · Set ${nextIdx + 1} (${item.weightKg}kg x ${item.reps})`;
      }
    }
    return null;
  }

  function scheduleRestNotificationFromStore(fallbackSec = 90) {
    const session = useMonarchStore.getState().activeSession;
    if (!session || session.pausedAtMs || !session.lastSetAtMs) {
      cancelNativeRestNotification();
      return;
    }
    const target = clampRestTarget(session.activeRestTargetSec ?? fallbackSec);
    const elapsed = Math.max(0, Math.floor((nowEpochMs() - session.lastSetAtMs) / 1000));
    const remaining = target - elapsed;
    if (remaining <= 0) {
      cancelNativeRestNotification();
      return;
    }
    const nextLabel = computeUpNextLabel(
      session.completedSets ?? {},
      session.bonusExercises ?? []
    );
    scheduleNativeRestNotification(
      remaining,
      "READY TO STRIKE",
      nextLabel || "Next set ready"
    );
  }

  useEffect(() => {
    scheduleRestNotificationRef.current = scheduleRestNotificationFromStore;
  });

  // Switch rest target preset WITHOUT resetting elapsed rest clock (lastSetAtMs)
  const handleSelectRestTarget = useCallback(
    (sec: number) => {
      const clamped = clampRestTarget(sec);
      if (breathGuardActive && sec < 90) {
        addToast({
          title: "BREATH GUARD LOCK",
          message: "Minimum 90s rest enforced for asthma/RHR protection.",
          variant: "warning",
          duration: 2400,
        });
      }
      syncActiveSession({ activeRestTargetSec: clamped });
      scheduleRestNotificationRef.current(clamped);
    },
    [clampRestTarget, breathGuardActive, addToast, syncActiveSession]
  );

  // Restart (or start if idle) rest clock from 0
  const handleRestartRest = useCallback(
    (sec?: number) => {
      const clamped = clampRestTarget(sec ?? targetSec);
      startActiveRestTimer(clamped);
      scheduleRestNotificationRef.current(clamped);
    },
    [clampRestTarget, targetSec, startActiveRestTimer]
  );

  const handleAdjustRest = useCallback(
    (deltaSec: number) => {
      const current = clampRestTarget(activeSession?.activeRestTargetSec ?? targetSec);
      const next = clampRestTarget(current + deltaSec);
      if (breathGuardActive && deltaSec < 0 && current + deltaSec < 90) {
        addToast({
          title: "BREATH GUARD LOCK",
          message: "Minimum 90s rest active.",
          variant: "warning",
          duration: 2000,
        });
      }
      const effectiveDelta = next - current;
      if (activeSession?.lastSetAtMs) {
        extendActiveRestTimer(effectiveDelta);
      } else {
        startActiveRestTimer(next);
      }
      scheduleRestNotificationRef.current(next);
    },
    [
      clampRestTarget,
      activeSession?.activeRestTargetSec,
      activeSession?.lastSetAtMs,
      targetSec,
      breathGuardActive,
      addToast,
      extendActiveRestTimer,
      startActiveRestTimer,
    ]
  );

  const handleResetRest = useCallback(() => {
    clearActiveRestTimer();
    cancelNativeRestNotification();
  }, [clearActiveRestTimer]);

  const handleTogglePause = useCallback(() => {
    toggleActiveSessionPause();
    scheduleRestNotificationRef.current();
  }, [toggleActiveSessionPause]);

  const handleResetSession = useCallback(() => {
    discardActiveSession();
    syncActiveSession({ reset: true, split, arena, gateRank: normRank });
    cancelNativeRestNotification();
    setConfirmResetFooter(false);
    setZeroFinishPrompt(false);
    setSpotterConfirmed(false);
    setOrderOverridden(false);
    setJointFlags([]);
    setTechniqueByEx({});
    setRepsEditedKeys({});
    setWarmupManualOpen(null);
  }, [discardActiveSession, syncActiveSession, split, arena, normRank]);

  const upNextLabel = computeUpNextLabel(completedSets, bonusExercises);
  const rankSpec = GATE_RANKS.find((g) => g.id === normRank) ?? GATE_RANKS[0];

  function commitSetWeight(
    ex: ExerciseSpec,
    progKey: string,
    isBenchHeavy: boolean,
    setIdx: number,
    activeSets: number,
    proposedWeightKg: number,
    currentReps: number
  ) {
    const { weightKg, clamped } = clampBenchWeightIfSolo(isBenchHeavy, proposedWeightKg);
    if (clamped) {
      playSystemPing();
      addToast({
        title: "SPOTTER REQUIRED (>=80 KG / >=85% E1RM)",
        message: `Capped safely to ${weightKg} kg solo. Tap Spotter Confirmed to unlock.`,
        variant: "warning",
        duration: 2800,
      });
    }
    setActiveSetLog(
      progKey,
      setIdx,
      activeSets,
      weightKg,
      currentReps,
      setIdx === 0 ? { exId: ex.id, cascadeUnchecked: true } : undefined
    );
  }

  function commitSetReps(
    ex: ExerciseSpec,
    progKey: string,
    setIdx: number,
    activeSets: number,
    currentWeightKg: number,
    proposedReps: number
  ) {
    setRepsEditedKeys((prevMap) => ({
      ...prevMap,
      [`${progKey}:${setIdx}`]: true,
    }));
    setActiveSetLog(
      progKey,
      setIdx,
      activeSets,
      currentWeightKg,
      Math.max(1, proposedReps),
      setIdx === 0 ? { exId: ex.id, cascadeUnchecked: true } : undefined
    );
  }

  function handleSetTap(
    exId: string,
    setIdx: number,
    totalSetsForEx: number,
    restSec: number,
    opts?: {
      isLiveCrit?: boolean;
      isBwBest?: boolean;
      x?: number;
      y?: number;
    }
  ) {
    setZeroFinishPrompt(false);
    setConfirmPartialFinish(false);
    const effectiveRest = clampRestTarget(restSec);
    const { turnedOn } = toggleActiveSet({
      split,
      arena,
      gateRank: normRank,
      exId,
      setIdx,
      totalSetsForEx,
      restSec: effectiveRest,
    });
    if (turnedOn) {
      scheduleRestNotificationFromStore(effectiveRest);
      if (opts?.isLiveCrit) {
        playPrCrit();
        dispatchCue("pr_crit");
        emitVfx({
          kind: "slash_burst",
          tone: "gold",
          originX: opts.x,
          originY: opts.y,
          label: "CRIT PR!",
        });
        spawnFloat({ text: "CRIT · PR!", tone: "gold", x: opts.x, y: opts.y });
      } else if (opts?.isBwBest) {
        playPrCrit();
        dispatchCue("set_lock");
        emitVfx({
          kind: "set_lock_spark",
          tone: "emerald",
          originX: opts?.x,
          originY: opts?.y,
          label: "REP BEST",
        });
        spawnFloat({ text: "REP BEST!", tone: "green", x: opts?.x, y: opts?.y });
      } else {
        playSetLock();
        dispatchCue("set_lock");
        emitVfx({
          kind: "set_lock_spark",
          tone: "cyan",
          originX: opts?.x,
          originY: opts?.y,
        });
        spawnFloat({
          text: `SET ${setIdx + 1} ✓`,
          tone: "green",
          x: opts?.x,
          y: opts?.y,
        });
      }
    }
  }

  function handleSwap(exId: string, name: string) {
    const hasChecked = (completedSets[exId] ?? []).some(Boolean);
    if (hasChecked && confirmSwapId !== exId) {
      setConfirmSwapId(exId);
      playSystemPing();
      return;
    }
    if (hasChecked) {
      const nextCompleted = { ...completedSets };
      delete nextCompleted[exId];
      syncActiveSession({ completedSets: nextCompleted });
    }
    setConfirmSwapId(null);
    toggleExerciseSwap(exId);
    playSystemPing();
    dispatchCue("set_lock");
    addToast({
      title: "IRON SWAP INVOKED",
      message: `Swapped station: ${name}`,
      variant: "quest",
      duration: 2400,
    });
  }

  function submitWorkout() {
    const loggedExercises: Array<{
      key: string;
      weightKg: number;
      reps: number;
      isBench?: boolean;
      allSetsAtCap?: boolean;
    }> = [];
    const exerciseDetails: LoggedExerciseDetail[] = [];
    let dominantTechnique: TechniqueId = "standard";
    let maxTechFactor = 1.0;

    for (const ex of exercises) {
      const { progKey, isSwapped, activeTrackLoad, activeBodyweightOnly, setList } =
        resolveSetList(ex);
      if (!activeTrackLoad) continue;

      const completedPairs = setList
        .map((s, origIdx) => ({ s, origIdx }))
        .filter(({ s }) => s.done);
      if (completedPairs.length === 0) continue;

      const selectedTech = techniqueByEx[progKey] ?? "standard";
      if (TECHNIQUE_FACTOR[selectedTech] > maxTechFactor) {
        maxTechFactor = TECHNIQUE_FACTOR[selectedTech];
        dominantTechnique = selectedTech;
      }

      const completedSetItems = completedPairs.map((p) => p.s);
      const maxCap =
        normRank === "express_2x"
          ? (ex.maxRepsLowTime ?? Math.min((ex.maxRepsRegular ?? 15) + 2, 16))
          : (ex.maxRepsRegular ?? 15);

      const allSetsAtCap = completedSetItems.every((s) => s.reps >= maxCap);
      const bestSet = completedSetItems.reduce((best, cur) => {
        const bestScore = best.weightKg > 0 ? epley1Rm(best.weightKg, best.reps) : best.reps;
        const curScore = cur.weightKg > 0 ? epley1Rm(cur.weightKg, cur.reps) : cur.reps;
        return curScore >= bestScore ? cur : best;
      }, completedSetItems[0]);

      const bestE1rm =
        bestSet.weightKg > 0 ? epley1Rm(bestSet.weightKg, bestSet.reps) : bestSet.reps;
      const exTonnageKg = activeBodyweightOnly
        ? 0
        : Math.round(
            completedSetItems.reduce(
              (sum, s) => sum + (s.weightKg > 0 && s.reps > 0 ? s.weightKg * s.reps : 0),
              0
            )
          );
      const archivedSets: LoggedSetDetail[] = completedPairs.map(({ s, origIdx }) => {
        const restLogged = restAfterSetSec[ex.id]?.[origIdx];
        return {
          setNumber: origIdx + 1,
          weightKg: s.weightKg,
          reps: s.reps,
          ...(restLogged !== undefined ? { restAfterSec: restLogged } : {}),
        };
      });

      exerciseDetails.push({
        key: progKey,
        name: isSwapped ? ex.swap.name : ex.name,
        muscleGroup: ex.muscleGroup,
        ...(isSwapped ? { swapped: true } : {}),
        sets: archivedSets,
        bestE1rm,
        tonnageKg: exTonnageKg,
        allSetsAtCap,
      });

      loggedExercises.push({
        key: progKey,
        weightKg: bestSet.weightKg,
        reps: bestSet.reps,
        isBench: Boolean(ex.trackBench && !isSwapped),
        allSetsAtCap,
      });
    }

    for (const bonus of bonusExercises) {
      const completedBonusPairs = bonus.sets
        .map((s, origIdx) => ({ s, origIdx }))
        .filter(({ s }) => s.done);
      if (completedBonusPairs.length === 0) continue;

      const completedSetItems = completedBonusPairs.map((p) => p.s);
      const bestSet = completedSetItems.reduce((best, cur) => {
        const bestScore = best.weightKg > 0 ? epley1Rm(best.weightKg, best.reps) : best.reps;
        const curScore = cur.weightKg > 0 ? epley1Rm(cur.weightKg, cur.reps) : cur.reps;
        return curScore >= bestScore ? cur : best;
      }, completedSetItems[0]);

      const bestE1rm =
        bestSet.weightKg > 0 ? epley1Rm(bestSet.weightKg, bestSet.reps) : bestSet.reps;
      const exTonnageKg = Math.round(
        completedSetItems.reduce(
          (sum, s) => sum + (s.weightKg > 0 && s.reps > 0 ? s.weightKg * s.reps : 0),
          0
        )
      );
      const archivedSets: LoggedSetDetail[] = completedBonusPairs.map(({ s, origIdx }) => {
        const restLogged = restAfterSetSec[bonus.id]?.[origIdx];
        return {
          setNumber: origIdx + 1,
          weightKg: s.weightKg,
          reps: s.reps,
          ...(restLogged !== undefined ? { restAfterSec: restLogged } : {}),
        };
      });

      const slug = bonus.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      const bonusKey = `bonus_${slug || bonus.id}`;

      exerciseDetails.push({
        key: bonusKey,
        name: bonus.name,
        muscleGroup: bonus.muscleGroup,
        sets: archivedSets,
        bestE1rm,
        tonnageKg: exTonnageKg,
      });

      loggedExercises.push({
        key: bonusKey,
        weightKg: bestSet.weightKg,
        reps: bestSet.reps,
        isBench: false,
      });
    }

    const heavyBenchEntry = loggedExercises.find((x) => x.key === "cg_bench_heavy");
    const tonnageKg = Math.round(
      exerciseDetails.reduce((acc, ex) => acc + ex.tonnageKg, 0)
    );

    const storeSnapshot = useMonarchStore.getState();
    const beforeXp = storeSnapshot.legacyXp + storeSnapshot.earnedXp;
    const comboMultiplier = computeStreakAndCombo(storeSnapshot.days).comboMultiplier;
    const preTodayKey = getTodayKey();
    const raidBefore = computeDungeonRaidState(storeSnapshot.days, preTodayKey);

    const res = completeGateWorkout({
      split: split as SplitId,
      arena: arena as ArenaId,
      gateRank: normRank as GateRankId,
      setsCompleted: doneSets,
      benchWeightKg: heavyBenchEntry?.weightKg,
      benchReps: heavyBenchEntry?.reps,
      spotterConfirmed,
      orderOverridden,
      jointFlags: jointFlags.length > 0 ? jointFlags : undefined,
      techniqueUsed: dominantTechnique !== "standard" ? dominantTechnique : undefined,
      useWhetstone,
      useShadowBanner,
      loggedExercises,
      tonnageKg,
      exerciseDetails,
    });

    const afterState = useMonarchStore.getState();
    const afterXp = afterState.legacyXp + afterState.earnedXp;
    const raidAfter = computeDungeonRaidState(afterState.days, res.dateKey);
    const todayAfter = afterState.days[res.dateKey];
    const latestWo = todayAfter?.workouts?.[todayAfter.workouts.length - 1];
    const dmgInfo = latestWo
      ? computeWorkoutBossDamage(
          latestWo,
          Boolean(todayAfter?.dinnerSkipped)
        )
      : { damage: res.bossDamageDealt, isCrit: res.prsHit > 0, armorBroken: false };

    const bossSlain = raidAfter.slainBosses.length > raidBefore.slainBosses.length;
    const bossSlayGoldGain = Math.max(
      0,
      raidAfter.bossSlayGoldTotal - raidBefore.bossSlayGoldTotal
    );
    const goldEarned =
      latestWo?.combatMeta?.goldEarned ??
      bossSlayGoldGain + 50 + (res.prsHit ?? 0) * 60;
    const nextSpec = SPLITS.find((s) => s.id === res.nextSplit);
    const nextHint = nextSpec ? nextSpec.label : "";

    if (res.isPr || res.prsHit > 0) {
      playPrCrit();
      dispatchCue("pr_crit");
    } else {
      playQuestComplete();
      dispatchCue("quest_complete");
    }

    emitVfx({
      kind: bossSlain ? "boss_slain" : dmgInfo.isCrit ? "slash_burst" : "armor_break",
      tone: bossSlain || dmgInfo.isCrit ? "gold" : "cyan",
    });

    setZeroFinishPrompt(false);
    setConfirmPartialFinish(false);
    cancelNativeRestNotification();
    onClose();
    showGateCleared({
      workoutId: res.workoutId,
      dateKey: res.dateKey,
      splitTitle: formatSplitHeading(split),
      rankTag: rankSpec.tag,
      setsCompleted: doneSets,
      totalSets,
      tonnageKg,
      durationMin: res.durationMin,
      avgRestSec: res.avgRestSec,
      bossDamageDealt: latestWo?.combatMeta?.cappedDamage ?? dmgInfo.damage,
      bossName: raidBefore.currentBoss.name,
      isCrit: dmgInfo.isCrit,
      bossHpBefore: raidBefore.currentBossHpRemaining,
      bossHpAfter: bossSlain ? 0 : raidAfter.currentBossHpRemaining,
      bossMaxHp: raidBefore.currentBoss.hpMax,
      bossSlain,
      goldEarned,
      xpAwarded: res.xpAwarded,
      comboMultiplier,
      prsHit: res.prsHit,
      newBenchE1rm: res.newE1rm,
      isBenchPr: res.isPr,
      beforeXp,
      afterXp,
      nextSplitLabel: nextHint,
    });
  }

  function handleFinishClick() {
    if (doneSets === 0) {
      setZeroFinishPrompt(true);
      setConfirmPartialFinish(false);
      playSystemPing();
      return;
    }
    if (doneSets < totalSets && !confirmPartialFinish) {
      setConfirmPartialFinish(true);
      playSystemPing();
      return;
    }
    setConfirmPartialFinish(false);
    submitWorkout();
  }

  function handleCloseEmptyGate() {
    discardActiveSession();
    setZeroFinishPrompt(false);
    setConfirmPartialFinish(false);
    cancelNativeRestNotification();
    onClose();
  }

  function handleSwitchToRestFromSheet() {
    const alreadyRest = Boolean(days[todayKey]?.restDay);
    const res = alreadyRest ? { isRest: true, xpAwarded: 0 } : toggleRestDay();
    discardActiveSession();
    playSystemPing();
    addToast({
      title: "REST DAY ACTIVE",
      message:
        res.xpAwarded > 0
          ? `Recovery protected (+${res.xpAwarded} XP) + Supercomp +10% armed for next lift.`
          : "Recovery protected + Supercomp +10% armed for next lift.",
      variant: "info",
    });
    setZeroFinishPrompt(false);
    setConfirmPartialFinish(false);
    cancelNativeRestNotification();
    onClose();
  }

  const showArmoryStrip =
    playerIdentity.unlockedTitles.length > 1 ||
    consumableWhetstoneCount > 0 ||
    consumableShadowBannerCount > 0;

  const restCycleTargets = breathGuardActive ? [90, 120, 180] : [60, 90, 120, 180];
  const nextRestCycleTarget = (() => {
    const idx = restCycleTargets.indexOf(targetSec);
    return restCycleTargets[(idx + 1) % restCycleTargets.length] ?? 90;
  })();

  const primerElapsedSec = primerStartedMs
    ? Math.max(0, Math.floor((primerNowMs - primerStartedMs) / 1000))
    : 0;
  const primerRemainingSec = Math.max(0, 60 - primerElapsedSec);
  const primerCyclePos = primerElapsedSec % 10;
  const primerCueLabel =
    primerElapsedSec >= 60
      ? "Primer Complete"
      : primerCyclePos < 4
        ? `Inhale (${4 - primerCyclePos}s)`
        : `Exhale (${10 - primerCyclePos}s)`;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Combat HUD"
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 28 }}
      transition={{ type: "spring", stiffness: 360, damping: 32 }}
      className="fixed inset-0 z-[60] flex flex-col bg-[var(--surface-0)] text-[var(--text-primary)]"
      style={{ top: "var(--native-safe-top, 0px)" }}
    >
      <CombatClockHeader
        splitTitle={formatSplitHeading(split)}
        showBlockBadge={arena === "cg_gym"}
        blockLabel={mesocycleBlock === "block_2" ? "B2" : "B1"}
        wakeActive={wakeActive}
        doneSets={doneSets}
        totalSets={totalSets}
        arenaLabel={arena === "cg_gym" ? "CG Gym" : arena === "home_zero" ? "Home" : "Hotel"}
        rankTag={rankSpec.tag}
        activeSession={activeSession}
        activeSessionHasProgress={activeSessionHasProgress}
        upNextLabel={upNextLabel}
        targetSec={targetSec}
        breathGuardActive={breathGuardActive}
        breathGuardReason={breathGuard?.reason}
        onToggleBreathGuard={() => toggleBreathGuard()}
        onUpdateRestTarget={handleSelectRestTarget}
        onSelectRestTarget={handleSelectRestTarget}
        onRestartRest={() => handleRestartRest(targetSec)}
        onAdjustRest={handleAdjustRest}
        onResetRest={handleResetRest}
        onTogglePause={handleTogglePause}
        onResetSession={handleResetSession}
        onClose={onClose}
      />

      {/* Main Scrollable Combat Body */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-3.5 pb-[calc(152px+env(safe-area-inset-bottom))] max-w-lg w-full mx-auto">
        {/* In-Sheet 44px Arena / Split / Mode Switcher */}
        <div className="grid grid-cols-[0.82fr_0.95fr_1.33fr] gap-1.5">
          <label className="min-w-0">
            <span className="sr-only">Arena</span>
            <select
              aria-label="Combat Arena"
              value={arena}
              onChange={(e) => setArena(e.target.value as ArenaId)}
              className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] truncate focus:outline-none focus:border-[var(--sys-accent)]"
            >
              {ARENAS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id === "cg_gym" ? "CG Gym" : a.id === "home_zero" ? "Home" : "Hotel"}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0">
            <span className="sr-only">Split</span>
            <select
              aria-label="Combat Split"
              value={split}
              onChange={(e) => setSplit(e.target.value as SplitId)}
              className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] truncate focus:outline-none focus:border-[var(--sys-accent)]"
            >
              {SPLITS.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {formatSplitHeading(sp.id)}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0">
            <span className="sr-only">Mode</span>
            <select
              aria-label="Gate Mode"
              value={normRank}
              onChange={(e) => setGateRank(e.target.value as GateRankId)}
              className="w-full h-11 px-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] focus:outline-none focus:border-[var(--sys-accent)]"
            >
              {GATE_RANKS.map((rk) => (
                <option key={rk.id} value={rk.id}>
                  {rk.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Conditional 2-Row 44px Armory Strip (collapsed when empty) */}
        {showArmoryStrip && (
          <div className="rounded-2xl p-2.5 border border-[var(--border-subtle)] bg-[var(--surface-1)] space-y-2">
            {playerIdentity.unlockedTitles.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)] shrink-0">
                  Title
                </span>
                <select
                  aria-label="Equip System Title"
                  value={equippedTitleId ?? "awakened_hunter"}
                  onChange={(e) => {
                    const out = equipTitle(e.target.value);
                    if (!out.ok && out.reason) {
                      addToast({ title: "TITLE LOCKED", message: out.reason, variant: "warning" });
                    } else {
                      playSystemPing();
                    }
                  }}
                  className="flex-1 min-w-0 h-11 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:border-[var(--sys-accent)]"
                >
                  {SYSTEM_TITLES.filter((t) => playerIdentity.unlockedTitleIds.includes(t.id)).map(
                    (t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.bonusTag})
                      </option>
                    )
                  )}
                </select>
              </div>
            )}

            {(consumableWhetstoneCount > 0 || consumableShadowBannerCount > 0) && (
              <div className="grid grid-cols-2 gap-2">
                {consumableWhetstoneCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setUseWhetstone((v) => !v)}
                    className={`h-11 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      useWhetstone
                        ? "border-[#f59e0b]/60 bg-[#f59e0b]/18 text-[#fbbf24]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <Sparkles size={13} />
                    <span className="truncate">
                      Whetstone ({consumableWhetstoneCount})
                    </span>
                  </button>
                )}
                {consumableShadowBannerCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setUseShadowBanner((v) => !v)}
                    className={`h-11 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      useShadowBanner
                        ? "border-[#8b5cf6]/60 bg-[#8b5cf6]/18 text-[#c4b5fd]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <ShieldAlert size={13} />
                    <span className="truncate">
                      Banner ({consumableShadowBannerCount})
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Session Mismatch Guard */}
        {sessionMismatch && activeSession && (
          <div className="p-3 rounded-2xl bg-[#f59e0b]/10 border border-[#f59e0b]/35 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#fbbf24]">
              <AlertTriangle size={14} />
              <span>Active {formatSplitHeading(activeSession.split)} session in progress</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Checking sets here will replace your earlier{" "}
              {formatSplitHeading(activeSession.split)} sets unless you resume it.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSplit(activeSession.split);
                  setArena(activeSession.arena);
                  setGateRank(normalizeGateRankInput(activeSession.gateRank as string));
                }}
                className="h-11 px-3 rounded-xl text-xs font-semibold"
                style={{
                  background: "var(--sys-cta-bg, var(--sys-accent-2))",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                Resume {formatSplitHeading(activeSession.split)}
              </button>
              <button
                type="button"
                onClick={() => {
                  syncActiveSession({ reset: true, split, arena, gateRank: normRank });
                  cancelNativeRestNotification();
                }}
                className="h-11 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] text-xs font-medium"
              >
                Start fresh
              </button>
            </div>
          </div>
        )}

        {/* Beru Low-Mana Guard Banner (<=72 chars) */}
        {normRank === "low_mana_rir2" && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#8b5cf6]/12 border border-[#8b5cf6]/35 text-xs text-[#c4b5fd]">
            Beru Guard: stay RIR 2-3 (~90% load) so CNS stays crisp.
          </div>
        )}

        {split === "cardio_pool" && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
            Lift BEFORE CG Pool swim - steady nasal pace, keep knees calm.
          </div>
        )}

        {/* Simple Pre-Lift Warm-Up + 60s Nasal Primer */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] overflow-hidden">
          <button
            type="button"
            onClick={() => setWarmupManualOpen(!warmupOpen)}
            className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Flame size={14} className="text-[#f59e0b] shrink-0" />
              <span className="text-xs font-semibold tracking-wide text-[var(--text-primary)] truncate">
                Simple Warm-Up (3-5 min)
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono tabular-nums text-[#4ade80]">
                {warmupDrills.filter((d) => completedWarmupDrills.includes(d.id)).length}/
                {warmupDrills.length}
              </span>
              {warmupOpen ? (
                <ChevronUp size={15} className="text-[var(--text-muted)]" />
              ) : (
                <ChevronDown size={15} className="text-[var(--text-muted)]" />
              )}
            </div>
          </button>

          {warmupOpen && (
            <div className="px-3.5 pb-3 pt-2 space-y-2 border-t border-[var(--border-subtle)]">
              {/* Isolated 60s Nasal Breathing Primer (4s In / 6s Out) */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (primerStartedMs && primerRemainingSec > 0) {
                      setPrimerStartedMs(null);
                      primerPingedRef.current = false;
                    } else {
                      primerPingedRef.current = false;
                      const now = Date.now();
                      setPrimerNowMs(now);
                      setPrimerStartedMs(now);
                      playSystemPing();
                    }
                  }}
                  className={`flex-1 h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors ${
                    primerStartedMs && primerRemainingSec > 0
                      ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                      : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Wind size={13} />
                    <span>
                      {primerStartedMs
                        ? `${primerCueLabel}`
                        : "60s Nasal Primer (4s In / 6s Out)"}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {primerStartedMs ? `${primerRemainingSec}s` : "Start"}
                  </span>
                </button>
              </div>

              {warmupDrills.map((drill) => {
                const done = completedWarmupDrills.includes(drill.id);
                return (
                  <button
                    key={drill.id}
                    type="button"
                    onClick={() => toggleWarmupDrill(drill.id)}
                    className={`w-full min-h-[44px] p-2.5 rounded-xl border text-left flex items-start justify-between gap-2.5 transition-colors ${
                      done
                        ? "bg-[#22c55e]/12 border-[#22c55e]/40"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] hover:border-[var(--border-accent)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        {drill.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                        {drill.cue}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-1 rounded-lg font-mono text-[11px] inline-flex items-center gap-1 ${
                        done
                          ? "bg-[#22c55e]/20 text-[#4ade80]"
                          : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {done && <Check size={11} />}
                      <span>{drill.durationOrReps}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Exercise Cards */}
        {exercises.map((ex, idx) => {
          const {
            progKey,
            isSwapped,
            activeTrackLoad,
            activeBodyweightOnly,
            baseSets,
            activeSets,
            isBarbellLift,
            isBenchHeavy,
            stepKg,
            setList,
            prev,
            meta,
            progression,
            benchWave,
            autoBumped,
            recoveryHeld,
            dbCapped,
            lowManaScaled,
          } = resolveSetList(ex);

          const activeName = isSwapped ? ex.swap.name : ex.name;
          const activeReps = isSwapped ? ex.swap.reps : ex.reps;
          const activeLoad = isSwapped ? ex.swap.load : ex.load;
          const activeCue = isSwapped ? ex.swap.cue : ex.cue;
          const hasTip = Boolean(activeCue || (!isSwapped && ex.pairHint));
          const tipOpen = Boolean(openTips[ex.id]);
          const jointPanelOpen = Boolean(openJointEx[ex.id]);
          const savedNote = exerciseNotes[progKey];
          const noteEditorOpen = openNoteKey === progKey;
          const selectedTech = techniqueByEx[progKey] ?? "standard";
          const equipBadge = formatEquipmentBadge(meta.equipmentType);
          const isOcclusion = isOcclusionExercise(ex, isSwapped);

          const showLowerDivider =
            idx > 0 &&
            ex.blockSection === "lower" &&
            exercises[idx - 1]?.blockSection === "upper";

          const maxCap =
            normRank === "express_2x"
              ? (ex.maxRepsLowTime ?? Math.min((ex.maxRepsRegular ?? 15) + 2, 16))
              : (ex.maxRepsRegular ?? 15);
          const readyToBump = Boolean(
            prev &&
              prev.lastReps >= maxCap &&
              prev.allSetsAtCap !== false &&
              !activeBodyweightOnly
          );
          const exceededCapInSession = Boolean(
            !activeBodyweightOnly &&
              !ex.timeBased &&
              setList.some((s) => s.done && s.reps > maxCap)
          );
          const isCompoundLift =
            isBarbellLift ||
            meta.isPrimaryCompound ||
            (ex.restSec >= 90 &&
              (setList[0]?.weightKg ?? 0) >= 35 &&
              activeTrackLoad &&
              !activeBodyweightOnly);
          const targetWeightKg = setList[0]?.weightKg ?? 0;
          const plateBreakdown =
            isBarbellLift && !activeBodyweightOnly
              ? formatBarbellPlateBreakdown(targetWeightKg)
              : null;
          const warmupSets = computeWarmupSets(targetWeightKg, isCompoundLift, {
            stepKg,
            isBarbell: isBarbellLift,
          });
          const allExSetsDone = setList.length > 0 && setList.every((s) => s.done);
          const isCollapsedCleared = allExSetsDone && !expandedDoneEx[ex.id];

          // Non-blocking prereqGuard resolution
          const prereqEx = ex.prereqGuard?.requiresAnyKeys?.length
            ? exercises.find((cand) => {
                const candKey = cand.progressKey ?? cand.id;
                return (
                  ex.prereqGuard?.requiresAnyKeys?.includes(cand.id) ||
                  ex.prereqGuard?.requiresAnyKeys?.includes(candKey)
                );
              })
            : undefined;
          const prereqSatisfied = !ex.prereqGuard?.requiresAnyKeys?.length
            ? true
            : exercises.some((cand) => {
                const candKey = cand.progressKey ?? cand.id;
                const matches =
                  ex.prereqGuard?.requiresAnyKeys?.includes(cand.id) ||
                  ex.prereqGuard?.requiresAnyKeys?.includes(candKey);
                return matches && (completedSets[cand.id] ?? []).some(Boolean);
              });
          const swimBeforeLiftWarning = Boolean(
            ex.prereqGuard?.warnsIfBeforeKeys?.length && doneSets === 0
          );
          const showPrereqBanner =
            !orderOverridden &&
            Boolean(ex.prereqGuard) &&
            (!prereqSatisfied || swimBeforeLiftWarning);

          // Deduplicated live CRIT / BW REP BEST index checks
          const critSetIdx = prAudit.critBestIdxByProgKey[progKey] ?? -1;
          const bwBestSetIdx = prAudit.bwBestIdxByProgKey[progKey] ?? -1;

          // Best set summary for collapsed CLEARED card
          const topDoneSet = setList.reduce<ActiveSetDraft | null>((best, s) => {
            if (!s.done) return best;
            if (!best) return s;
            const sScore = s.weightKg > 0 ? epley1Rm(s.weightKg, s.reps) : s.reps;
            const bScore = best.weightKg > 0 ? epley1Rm(best.weightKg, best.reps) : best.reps;
            return sScore > bScore ? s : best;
          }, null);

          // Isolated 45s -> 15s -> 15s Occlusion status for this exercise
          const occlActive = occlusionTimer?.exKey === ex.id;
          const occlElapsed = occlActive && occlusionTimer
            ? Math.max(0, Math.floor((occlusionNowMs - occlusionTimer.startedAtMs) / 1000))
            : 0;
          const occlPhaseLabel = !occlActive
            ? "45s -> 15s -> 15s"
            : occlElapsed < 45
              ? `Wall Sit ${45 - occlElapsed}s`
              : occlElapsed < 60
                ? `Shakeout ${60 - occlElapsed}s`
                : occlElapsed < 75
                  ? `Squat Iso ${75 - occlElapsed}s`
                  : "Occlusion Set Done";

          if (isCollapsedCleared) {
            return (
              <div key={ex.id} id={`combat-ex-${ex.id}`} className="space-y-3">
                {showLowerDivider && (
                  <div
                    className="px-4 py-2.5 rounded-xl bg-[var(--surface-0)] border text-xs text-center font-medium"
                    style={{
                      borderColor: "rgba(var(--sys-rgb), 0.3)",
                      color: "var(--sys-accent)",
                    }}
                  >
                    Lower Block - take a 5-min water/electrolyte reset before legs
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setExpandedDoneEx((p) => ({ ...p, [ex.id]: true }))}
                  className="w-full min-h-[52px] px-3 py-2 rounded-2xl border bg-[#0f1a15] border-[#22c55e]/35 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/40 font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[#4ade80] shrink-0">
                        CLEARED
                      </span>
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {activeName}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate mt-0.5">
                      {activeSets} sets
                      {topDoneSet
                        ? activeBodyweightOnly
                          ? ` · Top BW x ${topDoneSet.reps}`
                          : activeTrackLoad
                            ? ` · Top ${topDoneSet.weightKg}kg x ${topDoneSet.reps}`
                            : ""
                        : ""}
                    </p>
                  </div>
                  <div className="w-11 h-11 rounded-xl bg-[#22c55e]/15 text-[#4ade80] flex items-center justify-center shrink-0">
                    <ChevronDown size={16} />
                  </div>
                </button>
              </div>
            );
          }

          return (
            <div key={ex.id} id={`combat-ex-${ex.id}`} className="space-y-3">
              {showLowerDivider && (
                <div
                  className="px-4 py-2.5 rounded-xl bg-[var(--surface-0)] border text-xs text-center font-medium"
                  style={{
                    borderColor: "rgba(var(--sys-rgb), 0.3)",
                    color: "var(--sys-accent)",
                  }}
                >
                  Lower Block - take a 5-min water/electrolyte reset before legs
                </div>
              )}

              <motion.div
                layout="position"
                animate={
                  isSwapped
                    ? { borderColor: ["rgba(139,92,246,0.9)", "rgba(139,92,246,0.35)"] }
                    : undefined
                }
                transition={{ duration: 0.45 }}
                className={`rounded-2xl px-2.5 py-3 border transition-colors ${
                  isSwapped
                    ? "bg-[#151226] border-[#8b5cf6]/40"
                    : allExSetsDone
                      ? "bg-[#0f1a15] border-[#22c55e]/35"
                      : "bg-[var(--surface-1)] border-[var(--border-subtle)]"
                }`}
              >
                {/* Card Header + 44x44 Action Buttons */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                        {activeName}
                      </h3>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-secondary)]">
                        {equipBadge}
                      </span>
                      {allExSetsDone && (
                        <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/40 font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[#4ade80]">
                          CLEARED
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {ex.muscleGroup} · {activeSets} x {activeReps} · {activeLoad}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {allExSetsDone && (
                      <button
                        type="button"
                        onClick={() => setExpandedDoneEx((p) => ({ ...p, [ex.id]: false }))}
                        className="h-11 w-11 rounded-xl bg-[#22c55e]/15 text-[#4ade80] flex items-center justify-center"
                        aria-label={`Collapse ${activeName}`}
                      >
                        <ChevronUp size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (noteEditorOpen) {
                          setOpenNoteKey(null);
                        } else {
                          setOpenNoteKey(progKey);
                          setNoteDraft(savedNote ?? "");
                        }
                      }}
                      className={`h-11 w-11 rounded-xl text-xs font-medium inline-flex items-center justify-center transition-colors ${
                        savedNote
                          ? "bg-[#f59e0b]/15 border border-[#f59e0b]/40 text-[#fbbf24]"
                          : noteEditorOpen
                            ? "bg-[var(--surface-3)] text-[var(--text-primary)]"
                            : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                      }`}
                      aria-label={`Exercise note for ${activeName}`}
                      title={savedNote ? `Note: ${savedNote}` : "Add exercise note"}
                    >
                      <MessageSquare size={15} />
                    </button>
                    {hasTip && (
                      <button
                        type="button"
                        onClick={() => setOpenTips((p) => ({ ...p, [ex.id]: !p[ex.id] }))}
                        className={`h-11 min-w-[44px] px-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                          tipOpen
                            ? "bg-[var(--surface-3)] text-[var(--text-primary)]"
                            : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                        }`}
                      >
                        <Info size={14} /> <span>Tip</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSwap(ex.id, activeName)}
                      className={`h-11 min-w-[44px] px-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                        confirmSwapId === ex.id
                          ? "bg-[#f59e0b]/25 border border-[#f59e0b]/50 text-[#fcd34d]"
                          : isSwapped
                            ? "bg-[#8b5cf6]/25 text-[#c4b5fd]"
                            : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <RefreshCw size={13} />
                      <span>
                        {confirmSwapId === ex.id
                          ? "Clear?"
                          : isSwapped
                            ? "Revert"
                            : "Swap"}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Always-Visible GuardBadge Pill (<= 42 chars, zero [!] prefix) & RIR Lock */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-[#f59e0b]/12 border border-[#f59e0b]/35 text-[11px] font-mono font-medium text-[#fbbf24]">
                    {meta.guardBadge.slice(0, 42)}
                  </span>
                  {isCompoundLift && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)]">
                      {normRank === "low_mana_rir2" ? "RIR 2-3" : ">= RIR 1-2"}
                    </span>
                  )}
                  {benchWave && (
                    <span
                      className="px-2 py-0.5 rounded-full border text-[11px] font-mono font-semibold"
                      style={{
                        backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                        borderColor: "rgba(var(--sys-rgb), 0.4)",
                        color: "var(--sys-accent)",
                      }}
                    >
                      {benchWave.phaseLabel}
                    </span>
                  )}
                </div>

                {/* Non-blocking Prereq Guard / Swim-after-Lift Guard */}
                {showPrereqBanner && ex.prereqGuard && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-[#f59e0b]/12 border border-[#f59e0b]/40 space-y-2">
                    <p className="text-xs text-[#fcd34d] font-medium">
                      {ex.prereqGuard.message}
                    </p>
                    <div className="flex items-center gap-2">
                      {prereqEx && (
                        <button
                          type="button"
                          onClick={() => {
                            const el = document.getElementById(`combat-ex-${prereqEx.id}`);
                            el?.scrollIntoView({ behavior: "smooth", block: "center" });
                          }}
                          className="flex-1 h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[#f59e0b]/45 text-xs font-semibold text-[#fbbf24]"
                        >
                          Go to Prereq
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setOrderOverridden(true)}
                        className="flex-1 h-11 px-3 rounded-xl bg-[var(--surface-2)] text-xs font-medium text-[var(--text-primary)]"
                      >
                        Busy - Override
                      </button>
                    </div>
                  </div>
                )}

                {/* Dual-Locked Spotter Confirmed Gate on Heavy Bench */}
                {isBenchHeavy && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSpotterConfirmed(true);
                        playSetLock();
                      }}
                      className={`h-11 px-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        spotterConfirmed
                          ? "bg-[#22c55e]/20 border-[#22c55e]/55 text-[#4ade80]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      Spotter Confirmed
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSpotterConfirmed(false);
                        let clampedAny = false;
                        setList.forEach((s, setIdx) => {
                          if (s.weightKg >= 80 || s.weightKg >= benchRefE1rm * 0.85) {
                            clampedAny = true;
                            setActiveSetLog(progKey, setIdx, activeSets, soloBenchCapKg, s.reps);
                          }
                        });
                        if (clampedAny) {
                          addToast({
                            title: `SOLO CAP APPLIED (${soloBenchCapKg} KG)`,
                            message: "Bench sets >=80 kg or >=85% e1RM clamped to solo limit.",
                            variant: "warning",
                            duration: 2400,
                          });
                        }
                        playSystemPing();
                      }}
                      className={`h-11 px-2.5 rounded-xl border text-xs font-medium transition-colors ${
                        !spotterConfirmed
                          ? "bg-[#f59e0b]/15 border-[#f59e0b]/45 text-[#fbbf24]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      Solo Cap &lt;= {soloBenchCapKg}kg
                    </button>
                  </div>
                )}

                {savedNote && !noteEditorOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenNoteKey(progKey);
                      setNoteDraft(savedNote);
                    }}
                    className="mt-2 w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#f59e0b]/10 border border-[#f59e0b]/30 text-left text-xs text-[#fcd34d] flex items-center gap-1.5"
                  >
                    <MessageSquare size={12} className="shrink-0 text-[#fbbf24]" />
                    <span className="truncate">{savedNote}</span>
                  </button>
                )}

                {noteEditorOpen && (
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          setExerciseNote(progKey, noteDraft);
                          setOpenNoteKey(null);
                        } else if (e.key === "Escape") {
                          setOpenNoteKey(null);
                        }
                      }}
                      placeholder="e.g. left shoulder tight, use straps..."
                      autoFocus
                      className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[var(--surface-0)] border border-[#f59e0b]/45 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setExerciseNote(progKey, noteDraft);
                        setOpenNoteKey(null);
                      }}
                      className="h-11 px-3 rounded-xl text-xs font-semibold shrink-0"
                      style={{
                        background: "var(--sys-cta-bg, var(--sys-accent-2))",
                        color: "var(--sys-cta-fg, #ffffff)",
                      }}
                    >
                      Save
                    </button>
                    {savedNote && (
                      <button
                        type="button"
                        onClick={() => {
                          setExerciseNote(progKey, "");
                          setOpenNoteKey(null);
                        }}
                        className="h-11 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[#ef4444] text-xs shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}

                {tipOpen && hasTip && (
                  <div className="mt-2.5 p-3 rounded-xl bg-[var(--surface-0)] text-xs text-[var(--text-secondary)] space-y-1">
                    {activeCue && <p>{activeCue}</p>}
                    {!isSwapped && ex.pairHint && (
                      <p style={{ color: "var(--sys-accent)" }}>{ex.pairHint}</p>
                    )}
                  </div>
                )}

                {/* Technique Selector & Joint Flags Toggle Strip */}
                {activeTrackLoad && !activeBodyweightOnly && (
                  <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="grid grid-cols-4 gap-1">
                      {TECHNIQUE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setTechniqueByEx((prevMap) => ({ ...prevMap, [progKey]: opt.id }))
                          }
                          className={`h-11 px-1 rounded-xl border font-mono text-[10px] font-semibold transition-colors ${
                            selectedTech === opt.id
                              ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                              : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenJointEx((p) => ({ ...p, [ex.id]: !p[ex.id] }))
                        }
                        className={`h-11 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
                          jointFlags.length > 0
                            ? "bg-[#f59e0b]/15 border-[#f59e0b]/45 text-[#fbbf24]"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        <ShieldAlert size={13} />
                        <span>
                          Joint Flags{jointFlags.length > 0 ? ` (${jointFlags.length})` : ""}
                        </span>
                      </button>

                      {TECHNIQUE_FACTOR[selectedTech] > 1 && targetWeightKg > 0 && (
                        <span className="text-[11px] font-mono text-[var(--sys-accent)]">
                          Eff ~{Math.round(targetWeightKg * TECHNIQUE_FACTOR[selectedTech])}kg
                        </span>
                      )}
                    </div>

                    {jointPanelOpen && (
                      <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
                        <div className="grid grid-cols-2 gap-1.5">
                          {JOINT_FLAG_OPTIONS.map((jf) => {
                            const active = jointFlags.includes(jf.id);
                            return (
                              <button
                                key={jf.id}
                                type="button"
                                onClick={() =>
                                  setJointFlags((cur) =>
                                    cur.includes(jf.id)
                                      ? cur.filter((x) => x !== jf.id)
                                      : [...cur, jf.id]
                                  )
                                }
                                className={`h-11 px-2.5 rounded-xl border text-xs font-medium ${
                                  active
                                    ? "bg-[#f59e0b]/20 border-[#f59e0b]/55 text-[#fbbf24]"
                                    : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                                }`}
                              >
                                {jf.label}
                              </button>
                            );
                          })}
                        </div>
                        {jointFlags.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSwap(ex.id, activeName)}
                            className="w-full h-11 px-3 rounded-xl border border-[#8b5cf6]/45 bg-[#8b5cf6]/15 text-xs font-semibold text-[#c4b5fd]"
                          >
                            Safe Swap -&gt; {isSwapped ? ex.name : ex.swap.name}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* History & Progression Telemetry */}
                {activeTrackLoad && (
                  <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                      {prev
                        ? activeBodyweightOnly
                          ? `Last ${prev.lastReps} reps`
                          : `Last ${prev.lastWeightKg} kg x ${prev.lastReps}${ex.timeBased ? "s" : ""}`
                        : activeBodyweightOnly
                          ? `Target ${activeReps}`
                          : `Start ${setList[0]?.weightKg ?? 20} kg x ${setList[0]?.reps ?? 12}${ex.timeBased ? "s" : ""}`}
                    </span>
                    {ex.trackBench && !isSwapped && setList[0] && (
                      <span className="text-[11px] font-mono text-[var(--text-muted)]">
                        e1RM {epley1Rm(setList[0].weightKg, setList[0].reps)} kg
                      </span>
                    )}
                    {plateBreakdown && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-secondary)]">
                        {plateBreakdown}
                      </span>
                    )}
                    {lowManaScaled && (
                      <span className="px-2 py-0.5 rounded-full bg-[#8b5cf6]/18 border border-[#8b5cf6]/45 text-[#c4b5fd] text-[11px] font-semibold">
                        Beru -10%
                      </span>
                    )}
                    {dbCapped ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#f59e0b]/15 border border-[#f59e0b]/40 text-[#fbbf24] text-[11px] font-medium">
                        25 kg CG Cap -&gt; 3s Tempo / 1.5-Rep / Swap
                      </span>
                    ) : autoBumped ? (
                      <span
                        className="px-2 py-0.5 rounded-full border text-[11px] font-semibold"
                        style={{
                          backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                          borderColor: "rgba(var(--sys-rgb), 0.45)",
                          color: "var(--sys-accent)",
                        }}
                      >
                        AUTO +{stepKg} kg
                      </span>
                    ) : recoveryHeld ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#8b5cf6]/15 border border-[#8b5cf6]/40 text-[#c4b5fd] text-[11px] font-medium">
                        RECOVERY HOLD
                      </span>
                    ) : readyToBump ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#f59e0b]/15 text-[#fbbf24] text-[11px] font-medium">
                        Bump +{stepKg} kg
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[10px] font-mono">
                        {progression.badge}
                      </span>
                    )}
                    {exceededCapInSession && (
                      <span className="px-2 py-0.5 rounded-full bg-[#22c55e]/15 text-[#4ade80] text-[11px] font-medium">
                        Too light -&gt; +{stepKg} kg next
                      </span>
                    )}
                  </div>
                )}

                {/* Isolated 45s -> 15s -> 15s Occlusion Timer */}
                {isOcclusion && (
                  <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--sys-accent)]">
                        Occlusion Sequence Timer
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                        {occlPhaseLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (occlActive && occlElapsed < 75) {
                            setOcclusionTimer(null);
                            occlusionPingStageRef.current = 0;
                          } else {
                            occlusionPingStageRef.current = 0;
                            const now = Date.now();
                            setOcclusionNowMs(now);
                            setOcclusionTimer({ exKey: ex.id, startedAtMs: now });
                            playSystemPing();
                          }
                        }}
                        className={`h-11 min-w-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                          occlActive && occlElapsed < 75
                            ? "bg-[#f59e0b]/18 border-[#f59e0b]/50 text-[#fbbf24]"
                            : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-primary)]"
                        }`}
                      >
                        <Timer size={13} />
                        <span>{occlActive && occlElapsed < 75 ? "Stop" : "Start 45/15/15"}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Progressive Compound Warm-Up Sets */}
                {warmupSets.length > 0 && (
                  <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span>Warm-up ramp (non-fatiguing)</span>
                      <span className="font-mono truncate">
                        target {targetWeightKg} kg
                        {plateBreakdown ? ` (${plateBreakdown})` : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {warmupSets.map((ws) => {
                        const wuDone = completedWarmupSetKeys.includes(`${ex.id}:${ws.id}`);
                        return (
                          <button
                            key={ws.id}
                            type="button"
                            onClick={() => {
                              const { turnedOn } = toggleWarmupSet(ex.id, ws.id, ws.restSec);
                              if (turnedOn) {
                                scheduleRestNotificationFromStore(clampRestTarget(ws.restSec));
                                playSystemPing();
                              }
                            }}
                            className={`h-11 min-w-[44px] px-2.5 rounded-xl border font-mono text-[11px] inline-flex items-center gap-1 transition-colors ${
                              wuDone
                                ? "bg-[#22c55e]/20 border-[#22c55e]/45 text-[#4ade80]"
                                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {wuDone && <Check size={12} />}
                            <span className="font-semibold">{ws.label}</span>
                            <span>
                              {ws.weightKg}kg x {ws.reps}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Per-Set 2-Row Tactile Cards (>=15px horizontal slack, 44x44 steppers) */}
                {activeTrackLoad ? (
                  <div className="mt-3 space-y-2.5">
                    {setList.map((sItem, setIdx) => {
                      const loggedRestSec = restAfterSetSec[ex.id]?.[setIdx];
                      const isLiveCrit = setIdx === critSetIdx;
                      const isBwBest = setIdx === bwBestSetIdx;
                      const waveRow = benchWave?.setPrescriptions[setIdx];

                      return (
                        <div key={setIdx} className="space-y-1">
                          <div
                            className={`px-2 py-2 rounded-xl border space-y-2 transition-colors ${
                              sItem.done
                                ? isLiveCrit
                                  ? "bg-[#f59e0b]/12 border-[#f59e0b]/55 set-sweep"
                                  : "bg-[#22c55e]/12 border-[#22c55e]/45 set-sweep"
                                : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                            }`}
                          >
                            {/* Row 1: Set Check CTA + Badges + Wave Cue */}
                            <div className="flex items-center justify-between gap-2">
                              <motion.button
                                whileTap={{ scale: 0.96 }}
                                onClick={(e) =>
                                  handleSetTap(ex.id, setIdx, activeSets, ex.restSec, {
                                    isLiveCrit,
                                    isBwBest,
                                    x: e.clientX,
                                    y: e.clientY,
                                  })
                                }
                                className={`h-11 min-w-[44px] px-3.5 rounded-xl font-medium text-xs inline-flex items-center gap-1.5 transition-colors ${
                                  sItem.done
                                    ? isLiveCrit
                                      ? "bg-[#f59e0b]/25 text-[#fcd34d]"
                                      : "bg-[#22c55e]/25 text-[#4ade80]"
                                    : "bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {sItem.done && <Check size={14} />}
                                <span>Set {setIdx + 1}</span>
                                {sItem.done && isLiveCrit && (
                                  <span
                                    className="px-1.5 py-0.5 rounded border font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase text-[#fcd34d]"
                                    style={{
                                      backgroundColor: "rgba(245, 158, 11, 0.25)",
                                      borderColor: "var(--sys-pr-border, rgba(245, 158, 11, 0.55))",
                                    }}
                                  >
                                    CRIT
                                  </span>
                                )}
                                {sItem.done && isBwBest && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/25 border border-[#22c55e]/55 font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase text-[#4ade80]">
                                    REP BEST
                                  </span>
                                )}
                              </motion.button>

                              <div className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                                {waveRow && (
                                  <span>
                                    Target {waveRow.weightKg}x{waveRow.reps} ({waveRow.rir})
                                  </span>
                                )}
                                {sItem.repsCustomized && (
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[10px] text-[var(--text-secondary)]">
                                    edited
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Row 2: Weight & Reps Controls (44x44px steppers, w-16/w-11 tabular-nums) */}
                            <div className="flex items-center justify-between gap-1 font-mono text-xs">
                              {!activeBodyweightOnly ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCell(null);
                                      commitSetWeight(
                                        ex,
                                        progKey,
                                        isBenchHeavy,
                                        setIdx,
                                        activeSets,
                                        Math.max(0, sItem.weightKg - stepKg),
                                        sItem.reps
                                      );
                                    }}
                                    className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                                    aria-label={`Decrease weight set ${setIdx + 1}`}
                                  >
                                    -
                                  </button>
                                  {editingCell?.key === `${progKey}:${setIdx}` &&
                                  editingCell.field === "weight" ? (
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      step="0.5"
                                      autoFocus
                                      value={editingCell.value}
                                      onFocus={(e) => e.currentTarget.select()}
                                      onChange={(e) =>
                                        setEditingCell({
                                          key: `${progKey}:${setIdx}`,
                                          field: "weight",
                                          value: e.target.value,
                                        })
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.currentTarget.blur();
                                        } else if (e.key === "Escape") {
                                          setEditingCell(null);
                                        }
                                      }}
                                      onBlur={() => {
                                        const parsed = Number(editingCell.value);
                                        if (
                                          editingCell.value.trim() !== "" &&
                                          Number.isFinite(parsed) &&
                                          parsed >= 0 &&
                                          parsed <= 500
                                        ) {
                                          commitSetWeight(
                                            ex,
                                            progKey,
                                            isBenchHeavy,
                                            setIdx,
                                            activeSets,
                                            Math.round(parsed * 10) / 10,
                                            sItem.reps
                                          );
                                        }
                                        setEditingCell(null);
                                      }}
                                      aria-label={`Edit weight set ${setIdx + 1}`}
                                      className="w-16 h-11 px-1 rounded-xl bg-[var(--surface-2)] border border-[var(--sys-accent)] text-center font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none"
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingCell({
                                          key: `${progKey}:${setIdx}`,
                                          field: "weight",
                                          value: String(sItem.weightKg),
                                        })
                                      }
                                      className="w-16 h-11 px-1 rounded-xl hover:bg-[var(--surface-2)] text-center font-semibold text-[var(--text-primary)] tabular-nums transition-colors shrink-0"
                                      title="Tap to type weight"
                                    >
                                      {sItem.weightKg}kg
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCell(null);
                                      commitSetWeight(
                                        ex,
                                        progKey,
                                        isBenchHeavy,
                                        setIdx,
                                        activeSets,
                                        sItem.weightKg + stepKg,
                                        sItem.reps
                                      );
                                    }}
                                    className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                                    aria-label={`Increase weight set ${setIdx + 1}`}
                                  >
                                    +
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs font-sans text-[var(--text-muted)] px-1">
                                  BW · Reps
                                </span>
                              )}

                              <span className="text-[var(--text-muted)] font-sans text-xs px-0.5 shrink-0">
                                x
                              </span>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCell(null);
                                    commitSetReps(
                                      ex,
                                      progKey,
                                      setIdx,
                                      activeSets,
                                      sItem.weightKg,
                                      Math.max(1, sItem.reps - 1)
                                    );
                                  }}
                                  className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                                  aria-label={`Decrease reps set ${setIdx + 1}`}
                                >
                                  -
                                </button>
                                {editingCell?.key === `${progKey}:${setIdx}` &&
                                editingCell.field === "reps" ? (
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    step="1"
                                    autoFocus
                                    value={editingCell.value}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) =>
                                      setEditingCell({
                                        key: `${progKey}:${setIdx}`,
                                        field: "reps",
                                        value: e.target.value,
                                      })
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.currentTarget.blur();
                                      } else if (e.key === "Escape") {
                                        setEditingCell(null);
                                      }
                                    }}
                                    onBlur={() => {
                                      const parsed = Number(editingCell.value);
                                      if (
                                        editingCell.value.trim() !== "" &&
                                        Number.isFinite(parsed) &&
                                        parsed >= 1 &&
                                        parsed <= 200
                                      ) {
                                        commitSetReps(
                                          ex,
                                          progKey,
                                          setIdx,
                                          activeSets,
                                          sItem.weightKg,
                                          Math.round(parsed)
                                        );
                                      }
                                      setEditingCell(null);
                                    }}
                                    aria-label={`Edit reps set ${setIdx + 1}`}
                                    className="w-11 h-11 px-1 rounded-xl bg-[var(--surface-2)] border border-[var(--sys-accent)] text-center font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingCell({
                                        key: `${progKey}:${setIdx}`,
                                        field: "reps",
                                        value: String(sItem.reps),
                                      })
                                    }
                                    className="w-11 h-11 px-1 rounded-xl hover:bg-[var(--surface-2)] text-center font-semibold text-[var(--text-primary)] tabular-nums transition-colors shrink-0"
                                    title="Tap to type reps"
                                  >
                                    {sItem.reps}
                                    {ex.timeBased ? "s" : ""}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCell(null);
                                    commitSetReps(
                                      ex,
                                      progKey,
                                      setIdx,
                                      activeSets,
                                      sItem.weightKg,
                                      sItem.reps + 1
                                    );
                                  }}
                                  className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                                  aria-label={`Increase reps set ${setIdx + 1}`}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </div>

                          {loggedRestSec !== undefined && (
                            <p
                              className="px-2 text-[11px] font-mono tabular-nums"
                              style={{ color: "var(--sys-accent)" }}
                            >
                              Rested {formatRestDuration(loggedRestSec)} (target{" "}
                              {formatRestDuration(ex.restSec)})
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className={`mt-3 grid gap-2 ${
                      activeSets === 1
                        ? "grid-cols-1"
                        : activeSets === 2
                          ? "grid-cols-2"
                          : activeSets === 3 || activeSets > 4
                            ? "grid-cols-3"
                            : "grid-cols-4"
                    }`}
                  >
                    {setList.map((sItem, setIdx) => (
                      <motion.button
                        key={setIdx}
                        whileTap={{ scale: 0.94 }}
                        onClick={(e) =>
                          handleSetTap(ex.id, setIdx, activeSets, ex.restSec, {
                            x: e.clientX,
                            y: e.clientY,
                          })
                        }
                        className={`h-11 rounded-xl font-medium text-sm flex items-center justify-center gap-1.5 border transition-colors ${
                          sItem.done
                            ? "bg-[#22c55e]/20 border-[#22c55e] text-[#4ade80] set-sweep"
                            : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {sItem.done && <Check size={14} />}
                        <span>Set {setIdx + 1}</span>
                      </motion.button>
                    ))}
                  </div>
                )}

                {/* +/- Set Controls (44px) */}
                <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-[var(--text-muted)]">
                    {activeSets} set{activeSets === 1 ? "" : "s"} active
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={activeSets <= 1}
                      onClick={() =>
                        adjustActiveExerciseSets(
                          ex.id,
                          progKey,
                          baseSets,
                          -1,
                          setList[setList.length - 1]?.weightKg ?? 20,
                          setList[setList.length - 1]?.reps ?? 12
                        )
                      }
                      className="h-11 min-w-[44px] px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-mono font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
                    >
                      - Set
                    </button>
                    <button
                      type="button"
                      disabled={activeSets >= 6}
                      onClick={() =>
                        adjustActiveExerciseSets(
                          ex.id,
                          progKey,
                          baseSets,
                          1,
                          setList[setList.length - 1]?.weightKg ?? 20,
                          setList[setList.length - 1]?.reps ?? 12
                        )
                      }
                      className="h-11 min-w-[44px] px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-mono font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
                    >
                      + Set
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })}

        {/* Bonus Exercise Cards */}
        {bonusExercises.map((bonus) => {
          const allBonusDone = bonus.sets.length > 0 && bonus.sets.every((s) => s.done);
          const isBwBonus = bonus.sets.every((s) => s.weightKg === 0);
          return (
            <div
              key={bonus.id}
              className={`rounded-2xl px-2.5 py-3 border transition-colors ${
                allBonusDone
                  ? "bg-[#0f1a15] border-[#22c55e]/35"
                  : "bg-[var(--surface-1)] border-[var(--border-accent)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                      {bonus.name}
                    </h3>
                    <span
                      className="px-1.5 py-0.5 rounded border font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider"
                      style={{
                        backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                        borderColor: "rgba(var(--sys-rgb), 0.35)",
                        color: "var(--sys-accent)",
                      }}
                    >
                      BONUS
                    </span>
                    {allBonusDone && (
                      <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/40 font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[#4ade80]">
                        CLEARED
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {bonus.muscleGroup} · {bonus.sets.length} sets
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDeleteBonusId !== bonus.id) {
                      setConfirmDeleteBonusId(bonus.id);
                      playSystemPing();
                      return;
                    }
                    setConfirmDeleteBonusId(null);
                    removeBonusExercise(bonus.id);
                  }}
                  className={`h-11 min-w-[44px] px-2.5 rounded-xl flex items-center justify-center gap-1 shrink-0 transition-colors ${
                    confirmDeleteBonusId === bonus.id
                      ? "bg-[#ef4444]/20 border border-[#ef4444]/50 text-[#fca5a5] text-xs font-semibold"
                      : "bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[#ef4444]"
                  }`}
                  aria-label={`Remove ${bonus.name}`}
                >
                  <Trash2 size={14} />
                  {confirmDeleteBonusId === bonus.id && <span>Del?</span>}
                </button>
              </div>

              <div className="mt-3 space-y-2.5">
                {bonus.sets.map((sItem, setIdx) => {
                  const cellKey = `bonus:${bonus.id}:${setIdx}`;
                  const loggedRestSec = restAfterSetSec[bonus.id]?.[setIdx];
                  return (
                    <div key={setIdx} className="space-y-1">
                      <div
                        className={`px-2 py-2 rounded-xl border space-y-2 transition-colors ${
                          sItem.done
                            ? "bg-[#22c55e]/12 border-[#22c55e]/45 set-sweep"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            onClick={(e) => {
                              setZeroFinishPrompt(false);
                              const { turnedOn } = updateBonusExerciseSet(bonus.id, setIdx, {
                                done: !sItem.done,
                              });
                              if (turnedOn) {
                                scheduleRestNotificationFromStore(clampRestTarget(90));
                                playSetLock();
                                dispatchCue("set_lock");
                                spawnFloat({
                                  text: `SET ${setIdx + 1} ✓`,
                                  tone: "green",
                                  x: e.clientX,
                                  y: e.clientY,
                                });
                              }
                            }}
                            className={`h-11 min-w-[44px] px-3.5 rounded-xl font-medium text-xs inline-flex items-center gap-1.5 transition-colors ${
                              sItem.done
                                ? "bg-[#22c55e]/25 text-[#4ade80]"
                                : "bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {sItem.done && <Check size={14} />}
                            <span>Set {setIdx + 1}</span>
                          </motion.button>
                          {isBwBonus && (
                            <span className="text-[11px] font-mono text-[var(--text-muted)]">
                              BW Only
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-1 font-mono text-xs">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCell(null);
                                updateBonusExerciseSet(bonus.id, setIdx, {
                                  weightKg: Math.max(0, sItem.weightKg - 2.5),
                                });
                              }}
                              className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                              aria-label={`Decrease bonus weight set ${setIdx + 1}`}
                            >
                              -
                            </button>
                            {editingCell?.key === cellKey && editingCell.field === "weight" ? (
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.5"
                                autoFocus
                                value={editingCell.value}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  setEditingCell({
                                    key: cellKey,
                                    field: "weight",
                                    value: e.target.value,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") e.currentTarget.blur();
                                  else if (e.key === "Escape") setEditingCell(null);
                                }}
                                onBlur={() => {
                                  const parsed = Number(editingCell.value);
                                  if (
                                    editingCell.value.trim() !== "" &&
                                    Number.isFinite(parsed) &&
                                    parsed >= 0 &&
                                    parsed <= 500
                                  ) {
                                    updateBonusExerciseSet(bonus.id, setIdx, {
                                      weightKg: Math.round(parsed * 10) / 10,
                                    });
                                  }
                                  setEditingCell(null);
                                }}
                                className="w-16 h-11 px-1 rounded-xl bg-[var(--surface-2)] border border-[var(--sys-accent)] text-center font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingCell({
                                    key: cellKey,
                                    field: "weight",
                                    value: String(sItem.weightKg),
                                  })
                                }
                                className="w-16 h-11 px-1 rounded-xl hover:bg-[var(--surface-2)] text-center font-semibold text-[var(--text-primary)] tabular-nums transition-colors shrink-0"
                              >
                                {sItem.weightKg}kg
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCell(null);
                                updateBonusExerciseSet(bonus.id, setIdx, {
                                  weightKg: sItem.weightKg + 2.5,
                                });
                              }}
                              className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                              aria-label={`Increase bonus weight set ${setIdx + 1}`}
                            >
                              +
                            </button>
                          </div>

                          <span className="text-[var(--text-muted)] font-sans text-xs px-0.5 shrink-0">
                            x
                          </span>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCell(null);
                                updateBonusExerciseSet(bonus.id, setIdx, {
                                  reps: Math.max(1, sItem.reps - 1),
                                });
                              }}
                              className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                              aria-label={`Decrease bonus reps set ${setIdx + 1}`}
                            >
                              -
                            </button>
                            {editingCell?.key === cellKey && editingCell.field === "reps" ? (
                              <input
                                type="number"
                                inputMode="numeric"
                                step="1"
                                autoFocus
                                value={editingCell.value}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  setEditingCell({
                                    key: cellKey,
                                    field: "reps",
                                    value: e.target.value,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") e.currentTarget.blur();
                                  else if (e.key === "Escape") setEditingCell(null);
                                }}
                                onBlur={() => {
                                  const parsed = Number(editingCell.value);
                                  if (
                                    editingCell.value.trim() !== "" &&
                                    Number.isFinite(parsed) &&
                                    parsed >= 1 &&
                                    parsed <= 200
                                  ) {
                                    updateBonusExerciseSet(bonus.id, setIdx, {
                                      reps: Math.round(parsed),
                                    });
                                  }
                                  setEditingCell(null);
                                }}
                                className="w-11 h-11 px-1 rounded-xl bg-[var(--surface-2)] border border-[var(--sys-accent)] text-center font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingCell({
                                    key: cellKey,
                                    field: "reps",
                                    value: String(sItem.reps),
                                  })
                                }
                                className="w-11 h-11 px-1 rounded-xl hover:bg-[var(--surface-2)] text-center font-semibold text-[var(--text-primary)] tabular-nums transition-colors shrink-0"
                              >
                                {sItem.reps}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCell(null);
                                updateBonusExerciseSet(bonus.id, setIdx, {
                                  reps: sItem.reps + 1,
                                });
                              }}
                              className="h-11 w-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-base shrink-0"
                              aria-label={`Increase bonus reps set ${setIdx + 1}`}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                      {loggedRestSec !== undefined && (
                        <p
                          className="px-2 text-[11px] font-mono tabular-nums"
                          style={{ color: "var(--sys-accent)" }}
                        >
                          Rested {formatRestDuration(loggedRestSec)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Expandable + Add Bonus Lift Panel */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] overflow-hidden">
          <button
            type="button"
            onClick={() => setBonusPanelOpen((v) => !v)}
            className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2">
              <Plus size={14} style={{ color: "var(--sys-accent)" }} />
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Add Bonus Lift
              </span>
            </div>
            {bonusPanelOpen ? (
              <ChevronUp size={15} className="text-[var(--text-muted)]" />
            ) : (
              <ChevronDown size={15} className="text-[var(--text-muted)]" />
            )}
          </button>

          {bonusPanelOpen && (
            <div className="px-3.5 pb-4 pt-2 border-t border-[var(--border-subtle)] space-y-3">
              <input
                type="text"
                placeholder="Exercise name (e.g. Cable Lateral Raise)"
                value={bonusName}
                onChange={(e) => setBonusName(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--sys-accent)]"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBonusEquipment("load");
                    if (bonusWeight === "0") setBonusWeight("20");
                  }}
                  className={`h-11 rounded-xl border text-xs font-semibold ${
                    bonusEquipment === "load"
                      ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                      : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  Weights / Cable
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBonusEquipment("bw");
                    setBonusWeight("0");
                  }}
                  className={`h-11 rounded-xl border text-xs font-semibold ${
                    bonusEquipment === "bw"
                      ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                      : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  Bodyweight (0 kg)
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {["Chest", "Back", "Arms", "Shoulders", "Legs", "Core"].map((mg) => (
                  <button
                    key={mg}
                    type="button"
                    onClick={() => setBonusMuscle(mg)}
                    className={`h-11 px-3 rounded-xl text-xs font-medium border transition-colors ${
                      bonusMuscle === mg
                        ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {mg}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-muted)] block">Sets (1-6)</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={bonusSets}
                    onChange={(e) => setBonusSets(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-muted)] block">Weight (kg)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    disabled={bonusEquipment === "bw"}
                    value={bonusEquipment === "bw" ? "0" : bonusWeight}
                    onChange={(e) => setBonusWeight(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] disabled:opacity-50"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--text-muted)] block">Reps</span>
                  <input
                    type="number"
                    min={1}
                    value={bonusReps}
                    onChange={(e) => setBonusReps(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)]"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => {
                  const cleanName = bonusName.trim();
                  if (!cleanName) {
                    addToast({
                      title: "ENTER LIFT NAME",
                      message: "Add an exercise name for the bonus lift.",
                      variant: "warning",
                    });
                    return;
                  }
                  const effectiveW =
                    bonusEquipment === "bw" ? 0 : Math.max(0, Number(bonusWeight) || 0);
                  addBonusExercise({
                    name: cleanName,
                    muscleGroup: bonusMuscle,
                    sets: Math.max(1, Math.min(6, Number(bonusSets) || 3)),
                    weightKg: effectiveW,
                    reps: Math.max(1, Number(bonusReps) || 12),
                  });
                  playSystemPing();
                  setBonusName("");
                  if (bonusEquipment === "bw") setBonusWeight("0");
                  setBonusPanelOpen(false);
                }}
                className="w-full h-11 rounded-xl border text-xs font-semibold transition-opacity hover:opacity-90"
                style={{
                  background: "var(--sys-cta-bg, var(--sys-accent-2))",
                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                Add to Gate
              </button>
            </div>
          )}
        </div>

        {/* Moved 2-Tap Footer Reset Session */}
        {activeSessionHasProgress && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                if (!confirmResetFooter) {
                  setConfirmResetFooter(true);
                  playSystemPing();
                  return;
                }
                handleResetSession();
              }}
              className={`w-full h-11 px-4 rounded-xl border text-xs font-semibold transition-colors ${
                confirmResetFooter
                  ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[#fca5a5]"
                  : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {confirmResetFooter
                ? "Tap again to confirm Reset Session (clears checked sets)"
                : "Reset Active Session"}
            </button>
          </div>
        )}
      </div>

      {/* Unified Docked Footer: Thumb-Arc Rest Pill + Finish CTA (no seam gap or floating overlap) */}
      <div
        className="fixed bottom-0 inset-x-0 z-20 px-3 pt-2 bg-[var(--surface-0)] border-t border-[var(--border-subtle)]"
        style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
      >
        <div className="max-w-lg mx-auto space-y-2">
          <div className="rounded-xl p-1 bg-[var(--surface-1)] border border-[var(--border-accent)] grid grid-cols-5 gap-1">
            <button
              type="button"
              onClick={() => handleSelectRestTarget(nextRestCycleTarget)}
              className="h-11 rounded-lg border font-mono text-xs font-bold transition-colors"
              style={{
                backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                borderColor: "rgba(var(--sys-rgb), 0.4)",
                color: "var(--sys-accent-text, var(--sys-accent))",
              }}
              aria-label="Cycle rest target duration"
              title="Switch rest target without resetting elapsed clock"
            >
              {formatCompactRestBtn(targetSec)}
            </button>

            <button
              type="button"
              onClick={() => handleRestartRest(targetSec)}
              className="h-11 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)]"
            >
              {activeSession?.lastSetAtMs ? "Restart" : "Start"}
            </button>

            <button
              type="button"
              onClick={() => handleAdjustRest(-15)}
              className="h-11 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] font-mono text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Subtract 15 seconds rest"
            >
              -15s
            </button>

            <button
              type="button"
              onClick={() => handleAdjustRest(30)}
              className="h-11 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] font-mono text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Add 30 seconds rest"
            >
              +30s
            </button>

            <button
              type="button"
              disabled={!activeSession?.lastSetAtMs}
              onClick={handleResetRest}
              className={`h-11 rounded-lg border text-xs font-semibold transition-colors ${
                activeSession?.lastSetAtMs
                  ? "bg-[#22c55e]/16 border-[#22c55e]/45 text-[#4ade80]"
                  : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-55"
              }`}
            >
              End
            </button>
          </div>
          {zeroFinishPrompt && (
            <div className="p-3 rounded-xl bg-[var(--surface-1)] border border-[#f59e0b]/45 space-y-2">
              <p className="text-xs text-[var(--text-primary)] font-medium">
                0 sets checked yet. Close the gate, switch to Rest Day, or keep lifting.
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={handleCloseEmptyGate}
                  className="h-11 px-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] font-semibold"
                >
                  Close Gate
                </button>
                <button
                  type="button"
                  onClick={handleSwitchToRestFromSheet}
                  className="h-11 px-2 rounded-xl bg-violet-500/20 border border-violet-400/45 text-violet-200 text-[11px] font-semibold"
                >
                  Rest Day
                </button>
                <button
                  type="button"
                  onClick={() => setZeroFinishPrompt(false)}
                  className="h-11 px-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-secondary)] text-[11px] font-medium"
                >
                  Keep Lifting
                </button>
              </div>
            </div>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            onClick={handleFinishClick}
            className={`w-full h-12 rounded-xl border font-[family-name:var(--font-rajdhani)] uppercase tracking-wider font-bold text-sm transition-colors ${
              confirmPartialFinish
                ? "bg-[#f59e0b] hover:bg-[#d97706] border-[#f59e0b] text-[#0b0c10] shadow-[0_0_20px_rgba(245,158,11,0.35)]"
                : "hover:opacity-90"
            }`}
            style={
              confirmPartialFinish
                ? undefined
                : {
                    background: "var(--sys-cta-bg, var(--sys-accent-2))",
                    borderColor: "rgba(var(--sys-rgb), 0.55)",
                    color: "var(--sys-cta-fg, #ffffff)",
                    boxShadow: "0 0 20px rgba(var(--sys-rgb), 0.3)",
                  }
            }
          >
            {confirmPartialFinish
              ? `Finish early (${doneSets}/${totalSets})? Tap again`
              : doneSets > 0
                ? `Finish Gate (${doneSets}/${totalSets} sets)`
                : "Finish Workout"}
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}
