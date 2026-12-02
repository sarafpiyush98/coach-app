"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  Info,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import {
  computeWarmupSets,
  formatBarbellPlateBreakdown,
  GATE_RANKS,
  getPrescribedWorkout,
  getSplitWarmupRoutine,
  normalizeGateRankInput,
  parseMinRepTarget,
  SPLITS,
  type ArenaId,
  type GateRankId,
  type SplitId,
} from "@/lib/monarch-catalog";
import {
  computeDungeonRaidState,
  computeStreakAndCombo,
  computeWorkoutBossDamage,
  computeWorkoutClock,
  epley1Rm,
  getLastWorkoutEffort,
  getTodayKey,
  useMonarchStore,
  type ActiveSetDraft,
  type LoggedExerciseDetail,
  type LoggedSetDetail,
} from "@/lib/monarch-store";
import { useTodayKey } from "@/lib/use-today-key";
import {
  playPrCrit,
  playQuestComplete,
  playSetLock,
  playShadowArise,
  playSystemPing,
} from "@/lib/sounds";
import {
  cancelNativeRestNotification,
  isNativeApk,
  nativeHaptic,
  scheduleNativeRestNotification,
  setNativeKeepScreenOn,
} from "@/lib/native-bridge";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";

interface CombatSheetProps {
  open: boolean;
  onClose: () => void;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

function nowEpochMs(): number {
  return Date.now();
}

export function formatRestDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function formatSplitHeading(id: SplitId): string {
  if (id === "upper_a") return "Upper A";
  if (id === "lower_a") return "Lower A";
  if (id === "upper_b") return "Upper B";
  if (id === "lower_b") return "Lower B";
  if (id === "ul_combo_a") return "U+L A (7-Lift Heavy)";
  if (id === "ul_combo_b") return "U+L B (7-Lift Heavy)";
  if (id === "full_body_plus") return "Full Body +";
  return "Jog & Pool";
}

export function CombatSheet({ open, onClose }: CombatSheetProps) {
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
  const clearSurvivalFloor = useMonarchStore((s) => s.clearSurvivalFloor);
  const completeGateWorkout = useMonarchStore((s) => s.completeGateWorkout);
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

  const [nowMs, setNowMs] = useState<number>(() => nowEpochMs());
  const [wakeActive, setWakeActive] = useState<boolean>(false);
  const [openTips, setOpenTips] = useState<Record<string, boolean>>({});
  const [warmupOpen, setWarmupOpen] = useState<boolean>(true);
  const [zeroFinishPrompt, setZeroFinishPrompt] = useState(false);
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
  const [bonusSets, setBonusSets] = useState("3");
  const [bonusWeight, setBonusWeight] = useState("20");
  const [bonusReps, setBonusReps] = useState("12");
  const wakeRef = useRef<WakeLockSentinelLike | null>(null);
  const pingedRestAtRef = useRef<number | null>(null);

  const activeSessionHasProgress = Boolean(
    activeSession &&
      activeSession.date === todayKey &&
      (Object.values(activeSession.completedSets).some((arr) => arr.some(Boolean)) ||
        (activeSession.bonusExercises ?? []).some((b) => b.sets.some((s) => s.done)))
  );

  const sessionMismatch = Boolean(
    activeSessionHasProgress &&
      activeSession &&
      (activeSession.split !== split ||
        activeSession.arena !== arena ||
        normalizeGateRankInput(activeSession.gateRank as string) !== normRank)
  );

  // Initialize IndexedDB activeSession cleanly (never silently wipe partial another-split progress)
  useEffect(() => {
    if (!open) return;
    if (!activeSession || activeSession.date !== todayKey) {
      syncActiveSession({ reset: true, split, arena, gateRank: normRank });
    } else if (
      !activeSessionHasProgress &&
      (activeSession.split !== split ||
        activeSession.arena !== arena ||
        normalizeGateRankInput(activeSession.gateRank as string) !== normRank)
    ) {
      syncActiveSession({ reset: true, split, arena, gateRank: normRank });
    }
  }, [open, arena, split, normRank, todayKey, activeSession, activeSessionHasProgress, syncActiveSession]);

  // Keep native APK screen awake while Combat HUD is open
  useEffect(() => {
    setNativeKeepScreenOn(open);
    return () => {
      setNativeKeepScreenOn(false);
    };
  }, [open]);

  // Keep S25 Ultra awake & auto-reacquire when returning from WhatsApp/Spotify
  useEffect(() => {
    if (!open) {
      wakeRef.current?.release().catch(() => {});
      wakeRef.current = null;
      return;
    }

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
  }, [open]);

  // Wall-clock workout + rest countdown tick
  const lastSetAtMs = activeSession?.lastSetAtMs ?? null;
  const restTargetSec = activeSession?.activeRestTargetSec ?? 90;
  const sessionPaused = Boolean(activeSession?.pausedAtMs);
  useEffect(() => {
    if (!open || sessionPaused) return;
    const id = setInterval(() => {
      const now = nowEpochMs();
      setNowMs(now);
      if (lastSetAtMs) {
        const sec = Math.floor((now - lastSetAtMs) / 1000);
        if (restTargetSec > 0 && sec >= restTargetSec && pingedRestAtRef.current !== lastSetAtMs) {
          pingedRestAtRef.current = lastSetAtMs;
          try {
            if (isNativeApk()) {
              nativeHaptic("quest");
            } else {
              navigator.vibrate?.([120, 60, 120]);
            }
          } catch {
            // ignore
          }
          playSystemPing();
        }
      }
    }, 1000);
    return () => clearInterval(id);
  }, [open, sessionPaused, lastSetAtMs, restTargetSec]);

  // Dismiss modal cleanly with Escape key (ignore when editing inline input)
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const completedSets = activeSession?.completedSets ?? {};
  const extraSetsByEx = activeSession?.extraSetsByEx ?? {};
  const bonusExercises = activeSession?.bonusExercises ?? [];
  const setLogsMap = activeSession?.setLogs ?? {};
  const draftLoads = activeSession?.draftLoads ?? {};

  function resolveSetList(
    ex: (typeof exercises)[number],
    completedMap: Record<string, boolean[]> = completedSets
  ): {
    progKey: string;
    isSwapped: boolean;
    activeTrackLoad: boolean;
    activeBodyweightOnly: boolean;
    baseSets: number;
    activeSets: number;
    isBarbellLift: boolean;
    isDumbbellLift: boolean;
    stepKg: number;
    setList: ActiveSetDraft[];
    prev: (typeof exerciseLogs)[string] | undefined;
    autoBumped: boolean;
    recoveryHeld: boolean;
    dbCapped: boolean;
    lowManaScaled: boolean;
  } {
    const isSwapped = Boolean(swappedExercises[ex.id]);
    const activeTrackLoad = isSwapped
      ? Boolean(ex.swap.trackLoad)
      : Boolean(ex.trackLoad);
    const activeBodyweightOnly = isSwapped
      ? Boolean(ex.swap.bodyweightOnly)
      : Boolean(ex.bodyweightOnly);
    const baseSets = isSwapped ? ex.swap.sets : ex.sets;
    const activeSets = Math.max(1, Math.min(6, baseSets + (extraSetsByEx[ex.id] ?? 0)));
    const progKey = isSwapped ? `swap_${ex.id}` : (ex.progressKey ?? ex.id);
    const prev = exerciseLogs?.[progKey];
    const draft = draftLoads[progKey];
    const stepKg = isSwapped ? (ex.swap.stepKg ?? 2.5) : (ex.stepKg ?? 2.5);
    const isBarbellLift = Boolean(
      isSwapped ? ex.swap.isBarbellCompound : ex.isBarbellCompound
    );
    const isDumbbellLift = Boolean(
      stepKg === 2.5 && !isBarbellLift && !activeBodyweightOnly
    );

    const maxCap =
      normRank === "express_2x"
        ? (ex.maxRepsLowTime ?? ((ex.maxRepsRegular ?? 15) <= 12 ? (ex.maxRepsRegular ?? 12) + 2 : 17))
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
          : ex.trackBench && !isSwapped
            ? (progKey === "cg_bench_heavy"
                ? (prev?.lastWeightKg ?? activeSession?.benchWeight ?? benchBest.weightKg ?? 55)
                : (prev?.lastWeightKg ?? ex.defaultWeightKg ?? 50))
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

    const fallbackReps = canAutoBump
      ? parseMinRepTarget(isSwapped ? ex.swap.reps : ex.reps)
      : (prev?.lastReps ?? (ex.maxRepsRegular === 8 ? 8 : 12));
    const baseWeight = draft?.weightKg ?? fallbackWeight;
    const baseReps = draft?.reps ?? fallbackReps;
    const savedSetArr = setLogsMap[progKey] ?? [];
    const savedDoneArr = completedMap[ex.id] ?? [];

    const setList: ActiveSetDraft[] = Array.from({ length: activeSets }, (_, i) => ({
      weightKg: savedSetArr[i]?.weightKg ?? baseWeight,
      reps: savedSetArr[i]?.reps ?? baseReps,
      done: Boolean(savedDoneArr[i]),
    }));

    return {
      progKey,
      isSwapped,
      activeTrackLoad,
      activeBodyweightOnly,
      baseSets,
      activeSets,
      isBarbellLift,
      isDumbbellLift,
      stepKg,
      setList,
      prev,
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

  const clock = activeSession
    ? computeWorkoutClock(activeSession, nowMs)
    : {
        elapsedWorkoutSec: 0,
        elapsedRestSec: null,
        totalRestSec: 0,
        avgRestSec: null,
        isPaused: false,
      };
  const elapsedRestSec = clock.elapsedRestSec;
  const targetSec = Math.max(15, restTargetSec || 90);
  const restRemainingSec =
    elapsedRestSec !== null ? targetSec - elapsedRestSec : null;
  const restProgressPct =
    elapsedRestSec !== null ? Math.min(100, Math.round((elapsedRestSec / targetSec) * 100)) : 0;

  const workoutElapsedSec = clock.elapsedWorkoutSec;
  const totalRestSec = clock.totalRestSec;
  const avgRestSec = clock.avgRestSec;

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
    const target = Math.max(15, session.activeRestTargetSec ?? fallbackSec);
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

  function handleClearRestTimer() {
    clearActiveRestTimer();
    cancelNativeRestNotification();
  }

  const upNextLabel = computeUpNextLabel(completedSets, bonusExercises);

  const completedWarmupDrills = activeSession?.completedWarmupDrillIds ?? [];
  const completedWarmupSetKeys = activeSession?.completedWarmupSetKeys ?? [];
  const restAfterSetSec = activeSession?.restAfterSetSec ?? {};

  const restPhase =
    elapsedRestSec === null
      ? null
      : elapsedRestSec < targetSec
        ? {
            label: `Rest (${formatRestDuration(targetSec)})`,
            color: "text-[var(--text-secondary)]",
            border: "border-[var(--border-subtle)] bg-[var(--surface-2)]",
          }
        : elapsedRestSec < targetSec + 90
          ? {
              label: "Ready",
              color: "text-[#60a5fa]",
              border: "border-[#3b6cf6]/45 bg-[#3b6cf6]/10",
            }
          : {
              label: "Long rest",
              color: "text-[#fbbf24]",
              border: "border-[#f59e0b]/45 bg-[#f59e0b]/10",
            };

  const rankSpec = GATE_RANKS.find((g) => g.id === normRank) ?? GATE_RANKS[0];

  function handleSetTap(
    exId: string,
    setIdx: number,
    totalSetsForEx: number,
    restSec: number,
    opts?: { isLivePr?: boolean; x?: number; y?: number }
  ) {
    setZeroFinishPrompt(false);
    const { turnedOn } = toggleActiveSet({
      split,
      arena,
      gateRank: normRank,
      exId,
      setIdx,
      totalSetsForEx,
      restSec,
    });
    if (turnedOn) {
      setNowMs(nowEpochMs());
      scheduleRestNotificationFromStore(restSec);
      if (opts?.isLivePr) {
        playPrCrit();
        spawnFloat({ text: "CRIT · PR!", tone: "gold", x: opts.x, y: opts.y });
      } else {
        playSetLock();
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
    toggleExerciseSwap(exId);
    playShadowArise();
    addToast({
      title: "IRON SWAP INVOKED",
      message: `Swapped station: ${name}`,
      variant: "quest",
      duration: 2400,
    });
  }

  function submitWorkout(forceAllComplete = false) {
    const loggedExercises: Array<{
      key: string;
      weightKg: number;
      reps: number;
      isBench?: boolean;
      allSetsAtCap?: boolean;
    }> = [];
    const exerciseDetails: LoggedExerciseDetail[] = [];

    for (const ex of exercises) {
      const { progKey, isSwapped, activeTrackLoad, activeBodyweightOnly, setList } =
        resolveSetList(ex);
      if (!activeTrackLoad) continue;

      const completedPairs = setList
        .map((s, origIdx) => ({ s, origIdx }))
        .filter(({ s }) => forceAllComplete || s.done);
      if (completedPairs.length === 0) continue;

      const completedSetItems = completedPairs.map((p) => p.s);

      const maxCap =
        normRank === "express_2x"
          ? (ex.maxRepsLowTime ?? ((ex.maxRepsRegular ?? 15) <= 12 ? (ex.maxRepsRegular ?? 12) + 2 : 17))
          : (ex.maxRepsRegular ?? 15);

      const allSetsAtCap = completedSetItems.every((s) => s.reps >= maxCap);
      // Best performance set for e1RM tracking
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
        .filter(({ s }) => forceAllComplete || s.done);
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
    const setsCount = forceAllComplete ? totalSets : doneSets;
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
      setsCompleted: setsCount,
      benchWeightKg: heavyBenchEntry?.weightKg,
      benchReps: heavyBenchEntry?.reps,
      loggedExercises,
      tonnageKg,
      exerciseDetails,
    });

    const afterState = useMonarchStore.getState();
    const afterXp = afterState.legacyXp + afterState.earnedXp;
    const raidAfter = computeDungeonRaidState(afterState.days, res.dateKey);
    const todayAfter = afterState.days[res.dateKey];
    const latestWo = todayAfter?.workouts?.[todayAfter.workouts.length - 1];
    const dayProtein = (todayAfter?.foods ?? []).reduce(
      (sum, f) => sum + (f.proteinG || 0),
      0
    );
    const armorBroken = Boolean(todayAfter?.dinnerSkipped || dayProtein >= 140);
    const dmgInfo = latestWo
      ? computeWorkoutBossDamage(latestWo, armorBroken)
      : { damage: res.bossDamageDealt, isCrit: res.prsHit > 0, armorBroken };
    const bossSlain = raidAfter.slainBosses.length > raidBefore.slainBosses.length;
    const bossSlayGoldGain = Math.max(
      0,
      raidAfter.bossSlayGoldTotal - raidBefore.bossSlayGoldTotal
    );
    const goldEarned = bossSlayGoldGain + 50 + (res.prsHit ?? 0) * 60;
    const nextSpec = SPLITS.find((s) => s.id === res.nextSplit);
    const nextHint = nextSpec ? nextSpec.label : "";

    if (res.isPr || res.prsHit > 0) {
      playPrCrit();
    } else {
      playQuestComplete();
    }

    setZeroFinishPrompt(false);
    cancelNativeRestNotification();
    onClose();
    showGateCleared({
      workoutId: res.workoutId,
      dateKey: res.dateKey,
      splitTitle: formatSplitHeading(split),
      rankTag: rankSpec.tag,
      setsCompleted: setsCount,
      totalSets,
      tonnageKg,
      durationMin: res.durationMin,
      avgRestSec: res.avgRestSec,
      bossDamageDealt: dmgInfo.damage,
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
      playSystemPing();
      return;
    }
    submitWorkout(false);
  }

  function handleLog5mFloorFromSheet() {
    const res = clearSurvivalFloor();
    playQuestComplete();
    addToast({
      title: res.alreadyCleared ? "GATE ALREADY GREEN" : "5M SURVIVAL FLOOR CLEARED",
      message: res.alreadyCleared
        ? "No-Skip streak already locked today."
        : `No-Skip chain protected · +${res.xpAwarded} XP`,
      variant: "success",
    });
    setZeroFinishPrompt(false);
    cancelNativeRestNotification();
    onClose();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Combat HUD"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 28 }}
          transition={{ type: "spring", stiffness: 360, damping: 32 }}
          className="fixed inset-0 z-[60] flex flex-col bg-[var(--surface-0)] text-[var(--text-primary)]"
        >
      {/* Clean Top Bar */}
      <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)] truncate">
              {formatSplitHeading(split)}
            </h2>
            {arena === "cg_gym" && (
              <span className="px-1.5 py-0.5 rounded bg-[#3b6cf6]/15 border border-[#3b6cf6]/35 font-mono text-[10px] font-semibold text-[#93c5fd] shrink-0">
                {mesocycleBlock === "block_2" ? "B2" : "B1"}
              </span>
            )}
            {wakeActive && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#22c55e] shrink-0"
                title="Screen wake lock active"
              />
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
            {doneSets} of {totalSets} sets · {arena === "cg_gym" ? "CG Gym" : arena === "home_zero" ? "Home" : "Hotel"} · {rankSpec.tag}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {elapsedRestSec !== null && restPhase && (
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border font-mono text-xs font-medium ${restPhase.border} ${restPhase.color}`}
            >
              <Timer size={12} />
              <span>{formatRestDuration(elapsedRestSec)}</span>
              <span className="text-[11px] font-sans hidden sm:inline">{restPhase.label}</span>
              <button
                onClick={handleClearRestTimer}
                className="ml-0.5 opacity-70 hover:opacity-100"
                aria-label="Clear rest timer"
              >
                <X size={11} />
              </button>
            </div>
          )}
          {activeSessionHasProgress && (
            <button
              onClick={() => {
                discardActiveSession();
                syncActiveSession({ reset: true, split, arena, gateRank: normRank });
                cancelNativeRestNotification();
                setZeroFinishPrompt(false);
              }}
              className="h-9 px-2.5 rounded-full bg-[var(--surface-2)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1"
              title="Reset checked sets"
            >
              <RotateCcw size={12} /> Reset
            </button>
          )}
          <button
            onClick={onClose}
            className="h-9 w-9 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-white"
            aria-label="Close workout"
          >
            <X size={17} />
          </button>
        </div>
      </div>

      {/* Sticky Live Workout & Inter-Set Rest Tracker Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-0)]/95 backdrop-blur-sm">
        <div className="max-w-lg mx-auto space-y-2">
          {/* Row 1: Session Clock + Pause/Resume + Avg Rest */}
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <button
                type="button"
                onClick={() => {
                  setNowMs(nowEpochMs());
                  toggleActiveSessionPause();
                  scheduleRestNotificationFromStore();
                }}
                className="h-6 px-2 rounded-md bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] font-semibold inline-flex items-center gap-1"
                aria-label={clock.isPaused ? "Resume workout clock" : "Pause workout clock"}
              >
                {clock.isPaused ? <Play size={10} className="text-[#4ade80]" /> : <Pause size={10} className="text-[#60a5fa]" />}
                <span>{formatRestDuration(workoutElapsedSec)}</span>
              </button>
              <span>
                {doneSets}/{totalSets} sets
              </span>
              <span className="hidden sm:inline">
                Rest {formatRestDuration(totalRestSec)}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-[var(--text-muted)]">
                Avg rest: {avgRestSec !== null ? formatRestDuration(avgRestSec) : "--"}
              </span>
              {restRemainingSec !== null ? (
                <span
                  className={`font-semibold ${
                    clock.isPaused
                      ? "text-[#fbbf24]"
                      : restRemainingSec <= 0
                        ? "text-[#4ade80]"
                        : "text-[#93c5fd]"
                  }`}
                >
                  {clock.isPaused
                    ? "PAUSED"
                    : restRemainingSec > 0
                      ? `${formatRestDuration(restRemainingSec)} left`
                      : `READY +${formatRestDuration(Math.abs(restRemainingSec))}`}
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">
                  {clock.isPaused ? "PAUSED" : "Rest idle"}
                </span>
              )}
            </div>
          </div>

          {/* Row 2: Elevated Mana Recovery Rest HUD + Up Next Cue */}
          {(elapsedRestSec !== null || upNextLabel) && (
            <div className="space-y-1.5">
              {elapsedRestSec !== null && (
                <div
                  className={`p-2.5 rounded-xl border transition-colors ${
                    (restRemainingSec ?? 0) <= 0 && !clock.isPaused
                      ? "bg-[#22c55e]/12 border-[#22c55e]/55 ready-pulse"
                      : "bg-[#3b6cf6]/10 border-[#3b6cf6]/35"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-widest ${
                          (restRemainingSec ?? 0) <= 0 ? "text-[#4ade80]" : "text-[#93c5fd]"
                        }`}
                      >
                        {(restRemainingSec ?? 0) <= 0 ? "READY TO STRIKE" : "MANA RECOVERY"}
                      </span>
                      {upNextLabel && (
                        <span className="text-[11px] text-[var(--text-secondary)] truncate">
                          · {upNextLabel}
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono tabular-nums text-lg font-bold leading-none shrink-0 ${
                        clock.isPaused
                          ? "text-[#fbbf24]"
                          : (restRemainingSec ?? 0) <= 0
                            ? "text-[#4ade80]"
                            : "text-white"
                      }`}
                    >
                      {clock.isPaused
                        ? "PAUSED"
                        : (restRemainingSec ?? 0) > 0
                          ? formatRestDuration(restRemainingSec ?? 0)
                          : `+${formatRestDuration(Math.abs(restRemainingSec ?? 0))}`}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-[var(--surface-0)] overflow-hidden">
                    <div
                      className={`h-full mana-bar-fill transition-all duration-300 ${
                        (restRemainingSec ?? 0) <= 0 ? "progress-green" : "progress-blue"
                      }`}
                      style={{ width: `${restProgressPct}%` }}
                    />
                  </div>
                </div>
              )}
              {elapsedRestSec === null && upNextLabel && (
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  <span className="text-[var(--text-muted)] mr-1">Up next:</span>
                  <span className="font-medium text-[var(--text-primary)]">{upNextLabel}</span>
                </p>
              )}
            </div>
          )}

          {/* Row 3: Presets + Adjust + Start / Reset / End Rest */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1">
              {[60, 90, 120, 180].map((sec) => (
                <button
                  key={sec}
                  onClick={() => {
                    setNowMs(nowEpochMs());
                    startActiveRestTimer(sec);
                    scheduleRestNotificationFromStore(sec);
                  }}
                  className={`h-7 px-2 rounded-lg font-mono text-[11px] border transition-colors ${
                    elapsedRestSec !== null && targetSec === sec
                      ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd] font-semibold"
                      : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {sec < 120 ? `${sec}s` : `${sec / 60}m`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  setNowMs(nowEpochMs());
                  startActiveRestTimer(targetSec);
                  scheduleRestNotificationFromStore(targetSec);
                }}
                className="h-7 px-2.5 rounded-lg bg-[#3b6cf6]/15 border border-[#3b6cf6]/40 text-[#93c5fd] text-[11px] font-medium inline-flex items-center gap-1"
              >
                <Timer size={10} />
                <span>{elapsedRestSec !== null ? "Reset" : "Start Rest"}</span>
              </button>
              <button
                onClick={() => {
                  setNowMs(nowEpochMs());
                  extendActiveRestTimer(-15);
                  scheduleRestNotificationFromStore();
                }}
                className="h-7 px-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-mono text-[11px]"
              >
                -15s
              </button>
              <button
                onClick={() => {
                  setNowMs(nowEpochMs());
                  extendActiveRestTimer(30);
                  scheduleRestNotificationFromStore();
                }}
                className="h-7 px-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-mono text-[11px] inline-flex items-center gap-0.5"
              >
                <Plus size={10} />30s
              </button>
              {elapsedRestSec !== null && (
                <button
                  onClick={() => {
                    setNowMs(nowEpochMs());
                    handleClearRestTimer();
                  }}
                  className="h-7 px-2 rounded-lg bg-[#22c55e]/15 border border-[#22c55e]/35 text-[#4ade80] text-[11px] font-medium"
                >
                  End Rest
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Exercise List */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 pb-36 max-w-lg w-full mx-auto">
        {sessionMismatch && activeSession && (
          <div className="p-3.5 rounded-2xl bg-[#f59e0b]/10 border border-[#f59e0b]/35 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#fbbf24]">
              <AlertTriangle size={14} />
              <span>
                Active {formatSplitHeading(activeSession.split)} session in progress
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Checking sets here will replace your earlier {formatSplitHeading(activeSession.split)} sets unless you resume it.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setSplit(activeSession.split);
                  setArena(activeSession.arena);
                  setGateRank(normalizeGateRankInput(activeSession.gateRank as string));
                }}
                className="h-8 px-3 rounded-lg bg-[#3b6cf6] text-white text-xs font-semibold"
              >
                Resume {formatSplitHeading(activeSession.split)}
              </button>
              <button
                onClick={() => {
                  syncActiveSession({ reset: true, split, arena, gateRank: normRank });
                  cancelNativeRestNotification();
                }}
                className="h-8 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text-primary)] text-xs font-medium"
              >
                Start fresh {formatSplitHeading(split)}
              </button>
            </div>
          </div>
        )}

        {normRank === "low_mana_rir2" && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#8b5cf6]/10 border border-[#8b5cf6]/30 text-xs text-[#c4b5fd]">
            Beru Low-Mana Guard: stop 2-3 reps shy of failure (~85-90% load) to preserve muscle without CNS burnout.
          </div>
        )}

        {split === "cardio_pool" && (
          <p className="text-xs text-[var(--text-muted)] px-1">
            Always lift before CG Pool swim. Keep cardio steady and knees protected.
          </p>
        )}

        {/* Collapsible Simple Pre-Lift Warm-Up */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-1)] overflow-hidden">
          <button
            type="button"
            onClick={() => setWarmupOpen((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Flame size={14} className="text-[#f59e0b] shrink-0" />
              <span className="text-xs font-semibold tracking-wide text-[var(--text-primary)] truncate">
                Simple Warm-Up (3-5 min)
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono tabular-nums text-[#4ade80]">
                {warmupDrills.filter((d) => completedWarmupDrills.includes(d.id)).length}/{warmupDrills.length}
              </span>
              {warmupOpen ? (
                <ChevronUp size={15} className="text-[var(--text-muted)]" />
              ) : (
                <ChevronDown size={15} className="text-[var(--text-muted)]" />
              )}
            </div>
          </button>

          {warmupOpen && (
            <div className="px-4 pb-3.5 pt-1 space-y-2 border-t border-[var(--border-subtle)]">
              {warmupDrills.map((drill) => {
                const done = completedWarmupDrills.includes(drill.id);
                return (
                  <button
                    key={drill.id}
                    type="button"
                    onClick={() => toggleWarmupDrill(drill.id)}
                    className={`w-full p-2.5 rounded-xl border text-left flex items-start justify-between gap-2.5 transition-colors ${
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
                      className={`shrink-0 px-2 py-0.5 rounded-lg font-mono text-[11px] inline-flex items-center gap-1 ${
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

        {exercises.map((ex, idx) => {
          const {
            progKey,
            isSwapped,
            activeTrackLoad,
            activeBodyweightOnly,
            baseSets,
            activeSets,
            isBarbellLift,
            stepKg,
            setList,
            prev,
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
          const savedNote = exerciseNotes[progKey];
          const noteEditorOpen = openNoteKey === progKey;

          const showLowerDivider =
            idx > 0 &&
            ex.blockSection === "lower" &&
            exercises[idx - 1]?.blockSection === "upper";

          const maxCap =
            normRank === "express_2x"
              ? (ex.maxRepsLowTime ?? ((ex.maxRepsRegular ?? 15) <= 12 ? (ex.maxRepsRegular ?? 12) + 2 : 17))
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

          return (
            <div key={ex.id} className="space-y-4">
              {showLowerDivider && (
                <div className="px-4 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[#3b6cf6]/30 text-xs text-[#93c5fd] text-center font-medium">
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
                className={`rounded-2xl p-4 border transition-colors ${
                  isSwapped
                    ? "bg-[#151226] border-[#8b5cf6]/40"
                    : allExSetsDone
                      ? "bg-[#0f1a15] border-[#22c55e]/35"
                      : "bg-[var(--surface-1)] border-[var(--border-subtle)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                        {activeName}
                      </h3>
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
                      className={`h-8 px-2 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                        savedNote
                          ? "bg-[#f59e0b]/15 border border-[#f59e0b]/40 text-[#fbbf24]"
                          : noteEditorOpen
                            ? "bg-[var(--surface-3)] text-[var(--text-primary)]"
                            : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                      }`}
                      aria-label={`Exercise note for ${activeName}`}
                      title={savedNote ? `Note: ${savedNote}` : "Add exercise note / joint flag"}
                    >
                      <MessageSquare size={12} />
                    </button>
                    {hasTip && (
                      <button
                        onClick={() =>
                          setOpenTips((p) => ({ ...p, [ex.id]: !p[ex.id] }))
                        }
                        className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                          tipOpen
                            ? "bg-[var(--surface-3)] text-[var(--text-primary)]"
                            : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                        }`}
                      >
                        <Info size={12} /> Tip
                      </button>
                    )}
                    <button
                      onClick={() => handleSwap(ex.id, activeName)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                        isSwapped
                          ? "bg-[#8b5cf6]/25 text-[#c4b5fd]"
                          : "bg-[var(--surface-2)] text-[var(--text-secondary)]"
                      }`}
                    >
                      <RefreshCw size={11} /> {isSwapped ? "Revert" : "Swap"}
                    </button>
                  </div>
                </div>

                {savedNote && !noteEditorOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenNoteKey(progKey);
                      setNoteDraft(savedNote);
                    }}
                    className="mt-2 w-full px-2.5 py-1.5 rounded-lg bg-[#f59e0b]/10 border border-[#f59e0b]/30 text-left text-[11px] text-[#fcd34d] flex items-center gap-1.5"
                  >
                    <MessageSquare size={11} className="shrink-0 text-[#fbbf24]" />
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
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[var(--surface-0)] border border-[#f59e0b]/45 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setExerciseNote(progKey, noteDraft);
                        setOpenNoteKey(null);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#3b6cf6] text-white text-xs font-semibold shrink-0"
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
                        className="h-8 px-2 rounded-lg bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[#ef4444] text-xs shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}

                {tipOpen && hasTip && (
                  <div className="mt-3 p-3 rounded-xl bg-[var(--surface-0)] text-xs text-[var(--text-secondary)] space-y-1">
                    {activeCue && <p>{activeCue}</p>}
                    {!isSwapped && ex.pairHint && (
                      <p className="text-[#93c5fd]">{ex.pairHint}</p>
                    )}
                  </div>
                )}

                {/* History & Progression Badges */}
                {activeTrackLoad && (
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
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
                      <span className="px-2 py-0.5 rounded-full bg-[#3b6cf6]/18 border border-[#3b6cf6]/45 text-[#93c5fd] text-[11px] font-semibold">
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
                    ) : null}
                    {exceededCapInSession && (
                      <span className="px-2 py-0.5 rounded-full bg-[#22c55e]/15 text-[#4ade80] text-[11px] font-medium">
                        Too light -&gt; +{stepKg} kg next
                      </span>
                    )}
                  </div>
                )}

                {/* Progressive Compound Warm-Up Sets */}
                {warmupSets.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5">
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
                              setNowMs(nowEpochMs());
                              const { turnedOn } = toggleWarmupSet(ex.id, ws.id, ws.restSec);
                              if (turnedOn) {
                                scheduleRestNotificationFromStore(ws.restSec);
                                playSystemPing();
                              }
                            }}
                            className={`h-8 px-2.5 rounded-lg border font-mono text-[11px] inline-flex items-center gap-1 transition-colors ${
                              wuDone
                                ? "bg-[#22c55e]/20 border-[#22c55e]/45 text-[#4ade80]"
                                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {wuDone && <Check size={11} />}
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

                {/* Per-Set Tactile Rows */}
                {activeTrackLoad ? (
                  <div className="mt-3 space-y-2">
                    {setList.map((sItem, setIdx) => {
                      const loggedRestSec = restAfterSetSec[ex.id]?.[setIdx];
                      const isLivePr = activeBodyweightOnly
                        ? Boolean(prev && sItem.reps > prev.bestReps)
                        : Boolean(
                            prev &&
                              sItem.weightKg > 0 &&
                              epley1Rm(sItem.weightKg, sItem.reps) > prev.bestE1rm
                          );
                      return (
                        <div key={setIdx} className="space-y-1">
                          <div
                            className={`p-2 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                              sItem.done
                                ? isLivePr
                                  ? "bg-[#f59e0b]/12 border-[#f59e0b]/50 set-sweep"
                                  : "bg-[#22c55e]/12 border-[#22c55e]/45 set-sweep"
                                : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                            }`}
                          >
                            <motion.button
                              whileTap={{ scale: 0.94 }}
                              onClick={(e) =>
                                handleSetTap(ex.id, setIdx, activeSets, ex.restSec, {
                                  isLivePr,
                                  x: e.clientX,
                                  y: e.clientY,
                                })
                              }
                              className={`h-9 px-3 rounded-lg font-medium text-xs flex items-center gap-1.5 shrink-0 transition-colors ${
                                sItem.done
                                  ? isLivePr
                                    ? "bg-[#f59e0b]/25 text-[#fcd34d]"
                                    : "bg-[#22c55e]/25 text-[#4ade80]"
                                  : "bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {sItem.done && <Check size={13} />}
                              <span>Set {setIdx + 1}</span>
                              {sItem.done && isLivePr && (
                                <span className="px-1 py-0.2 rounded bg-[#f59e0b]/25 border border-[#f59e0b]/50 font-[family-name:var(--font-rajdhani)] text-[9px] font-bold uppercase text-[#fcd34d]">
                                  CRIT
                                </span>
                              )}
                            </motion.button>

                            <div className="flex items-center gap-1.5 font-mono text-xs">
                              {!activeBodyweightOnly ? (
                                <>
                                  <button
                                    onClick={() => {
                                      setEditingCell(null);
                                      setActiveSetLog(
                                        progKey,
                                        setIdx,
                                        activeSets,
                                        Math.max(0, sItem.weightKg - stepKg),
                                        sItem.reps,
                                        setIdx === 0
                                          ? { exId: ex.id, cascadeUnchecked: true }
                                          : undefined
                                      );
                                    }}
                                    className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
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
                                          setActiveSetLog(
                                            progKey,
                                            setIdx,
                                            activeSets,
                                            Math.round(parsed * 10) / 10,
                                            sItem.reps,
                                            setIdx === 0
                                              ? { exId: ex.id, cascadeUnchecked: true }
                                              : undefined
                                          );
                                        }
                                        setEditingCell(null);
                                      }}
                                      aria-label={`Edit weight set ${setIdx + 1}`}
                                      className="w-12 h-8 px-1 rounded-lg bg-[var(--surface-2)] border border-[#3b6cf6] text-center font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums focus:outline-none"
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
                                      className="min-w-[46px] h-8 px-1 rounded-lg hover:bg-[var(--surface-2)] text-center font-medium text-[var(--text-primary)] tabular-nums transition-colors"
                                      title="Tap to type weight"
                                    >
                                      {sItem.weightKg}kg
                                    </button>
                                  )}
                                  <button
                                    onClick={() => {
                                      setEditingCell(null);
                                      setActiveSetLog(
                                        progKey,
                                        setIdx,
                                        activeSets,
                                        sItem.weightKg + stepKg,
                                        sItem.reps,
                                        setIdx === 0
                                          ? { exId: ex.id, cascadeUnchecked: true }
                                          : undefined
                                      );
                                    }}
                                    className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
                                    aria-label={`Increase weight set ${setIdx + 1}`}
                                  >
                                    +
                                  </button>
                                  <span className="text-[var(--text-muted)] px-0.5">x</span>
                                </>
                              ) : (
                                <span className="text-[11px] font-sans text-[var(--text-muted)] mr-1">
                                  BW · Reps
                                </span>
                              )}

                              <button
                                onClick={() => {
                                  setEditingCell(null);
                                  setActiveSetLog(
                                    progKey,
                                    setIdx,
                                    activeSets,
                                    sItem.weightKg,
                                    Math.max(1, sItem.reps - 1)
                                  );
                                }}
                                className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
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
                                      setActiveSetLog(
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
                                  className="w-10 h-8 px-1 rounded-lg bg-[var(--surface-2)] border border-[#3b6cf6] text-center font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums focus:outline-none"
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
                                  className="min-w-[26px] h-8 px-1 rounded-lg hover:bg-[var(--surface-2)] text-center font-medium text-[var(--text-primary)] tabular-nums transition-colors"
                                  title="Tap to type reps"
                                >
                                  {sItem.reps}
                                  {ex.timeBased ? "s" : ""}
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setEditingCell(null);
                                  setActiveSetLog(
                                    progKey,
                                    setIdx,
                                    activeSets,
                                    sItem.weightKg,
                                    sItem.reps + 1
                                  );
                                }}
                                className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
                                aria-label={`Increase reps set ${setIdx + 1}`}
                              >
                                +
                              </button>
                            </div>
                          </div>
                          {loggedRestSec !== undefined && (
                            <p className="px-2 text-[11px] font-mono tabular-nums text-[#93c5fd]">
                              Rested {formatRestDuration(loggedRestSec)} (target {formatRestDuration(ex.restSec)})
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    className={`mt-3.5 grid gap-2 ${
                      activeSets === 1
                        ? "grid-cols-1"
                        : activeSets === 2
                          ? "grid-cols-2"
                          : activeSets === 3 || activeSets > 4
                            ? "grid-cols-3"
                            : "grid-cols-4"
                    }`}
                  >
                    {setList.map((sItem, setIdx) => {
                      const isLivePr = Boolean(prev && sItem.reps > prev.bestReps);
                      return (
                        <motion.button
                          key={setIdx}
                          whileTap={{ scale: 0.94 }}
                          onClick={(e) =>
                            handleSetTap(ex.id, setIdx, activeSets, ex.restSec, {
                              isLivePr,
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
                      );
                    })}
                  </div>
                )}

                <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-[var(--text-muted)]">
                    {activeSets} set{activeSets === 1 ? "" : "s"} active
                  </span>
                  <div className="flex items-center gap-1.5">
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
                      className="h-7 px-2.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-mono font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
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
                      className="h-7 px-2.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[11px] font-mono font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors"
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
          return (
            <div
              key={bonus.id}
              className={`rounded-2xl p-4 border transition-colors ${
                allBonusDone
                  ? "bg-[#0f1a15] border-[#22c55e]/35"
                  : "bg-[var(--surface-1)] border-[#3b6cf6]/30"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
                      {bonus.name}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded bg-[#3b6cf6]/15 border border-[#3b6cf6]/35 font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[#93c5fd]">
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
                  onClick={() => removeBonusExercise(bonus.id)}
                  className="h-8 w-8 rounded-lg bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[#ef4444] flex items-center justify-center shrink-0 transition-colors"
                  aria-label={`Remove ${bonus.name}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              <div className="mt-3 space-y-2">
                {bonus.sets.map((sItem, setIdx) => {
                  const cellKey = `bonus:${bonus.id}:${setIdx}`;
                  const loggedRestSec = restAfterSetSec[bonus.id]?.[setIdx];
                  return (
                    <div key={setIdx} className="space-y-1">
                      <div
                        className={`p-2 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                          sItem.done
                            ? "bg-[#22c55e]/12 border-[#22c55e]/45 set-sweep"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                        }`}
                      >
                        <motion.button
                          whileTap={{ scale: 0.94 }}
                          onClick={(e) => {
                            setZeroFinishPrompt(false);
                            const { turnedOn } = updateBonusExerciseSet(bonus.id, setIdx, {
                              done: !sItem.done,
                            });
                            if (turnedOn) {
                              setNowMs(nowEpochMs());
                              scheduleRestNotificationFromStore(90);
                              playSetLock();
                              spawnFloat({
                                text: `SET ${setIdx + 1} ✓`,
                                tone: "green",
                                x: e.clientX,
                                y: e.clientY,
                              });
                            }
                          }}
                          className={`h-9 px-3 rounded-lg font-medium text-xs flex items-center gap-1.5 shrink-0 transition-colors ${
                            sItem.done
                              ? "bg-[#22c55e]/25 text-[#4ade80]"
                              : "bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {sItem.done && <Check size={13} />}
                          <span>Set {setIdx + 1}</span>
                        </motion.button>

                        <div className="flex items-center gap-1.5 font-mono text-xs">
                          <button
                            onClick={() => {
                              setEditingCell(null);
                              updateBonusExerciseSet(bonus.id, setIdx, {
                                weightKg: Math.max(0, sItem.weightKg - 2.5),
                              });
                            }}
                            className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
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
                              className="w-12 h-8 px-1 rounded-lg bg-[var(--surface-2)] border border-[#3b6cf6] text-center font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums focus:outline-none"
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
                              className="min-w-[46px] h-8 px-1 rounded-lg hover:bg-[var(--surface-2)] text-center font-medium text-[var(--text-primary)] tabular-nums transition-colors"
                            >
                              {sItem.weightKg}kg
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setEditingCell(null);
                              updateBonusExerciseSet(bonus.id, setIdx, {
                                weightKg: sItem.weightKg + 2.5,
                              });
                            }}
                            className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
                            aria-label={`Increase bonus weight set ${setIdx + 1}`}
                          >
                            +
                          </button>
                          <span className="text-[var(--text-muted)] px-0.5">x</span>
                          <button
                            onClick={() => {
                              setEditingCell(null);
                              updateBonusExerciseSet(bonus.id, setIdx, {
                                reps: Math.max(1, sItem.reps - 1),
                              });
                            }}
                            className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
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
                              className="w-10 h-8 px-1 rounded-lg bg-[var(--surface-2)] border border-[#3b6cf6] text-center font-mono text-xs font-medium text-[var(--text-primary)] tabular-nums focus:outline-none"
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
                              className="min-w-[26px] h-8 px-1 rounded-lg hover:bg-[var(--surface-2)] text-center font-medium text-[var(--text-primary)] tabular-nums transition-colors"
                            >
                              {sItem.reps}
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setEditingCell(null);
                              updateBonusExerciseSet(bonus.id, setIdx, {
                                reps: sItem.reps + 1,
                              });
                            }}
                            className="h-8 w-7 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-white"
                            aria-label={`Increase bonus reps set ${setIdx + 1}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      {loggedRestSec !== undefined && (
                        <p className="px-2 text-[11px] font-mono tabular-nums text-[#93c5fd]">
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
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2">
              <Plus size={14} className="text-[#60a5fa]" />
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
            <div className="px-4 pb-4 pt-2 border-t border-[var(--border-subtle)] space-y-3">
              <input
                type="text"
                placeholder="Exercise name (e.g. Cable Lateral Raise)"
                value={bonusName}
                onChange={(e) => setBonusName(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#3b6cf6]"
              />
              <div className="flex flex-wrap gap-1.5">
                {["Chest", "Back", "Arms", "Shoulders", "Legs", "Core"].map((mg) => (
                  <button
                    key={mg}
                    type="button"
                    onClick={() => setBonusMuscle(mg)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      bonusMuscle === mg
                        ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd]"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {mg}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--text-muted)] block">Sets (1-6)</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={bonusSets}
                    onChange={(e) => setBonusSets(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--text-muted)] block">Weight (kg)</span>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    value={bonusWeight}
                    onChange={(e) => setBonusWeight(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-[var(--text-muted)] block">Reps</span>
                  <input
                    type="number"
                    min={1}
                    value={bonusReps}
                    onChange={(e) => setBonusReps(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)]"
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
                  addBonusExercise({
                    name: cleanName,
                    muscleGroup: bonusMuscle,
                    sets: Number(bonusSets) || 3,
                    weightKg: Number(bonusWeight) || 0,
                    reps: Number(bonusReps) || 12,
                  });
                  playSystemPing();
                  setBonusName("");
                  setBonusPanelOpen(false);
                }}
                className="w-full h-9 rounded-xl bg-[#3b6cf6] hover:bg-[#2a5be6] text-white text-xs font-semibold transition-colors"
              >
                Add to Gate
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Sticky Finish CTA */}
      <div className="fixed bottom-0 inset-x-0 p-4 bg-[var(--surface-0)]/95 border-t border-[var(--border-subtle)] backdrop-blur-md">
        <div className="max-w-lg mx-auto space-y-2.5">
          {zeroFinishPrompt && (
            <div className="p-3 rounded-xl bg-[var(--surface-1)] border border-[#f59e0b]/40 space-y-2">
              <p className="text-xs text-[var(--text-primary)] font-medium">
                0 sets checked yet. What did you complete today?
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  onClick={handleLog5mFloorFromSheet}
                  className="h-9 rounded-lg bg-[#22c55e]/20 border border-[#22c55e]/40 text-[#4ade80] text-xs font-semibold"
                >
                  5m Floor (+35)
                </button>
                <button
                  onClick={() => submitWorkout(true)}
                  className="h-9 rounded-lg bg-[#3b6cf6] text-white text-xs font-semibold"
                >
                  Complete All {totalSets}
                </button>
                <button
                  onClick={() => setZeroFinishPrompt(false)}
                  className="h-9 rounded-lg bg-[var(--surface-2)] text-[var(--text-secondary)] text-xs font-medium"
                >
                  Keep lifting
                </button>
              </div>
            </div>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            onClick={handleFinishClick}
            className="w-full h-12 rounded-xl bg-[#3b6cf6] hover:bg-[#2a5be6] font-[family-name:var(--font-rajdhani)] uppercase tracking-wider font-bold text-sm text-white shadow-[0_0_20px_rgba(59,108,246,0.35)] transition-colors"
          >
            {doneSets > 0
              ? `Finish Gate (${doneSets}/${totalSets} sets)`
              : "Finish Workout"}
          </motion.button>
        </div>
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
