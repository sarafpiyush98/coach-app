import { DEFAULT_WEEKLY_MEAL_PLAN } from "../monarch-catalog";
import type { SystemThemeId } from "../boss-engine";
import { shiftDateKey } from "../weight-engine";
import { createEmptyDay, EPOCH_RESET_VERSION, EPOCH_START_DATE } from "./selectors";
import type { DayRecord, ExerciseProgress, MonarchPersistedState } from "./types";

/**
 * Canonical serializer supporting secret-stripping (`includeSecrets: false`)
 * for cloud backups and shareable JSON exports.
 */
export function serializePersistedState(
  s: MonarchPersistedState,
  opts?: { includeSecrets?: boolean; pretty?: boolean }
): string {
  const includeSecrets = opts?.includeSecrets ?? false;
  const snapshot: MonarchPersistedState = {
    epochResetVersion: s.epochResetVersion ?? EPOCH_RESET_VERSION,
    v4LedgerMigrated: Boolean(s.v4LedgerMigrated),
    xpCurveMigratedV4: Boolean(s.xpCurveMigratedV4),
    backfilledDec1BbqNation: Boolean(s.backfilledDec1BbqNation),
    backfilledDec2Badminton: Boolean(s.backfilledDec2Badminton),
    backfilledNov30Dec2History: Boolean(s.backfilledNov30Dec2History),
    shadowStateResetV1: Boolean(s.shadowStateResetV1),
    context: s.context,
    split: s.split,
    arena: s.arena,
    gateRank: s.gateRank,
    mesocycleBlock: s.mesocycleBlock ?? "block_1",
    lowMana: s.lowMana,
    debloatMode: s.debloatMode,
    legacyXp: s.legacyXp,
    legacyWorkouts: s.legacyWorkouts,
    earnedXp: s.earnedXp,
    totalPrs: s.totalPrs,
    weightEma: s.weightEma,
    rawWeight: s.rawWeight,
    bestWeightEma: s.bestWeightEma,
    slainBossIds: s.slainBossIds ?? [],
    bodyFatPct: s.bodyFatPct,
    bodyWaterPct: s.bodyWaterPct,
    latestWaistCm: s.latestWaistCm ?? null,
    kcalTarget: s.kcalTarget,
    proteinTargetG: s.proteinTargetG,
    stepTarget: s.stepTarget,
    coachBanner: s.coachBanner,
    dismissedBannerText: s.dismissedBannerText ?? "",
    ledgerSheetId: includeSecrets ? s.ledgerSheetId : "",
    syncToken: includeSecrets ? s.syncToken : "",
    lastSyncedAt: s.lastSyncedAt,
    lastHcSyncAt: s.lastHcSyncAt ?? null,
    lastHcSyncSummary: s.lastHcSyncSummary ?? null,
    lastCloudBackupAt: s.lastCloudBackupAt ?? null,
    lastAutoContextDate: s.lastAutoContextDate ?? null,
    lastTdeeCheckinDate: s.lastTdeeCheckinDate ?? null,
    pendingSyncDates: s.pendingSyncDates ?? [],
    syncedDateKeys: s.syncedDateKeys ?? [],
    pushedRevisionByDate: s.pushedRevisionByDate ?? {},
    benchBest: s.benchBest,
    exerciseLogs: s.exerciseLogs ?? {},
    exerciseNotes: s.exerciseNotes ?? {},
    lastDeloadDate: s.lastDeloadDate ?? null,
    lateNightsSaved: s.lateNightsSaved,
    bestActiveStreak: s.bestActiveStreak ?? 0,
    bestFastingStreak: s.bestFastingStreak ?? 0,
    bestCombo: s.bestCombo ?? 0,
    webhookUrl: includeSecrets ? s.webhookUrl : "",
    swappedExercises: s.swappedExercises ?? {},
    activeSession: s.activeSession,
    savedFoods: s.savedFoods ?? [],
    weeklyMealPlan: s.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN,
    weeklyMealPlanCustomized: Boolean(s.weeklyMealPlanCustomized),
    mealPlanVersion: s.mealPlanVersion ?? 4,
    books: s.books ?? [],
    activeBookId: s.activeBookId ?? null,
    readingMinPages: s.readingMinPages || 5,
    statAllocations: s.statAllocations ?? {},
    extractedShadowIds: (s.extractedShadowIds ?? ["igris"]).filter((id) => id !== "tank"),
    shadowGrades: s.shadowGrades ?? {},
    lastDebriefWeekKey: s.lastDebriefWeekKey,
    equippedTitleId: s.equippedTitleId ?? "awakened_hunter",
    activeThemeId: s.activeThemeId ?? "monarch_cyan",
    unlockedThemeIds:
      Array.isArray(s.unlockedThemeIds) && s.unlockedThemeIds.length > 0
        ? Array.from(new Set<SystemThemeId>(["monarch_cyan", ...s.unlockedThemeIds]))
        : ["monarch_cyan"],
    goldSpent: Math.max(0, Math.round(s.goldSpent ?? 0)),
    goldDebt: Math.max(0, Math.round(s.goldDebt ?? 0)),
    storePurchases: Array.isArray(s.storePurchases) ? s.storePurchases : [],
    redGateByWeek: s.redGateByWeek ?? {},
    amnestyBlocks: s.amnestyBlocks ?? 2,
    lastAmnestyDate: s.lastAmnestyDate ?? null,
    lastAcknowledgedLevel: s.lastAcknowledgedLevel,
    lastAcknowledgedJob: s.lastAcknowledgedJob,
    hasUnseenStatusUnlock: Boolean(s.hasUnseenStatusUnlock),
    breathGuard: s.breathGuard,
    audioMuted: Boolean(s.audioMuted),
    hapticMode: s.hapticMode ?? "full",
    masterVolume: s.masterVolume ?? 0.85,
    consumableWhetstoneCount: s.consumableWhetstoneCount ?? 0,
    consumableShadowBannerCount: s.consumableShadowBannerCount ?? 0,
    consumableRedGateKeyCount: s.consumableRedGateKeyCount ?? 0,
    activeRedGateKeyChallenge: s.activeRedGateKeyChallenge ?? null,
    abyssalCycle: s.abyssalCycle ?? 0,
    abyssalBossHpRemaining: s.abyssalBossHpRemaining,
    ariseQueue: s.ariseQueue ?? [],
    days: s.days ?? {},
  };

  return opts?.pretty !== false
    ? JSON.stringify(snapshot, null, 2)
    : JSON.stringify(snapshot);
}

/**
 * Selects pending/dirty dates for Sheets two-way sync using dayRevision delta + 14d activity window.
 */
export function selectDatesToPush(
  state: Pick<MonarchPersistedState, "days" | "pendingSyncDates" | "pushedRevisionByDate">,
  todayKey: string
): string[] {
  const minAutoSyncDateKey = shiftDateKey(todayKey, -14);
  const pushedMap = state.pushedRevisionByDate ?? {};
  const dirtyDays = Object.keys(state.days ?? {}).filter((dt) => {
    if (dt < EPOCH_START_DATE || dt > todayKey) return false;
    const d = state.days[dt];
    if (!d) return false;
    if ((d.dayRevision ?? 0) > (pushedMap[dt] ?? 0)) return true;
    if (dt < minAutoSyncDateKey) return false;
    return (
      (d.workouts?.length ?? 0) > 0 ||
      (d.foods?.length ?? 0) > 0 ||
      (d.movements?.length ?? 0) > 0 ||
      (d.readingLogs?.length ?? 0) > 0 ||
      Boolean(d.survivalFloorCleared)
    );
  });

  return Array.from(
    new Set([...(state.pendingSyncDates ?? []), ...dirtyDays, todayKey])
  ).sort();
}

/**
 * Merges fresher unsynced local entries into restored cloud snapshot while respecting
 * deletion-safe synced dates (`localBefore.syncedDateKeys`) so old deletes aren't resurrected.
 */
export function mergeRestoredSnapshotWithLocal(
  restoredState: MonarchPersistedState,
  localBefore: MonarchPersistedState
): {
  mergedDays: Record<string, DayRecord>;
  mergedExerciseLogs: Record<string, ExerciseProgress>;
  mergedBenchBest: MonarchPersistedState["benchBest"];
  changed: boolean;
} {
  const mergedDays: Record<string, DayRecord> = { ...(restoredState.days ?? {}) };
  const pendingSet = new Set(localBefore.pendingSyncDates ?? []);
  const restoredRevMap = restoredState.pushedRevisionByDate ?? {};
  let changed = false;

  const mergeById = <T extends { id: string }>(base: T[], extra: T[]): T[] => {
    const seen = new Set(base.map((x) => x.id));
    const out = [...base];
    for (const item of extra) {
      if (item && item.id && !seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
    return out;
  };

  for (const [dt, localDay] of Object.entries(localBefore.days ?? {})) {
    if (!localDay || dt < EPOCH_START_DATE) continue;
    const restoredDay = mergedDays[dt] ?? createEmptyDay(dt);
    const localRev = localDay.dayRevision ?? 0;
    const remoteRev = restoredDay.dayRevision ?? restoredRevMap[dt] ?? 0;
    const localWasDirty = pendingSet.has(dt) || localRev > remoteRev;

    if (localWasDirty && localRev > remoteRev && remoteRev > 0) {
      // Local has newer intentional edits/deletions for this specific day
      mergedDays[dt] = localDay;
      changed = true;
      continue;
    }

    const foods = mergeById(restoredDay.foods ?? [], localDay.foods ?? []);
    const workouts = mergeById(restoredDay.workouts ?? [], localDay.workouts ?? []);
    const movements = mergeById(restoredDay.movements ?? [], localDay.movements ?? []);
    const readingLogs = mergeById(restoredDay.readingLogs ?? [], localDay.readingLogs ?? []);
    const nextSteps = Math.max(restoredDay.samsungSteps ?? 0, localDay.samsungSteps ?? 0);
    const nextWeight =
      restoredDay.manualWeightOverride ??
      localDay.manualWeightOverride ??
      restoredDay.scaleWeightKg ??
      (typeof localDay.scaleWeightKg === "number" && localDay.scaleWeightKg >= 40
        ? localDay.scaleWeightKg
        : null);
    const nextBf = restoredDay.bodyFatPct ?? localDay.bodyFatPct ?? null;
    const nextSleep = restoredDay.sleepHours ?? localDay.sleepHours ?? null;
    const nextSleepUnion = restoredDay.sleepUnionHours ?? localDay.sleepUnionHours ?? null;
    const nextRhr = restoredDay.restingHrBpm ?? localDay.restingHrBpm ?? null;
    const nextSwim = Math.max(restoredDay.swimSportMin ?? 0, localDay.swimSportMin ?? 0);
    const nextFlex = Math.max(restoredDay.activeFlexKcal ?? 0, localDay.activeFlexKcal ?? 0);

    const hadDiff =
      foods.length !== (restoredDay.foods ?? []).length ||
      workouts.length !== (restoredDay.workouts ?? []).length ||
      movements.length !== (restoredDay.movements ?? []).length ||
      readingLogs.length !== (restoredDay.readingLogs ?? []).length ||
      nextSteps !== (restoredDay.samsungSteps ?? 0) ||
      nextWeight !== restoredDay.scaleWeightKg ||
      nextBf !== restoredDay.bodyFatPct ||
      nextSleep !== (restoredDay.sleepHours ?? null) ||
      nextSleepUnion !== (restoredDay.sleepUnionHours ?? null) ||
      nextRhr !== (restoredDay.restingHrBpm ?? null) ||
      nextSwim !== (restoredDay.swimSportMin ?? 0) ||
      (localDay.survivalFloorCleared && !restoredDay.survivalFloorCleared) ||
      (localDay.dinnerSkipped && !restoredDay.dinnerSkipped) ||
      (localDay.waterDone && !restoredDay.waterDone) ||
      (localDay.electrolytesDone && !restoredDay.electrolytesDone) ||
      (localDay.creatineDone && !restoredDay.creatineDone);

    if (hadDiff) {
      changed = true;
      mergedDays[dt] = {
        ...restoredDay,
        dayRevision: Math.max(localRev, remoteRev),
        samsungSteps: nextSteps,
        hcStepsLive: Boolean(restoredDay.hcStepsLive || localDay.hcStepsLive),
        steps10kAwarded: Boolean(
          restoredDay.steps10kAwarded || localDay.steps10kAwarded || nextSteps >= 10000
        ),
        steps15kAwarded: Boolean(
          restoredDay.steps15kAwarded || localDay.steps15kAwarded || nextSteps >= 15000
        ),
        scaleWeightKg: nextWeight,
        manualWeightOverride: restoredDay.manualWeightOverride ?? localDay.manualWeightOverride,
        bodyFatPct: nextBf,
        sleepHours: nextSleep,
        sleepUnionHours: nextSleepUnion,
        restingHrBpm: nextRhr,
        swimSportMin: nextSwim,
        activeFlexKcal: nextFlex,
        foods,
        workouts,
        movements,
        readingLogs,
        readingFloorXpAwarded: Boolean(
          restoredDay.readingFloorXpAwarded || localDay.readingFloorXpAwarded
        ),
        survivalFloorCleared: Boolean(
          restoredDay.survivalFloorCleared || localDay.survivalFloorCleared
        ),
        dinnerSkipped: Boolean(restoredDay.dinnerSkipped || localDay.dinnerSkipped),
        waterDone: Boolean(restoredDay.waterDone || localDay.waterDone),
        electrolytesDone: Boolean(
          restoredDay.electrolytesDone || localDay.electrolytesDone
        ),
        creatineDone: Boolean(restoredDay.creatineDone || localDay.creatineDone),
        waterLiters: Math.max(restoredDay.waterLiters ?? 0, localDay.waterLiters ?? 0),
      };
    }
  }

  const mergedExerciseLogs: Record<string, ExerciseProgress> = {
    ...(restoredState.exerciseLogs ?? {}),
  };
  for (const [exId, localEx] of Object.entries(localBefore.exerciseLogs ?? {})) {
    if (!localEx) continue;
    const restoredEx = mergedExerciseLogs[exId];
    if (
      !restoredEx ||
      localEx.lastDate > restoredEx.lastDate ||
      localEx.bestE1rm > restoredEx.bestE1rm
    ) {
      mergedExerciseLogs[exId] = {
        ...localEx,
        bestWeightKg: Math.max(localEx.bestWeightKg ?? 0, restoredEx?.bestWeightKg ?? 0),
        bestReps:
          (localEx.bestE1rm ?? 0) >= (restoredEx?.bestE1rm ?? 0)
            ? localEx.bestReps
            : restoredEx?.bestReps ?? localEx.bestReps,
        bestE1rm: Math.max(localEx.bestE1rm ?? 0, restoredEx?.bestE1rm ?? 0),
        sessionsCount: Math.max(
          localEx.sessionsCount ?? 0,
          restoredEx?.sessionsCount ?? 0
        ),
      };
      changed = true;
    }
  }

  const mergedBenchBest =
    localBefore.benchBest &&
    localBefore.benchBest.e1rm > (restoredState.benchBest?.e1rm ?? 0)
      ? localBefore.benchBest
      : restoredState.benchBest;

  return {
    mergedDays,
    mergedExerciseLogs,
    mergedBenchBest,
    changed,
  };
}
