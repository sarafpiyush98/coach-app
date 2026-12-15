"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  SHADOW_GRADING_COSTS,
  SYSTEM_STORE_ITEMS,
  computeAuthoritativeReadinessAndFatigue,
  computeDungeonRaidState,
  computeIronTrials,
  computeMovementBossDamage,
  computePlayerIdentity,
  computeWorkoutBossDamage,
  type SystemThemeId,
} from "./boss-engine";
import { TECHNIQUE_FACTOR } from "./analytics-engine";
import {
  autoDetectContext,
  CONTEXTS,
  DEFAULT_WEEKLY_MEAL_PLAN,
  FOOD_PRESETS,
  GATE_RANKS,
  getAllWorkoutCatalogSpecs,
  inferExerciseMetadata,
} from "./monarch-catalog";
import {
  DEFAULT_EMA_ALPHA,
  MIN_TARGET_KCAL,
  recomputeWeightTrend,
  shiftDateKey,
} from "./weight-engine";
import { DEFAULT_HEBE_ORDER } from "./catalog/foods";
import { isNativeApk, setNativeAudioPrefs } from "./native-bridge";
import {
  clearStorageError,
  flushPendingStorageWrites,
  monarchIdbStorage,
  setStorageErrorCallback,
} from "./store/idb-storage";
import {
  mergeRestoredSnapshotWithLocal,
  selectDatesToPush,
  serializePersistedState,
} from "./store/ledger-sync";
import { mergeHealthConnectPayload } from "./store/hc-sync";
import { emitVfx } from "./vfx-bus";
import {
  dispatchCue,
  playBossShatter,
  playOmadSeal,
  playUrgePulse,
  setAudioMuted,
  setHapticMode,
  setMasterVolume,
} from "./sounds";
import type {
  ActiveSetDraft,
  ActiveWorkoutSession,
  ArisePayload,
  BonusExerciseDraft,
  BookItem,
  BookStatus,
  BreathGuardState,
  CaffeineLogEntry,
  DayRecord,
  ExerciseProgress,
  FiveMinFloorTrackId,
  FoodLogEntry,
  HapticMode,
  HebeOrderPrefs,
  IntakeConfidence,
  LoggedExerciseDetail,
  LoggedSetDetail,
  MonarchPersistedState,
  MonarchStore,
  MovementLogEntry,
  ReadingLogEntry,
  SavedFoodItem,
  SavedMealCombo,
  ShadowGrade,
  ShadowId,
  StorePurchaseEntry,
  WorkoutLogSummary,
} from "./store/types";
import {
  EPOCH_BASELINE_KG,
  EPOCH_RESET_VERSION,
  EPOCH_START_DATE,
  FAT_FLOOR_G,
  MOVEMENT_PRESETS,
  applyMonarchXpBonus,
  calibratedE1rm,
  computeBestHistoricalStreaks,
  computeDailyQuestStatus,
  computeStreakAndCombo,
  computeV4LevelMigrationDelta,
  computeWaistTrend,
  computeWeeklyTraining,
  computeWorkoutClock,
  createEmptyDay,
  effectiveCrashFloor,
  epley1Rm,
  evaluateShadowExtractions,
  getAvailableStatPoints,
  getDailyReadingPages,
  getDailyTotals,
  getMondayKey,
  getTodayKey,
  isOmadWindowAdhered,
  isReliableBenchPrSet,
  levelFromMonarchXp,
  makeTimeIsoForDate,
  normalizeGateRankId,
  normalizeSplitId,
  resolvePriorNightDateKey,
  resolveTargetDateKey,
  syncBossSlainIds,
} from "./store/selectors";

export * from "./store/types";
export * from "./store/selectors";
export * from "./boss-engine";
export {
  clearStorageError,
  decodeStorageEnvelope,
  encodeStorageEnvelope,
  flushPendingStorageWrites,
  getLastStorageError,
  getStorageUsageBytes,
  resetMonarchPersistence,
} from "./store/idb-storage";

/** Bump day revision counter whenever a local day record changes so delta sync pushes only dirty days. */
function bumpDayRevision(day: DayRecord): DayRecord {
  return {
    ...day,
    dayRevision: (day.dayRevision ?? 0) + 1,
  };
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

let cachedPrimaryCompoundKeys: Set<string> | null = null;
function getPrimaryCompoundKeys(): Set<string> {
  if (!cachedPrimaryCompoundKeys) {
    const keys = new Set<string>(["cg_bench_heavy", "cg_bench_vol"]);
    for (const item of getAllWorkoutCatalogSpecs()) {
      const k = item.ex.progressKey ?? item.ex.id;
      const meta = inferExerciseMetadata(item.ex, item.arena);
      if (item.ex.isPrimaryCompound ?? meta.isPrimaryCompound) {
        keys.add(k);
      }
    }
    cachedPrimaryCompoundKeys = keys;
  }
  return cachedPrimaryCompoundKeys;
}

function isPrimaryCompoundKey(key: string): boolean {
  return getPrimaryCompoundKeys().has(key);
}

function computeSyncedGoldDebt(state: MonarchPersistedState): number {
  return computePlayerIdentity({ ...state, goldDebt: 0 }).goldDebt;
}

function getCompletedTrialSplits(
  state: Pick<MonarchPersistedState, "exerciseLogs" | "benchBest" | "days">,
  todayKey: string
): string[] {
  const trials = computeIronTrials(state, todayKey);
  const splits = new Set<string>();
  for (const t of trials) {
    if (!t.cleared) continue;
    if (t.id === "vulcan_push") {
      splits.add("upper_a");
      splits.add("ul_combo_a");
      splits.add("full_body_plus");
    } else if (t.id === "tusk_hinge") {
      splits.add("lower_b");
      splits.add("ul_combo_b");
      splits.add("full_body_plus");
    } else if (t.id === "metus_pull") {
      splits.add("upper_b");
      splits.add("ul_combo_b");
      splits.add("full_body_plus");
    } else if (t.id === "titan_lower") {
      splits.add("lower_a");
      splits.add("ul_combo_a");
      splits.add("full_body_plus");
    }
  }
  return Array.from(splits);
}

function countNonAbsFoodSlotXp(foods: FoodLogEntry[]): number {
  const nonAbsXp = foods
    .filter((f) => !f.isAbsRaid)
    .reduce((sum, f) => sum + (f.xpAwarded ?? 20), 0);
  return Math.min(60, nonAbsXp);
}

function computeBestCardioXpFromMovements(movements: MovementLogEntry[]): number {
  let best = 0;
  for (const m of movements) {
    if (m.kind === "steps_10k" || m.kind === "steps_15k") continue;
    const presetXp = MOVEMENT_PRESETS[m.kind]?.xp ?? 0;
    best = Math.max(best, m.xpAwarded ?? 0, presetXp > 0 && (m.xpAwarded ?? 0) > 0 ? m.xpAwarded ?? 0 : 0);
  }
  return best;
}

function buildUnsealOmadPatch(
  state: MonarchPersistedState,
  key: string,
  opts?: { dinnerOutMode?: boolean }
) {
  const existing = state.days[key];
  if (!existing) return null;
  const sealDeduct =
    existing.xpLedger?.omadEarlySealXp ??
    (existing.earlySealXpAwarded ? 30 : 0);
  const draftDays: Record<string, DayRecord> = {
    ...state.days,
    [key]: {
      ...existing,
      dinnerSkipped: false,
      omadSealedAtIso: undefined,
      flexWindowSealed: false,
      flexSealedAtIso: undefined,
      earlySealXpAwarded: false,
      ...(opts?.dinnerOutMode !== undefined ? { dinnerOutMode: opts.dinnerOutMode } : {}),
      xpLedger: {
        ...(existing.xpLedger ?? {}),
        omadEarlySealXp: 0,
      },
    },
  };
  const reconciled = reconcileDailySweepAndStreaks(
    draftDays,
    state,
    key,
    Math.max(0, state.earnedXp - sealDeduct)
  );
  return {
    earnedXp: reconciled.earnedXp,
    goldDebt: reconciled.goldDebt,
    lateNightsSaved: reconciled.lateNightsSaved,
    bestActiveStreak: reconciled.bestActiveStreak,
    bestFastingStreak: reconciled.bestFastingStreak,
    bestCombo: reconciled.bestCombo,
    pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
    days: reconciled.days,
  };
}

export const DEFAULT_LEDGER_SHEET_ID =
  process.env.NEXT_PUBLIC_MONARCH_SHEET_ID ?? "";
export const DEFAULT_WEBHOOK_URL =
  process.env.NEXT_PUBLIC_MONARCH_WEBHOOK_URL ?? "";
export const DEFAULT_SYNC_TOKEN =
  process.env.NEXT_PUBLIC_MONARCH_SYNC_TOKEN ?? "";

function enqueuePending(existing: string[], dateKey: string): string[] {
  return existing.includes(dateKey) ? existing : [...existing, dateKey];
}

let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSync: Promise<{ ok: boolean; message: string }> | null = null;
let backupDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastAutoBackupMs = 0;

function fireWebhookIfConfigured(
  webhookUrl: string,
  triggerSync?: () => Promise<unknown>
) {
  if (!webhookUrl.trim() || typeof window === "undefined") return;
  if (triggerSync) {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
    }
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      triggerSync().catch(() => {});
    }, 1200);
  }
  if (isNativeApk()) {
    fireBackupIfConfigured(webhookUrl, () =>
      useMonarchStore.getState().backupSnapshotToLedger()
    );
  }
}

function fireBackupIfConfigured(
  webhookUrl: string,
  triggerBackup?: () => Promise<unknown>
) {
  if (!webhookUrl.trim() || typeof window === "undefined" || !triggerBackup) return;
  if (backupDebounceTimer) {
    clearTimeout(backupDebounceTimer);
  }
  backupDebounceTimer = setTimeout(() => {
    backupDebounceTimer = null;
    triggerBackup().catch(() => {});
  }, 2600);
}

// ============================================================
// Seed Initial State & Zustand Store
// ============================================================

const INITIAL_PERSISTED_STATE: MonarchPersistedState = {
  epochResetVersion: EPOCH_RESET_VERSION,
  backfilledDec1BbqNation: false,
  backfilledDec2Badminton: false,
  backfilledNov30Dec2History: false,
  shadowStateResetV1: false,
  context: "cg_home",
  split: "upper_a",
  arena: "cg_gym",
  gateRank: "regular",
  mesocycleBlock: "block_1",
  lowMana: false,
  debloatMode: false,
  legacyXp: 0,
  legacyWorkouts: 0,
  earnedXp: 0,
  totalPrs: 0,
  weightEma: EPOCH_BASELINE_KG,
  rawWeight: EPOCH_BASELINE_KG,
  bestWeightEma: EPOCH_BASELINE_KG,
  slainBossIds: [],
  bodyFatPct: null,
  bodyWaterPct: null,
  latestWaistCm: null,
  kcalTarget: 1800,
  proteinTargetG: 165,
  stepTarget: 12000,
  coachBanner: "",
  dismissedBannerText: "",
  ledgerSheetId: DEFAULT_LEDGER_SHEET_ID,
  syncToken: DEFAULT_SYNC_TOKEN,
  lastSyncedAt: null,
  lastHcSyncAt: null,
  lastHcSyncSummary: null,
  lastCloudBackupAt: null,
  lastAutoContextDate: null,
  lastSplitResetWeekKey: null,
  pendingSyncDates: [],
  benchBest: { weightKg: 50, reps: 15, e1rm: 75, updatedAt: EPOCH_START_DATE },
  exerciseLogs: {},
  exerciseNotes: {},
  lastDeloadDate: null,
  lateNightsSaved: 0,
  bestActiveStreak: 0,
  bestFastingStreak: 0,
  bestCombo: 0,
  webhookUrl: DEFAULT_WEBHOOK_URL,
  swappedExercises: {},
  activeSession: null,
  savedFoods: [],
  savedCombos: [],
  lastHebeOrder: DEFAULT_HEBE_ORDER,
  weeklyMealPlan: DEFAULT_WEEKLY_MEAL_PLAN,
  weeklyMealPlanCustomized: false,
  mealPlanVersion: 4,
  books: [],
  activeBookId: null,
  readingMinPages: 5,
  statAllocations: {},
  extractedShadowIds: ["igris"],
  lastDebriefWeekKey: undefined,
  equippedTitleId: "awakened_hunter",
  activeThemeId: "monarch_cyan",
  unlockedThemeIds: ["monarch_cyan"],
  goldSpent: 0,
  goldDebt: 0,
  storePurchases: [],
  v4LedgerMigrated: false,
  xpCurveMigratedV4: false,
  shadowGrades: { igris: 1 },
  lastTdeeCheckinDate: null,
  redGateByWeek: {},
  amnestyBlocks: 2,
  lastAmnestyDate: null,
  lastAcknowledgedLevel: 1,
  lastAcknowledgedJob: "Awakened Player",
  hasUnseenStatusUnlock: false,
  breathGuard: { active: false },
  audioMuted: false,
  hapticMode: "full",
  masterVolume: 0.85,
  consumableWhetstoneCount: 0,
  consumableShadowBannerCount: 0,
  consumableRedGateKeyCount: 0,
  activeRedGateKeyChallenge: null,
  abyssalCycle: 0,
  syncedDateKeys: [],
  pushedRevisionByDate: {},
  lastStorageError: null,
  ariseQueue: [],
  days: {},
};

function dedupeAriseQueue(queue: ArisePayload[] | undefined): ArisePayload[] {
  if (!Array.isArray(queue) || queue.length === 0) return [];
  const seen = new Set<string>();
  const out: ArisePayload[] = [];
  for (const item of queue) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

export function computeMinimumEarnedXpFromDays(days: Record<string, DayRecord>): number {
  let earnedXp = 0;
  for (const dt of Object.keys(days ?? {}).sort()) {
    const d = days[dt];
    if (!d) continue;
    for (const wo of d.workouts ?? []) {
      earnedXp += wo.xpAwarded ?? 0;
    }
    if (d.xpLedger?.survivalFloorXp !== undefined) {
      earnedXp += d.xpLedger.survivalFloorXp;
    } else if ((d.workouts?.length ?? 0) === 0 && d.survivalFloorCleared && !d.xpLedger?.nightBridgeXp) {
      earnedXp += 35;
    }
    const cardioMvs = (d.movements ?? []).filter(
      (m) => m.kind !== "steps_10k" && m.kind !== "steps_15k"
    );
    if (d.xpLedger?.bestCardioXp !== undefined) {
      earnedXp += d.xpLedger.bestCardioXp;
    } else {
      for (const mv of cardioMvs) {
        earnedXp += mv.xpAwarded ?? 0;
      }
    }
    const stepMvs = (d.movements ?? []).filter(
      (m) => m.kind === "steps_10k" || m.kind === "steps_15k"
    );
    const hasMv10 = stepMvs.some((m) => m.kind === "steps_10k");
    const hasMv15 = stepMvs.some((m) => m.kind === "steps_15k");
    if (
      d.xpLedger?.steps10kXp !== undefined ||
      d.xpLedger?.steps15kXp !== undefined
    ) {
      earnedXp += d.xpLedger?.steps10kXp ?? 0;
      earnedXp += d.xpLedger?.steps15kXp ?? 0;
    } else {
      for (const mv of stepMvs) {
        earnedXp += mv.xpAwarded ?? 0;
      }
      if ((d.steps10kAwarded || (d.samsungSteps ?? 0) >= 10000) && !hasMv10) {
        earnedXp += 30;
      }
      if ((d.steps15kAwarded || (d.samsungSteps ?? 0) >= 15000) && !hasMv15) {
        earnedXp += 15;
      }
    }
    if ((d.foods?.length ?? 0) > 0) {
      if (d.xpLedger?.foodSlotXp !== undefined) {
        earnedXp += d.xpLedger.foodSlotXp;
      } else {
        earnedXp += countNonAbsFoodSlotXp(d.foods);
      }
      if (d.xpLedger?.gluttonyRaidXp !== undefined) {
        earnedXp += d.xpLedger.gluttonyRaidXp;
      } else if (d.gluttonyRaidAwarded) {
        earnedXp += 50;
      }
    }
    if (d.xpLedger?.omadEarlySealXp !== undefined) {
      earnedXp += d.xpLedger.omadEarlySealXp;
    } else if (d.earlySealXpAwarded) {
      earnedXp += 30;
    }
    if (d.xpLedger?.readingFloorXp !== undefined) {
      earnedXp += d.xpLedger.readingFloorXp;
    } else if (d.readingFloorXpAwarded) {
      earnedXp += 20;
    }
    const rit = d.ritualXpAwarded;
    if (d.xpLedger?.ritualWaterXp !== undefined) {
      earnedXp += d.xpLedger.ritualWaterXp;
    } else if (rit?.water) {
      earnedXp += 15;
    }
    if (d.xpLedger?.ritualElectrolytesXp !== undefined) {
      earnedXp += d.xpLedger.ritualElectrolytesXp;
    } else if (rit?.electrolytes) {
      earnedXp += 5;
    }
    if (d.xpLedger?.ritualCreatineXp !== undefined) {
      earnedXp += d.xpLedger.ritualCreatineXp;
    } else if (rit?.creatine) {
      earnedXp += 5;
    }
    if (d.xpLedger) {
      earnedXp += d.xpLedger.scaleWeightXp ?? 0;
      earnedXp += d.xpLedger.urgeSurfXp ?? 0;
      earnedXp += d.xpLedger.dailyQuestSweepXp ?? 0;
      earnedXp += d.xpLedger.nightBridgeXp ?? 0;
      earnedXp += d.xpLedger.penaltyQuestXp ?? 0;
      earnedXp += d.xpLedger.ironTrialXp ?? 0;
      earnedXp += d.xpLedger.restDayXp ?? 0;
    }
  }
  return earnedXp;
}

export function applyNov30CleanStart(state: MonarchPersistedState): MonarchPersistedState {
  if (state.epochResetVersion === EPOCH_RESET_VERSION) {
    return state;
  }

  const keptDays: Record<string, DayRecord> = {};
  for (const [dt, rec] of Object.entries(state.days ?? {})) {
    if (dt >= EPOCH_START_DATE && rec) {
      keptDays[dt] = rec;
    }
  }

  const earnedXp = computeMinimumEarnedXpFromDays(keptDays);
  let lateNightsSaved = 0;
  let totalPrs = 0;

  for (const dt of Object.keys(keptDays).sort()) {
    const d = keptDays[dt];
    for (const wo of d.workouts ?? []) {
      if (wo.e1rm && wo.e1rm > 75) {
        totalPrs += 1;
      }
    }
    if (d.dinnerSkipped || d.flexWindowSealed) lateNightsSaved += 1;
  }

  const trend = recomputeWeightTrend(
    keptDays,
    EPOCH_BASELINE_KG,
    EPOCH_BASELINE_KG,
    DEFAULT_EMA_ALPHA
  );
  const hasAnyWeighIn = Object.values(keptDays).some(
    (d) => typeof d.scaleWeightKg === "number" && d.scaleWeightKg >= 40
  );
  const weightEma = hasAnyWeighIn ? trend.latestEmaKg : EPOCH_BASELINE_KG;
  const rawWeight = hasAnyWeighIn ? trend.latestRawKg : EPOCH_BASELINE_KG;
  const bestWeightEma = hasAnyWeighIn
    ? Math.min(EPOCH_BASELINE_KG, trend.bestEmaKg, weightEma)
    : EPOCH_BASELINE_KG;
  const slainBossIds = syncBossSlainIds([], weightEma);
  const bestHist = computeBestHistoricalStreaks(keptDays);

  const activeSession =
    state.activeSession && state.activeSession.date >= EPOCH_START_DATE
      ? {
          ...state.activeSession,
          completedWarmupDrillIds: state.activeSession.completedWarmupDrillIds ?? [],
          completedWarmupSetKeys: state.activeSession.completedWarmupSetKeys ?? [],
          restDurationsSec: state.activeSession.restDurationsSec ?? [],
          restAfterSetSec: state.activeSession.restAfterSetSec ?? {},
          extraSetsByEx: state.activeSession.extraSetsByEx ?? {},
          bonusExercises: state.activeSession.bonusExercises ?? [],
        }
      : null;

  return {
    ...state,
    epochResetVersion: EPOCH_RESET_VERSION,
    legacyXp: 0,
    legacyWorkouts: 0,
    earnedXp,
    totalPrs,
    lateNightsSaved,
    weightEma,
    rawWeight,
    bestWeightEma,
    slainBossIds,
    bestActiveStreak: bestHist.bestActiveStreak,
    bestFastingStreak: bestHist.bestFastingStreak,
    bestCombo: bestHist.bestCombo,
    coachBanner: "",
    dismissedBannerText: "",
    activeSession,
    pendingSyncDates: (state.pendingSyncDates ?? []).filter((dt) => dt >= EPOCH_START_DATE),
    days: keptDays,
  };
}

export const DEC1_BBQ_NATION_DATE = "2026-12-01";

export function applyDec1BbqBackfill(state: MonarchPersistedState): MonarchPersistedState {
  if (state.backfilledDec1BbqNation) {
    return state;
  }

  const existingDay = state.days?.[DEC1_BBQ_NATION_DATE] ?? createEmptyDay(DEC1_BBQ_NATION_DATE);
  const existingFoods = existingDay.foods ?? [];
  const alreadyLogged = existingFoods.some(
    (f) => f.id.startsWith("fd_dec1_bbq") || /bbq nation|barbeque nation/i.test(f.label)
  );
  if (alreadyLogged) {
    return {
      ...state,
      backfilledDec1BbqNation: true,
    };
  }

  const dec1Entries: FoodLogEntry[] = [
    {
      id: "fd_dec1_bbq_skewers",
      timeIso: "2026-12-01T20:30:00+05:30",
      label: "BBQ Nation Live Grill (~25 Skewers: Chicken/Fish/Prawns)",
      spot: "Barbeque Nation",
      kcal: 2125,
      proteinG: 275,
      fatG: 85,
      multiplier: 1,
      slot: "dinner",
    },
    {
      id: "fd_dec1_bbq_seekh",
      timeIso: "2026-12-01T20:35:00+05:30",
      label: "BBQ Nation Seekh Kebab Slices (Partial)",
      spot: "Barbeque Nation",
      kcal: 180,
      proteinG: 17,
      fatG: 11,
      multiplier: 1,
      slot: "dinner",
    },
    {
      id: "fd_dec1_bbq_sides",
      timeIso: "2026-12-01T20:40:00+05:30",
      label: "BBQ Nation Crispy Corn + 2-3 Cajun Potato Bites",
      spot: "Barbeque Nation",
      kcal: 260,
      proteinG: 4,
      fatG: 12,
      multiplier: 1,
      slot: "dinner",
    },
    {
      id: "fd_dec1_bbq_paan",
      timeIso: "2026-12-01T21:00:00+05:30",
      label: "BBQ Nation Paan Ice Cream (2 Scoops)",
      spot: "Barbeque Nation",
      kcal: 320,
      proteinG: 5,
      fatG: 14,
      multiplier: 1,
      slot: "dinner",
    },
  ];

  const updatedDays: Record<string, DayRecord> = {
    ...(state.days ?? {}),
    [DEC1_BBQ_NATION_DATE]: {
      ...existingDay,
      dinnerOutMode: true,
      dinnerSkipped: false,
      foods: [...existingFoods, ...dec1Entries],
    },
  };
  const bestHist = computeBestHistoricalStreaks(updatedDays);

  return {
    ...state,
    backfilledDec1BbqNation: true,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
    bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, bestHist.bestFastingStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
    pendingSyncDates: enqueuePending(state.pendingSyncDates ?? [], DEC1_BBQ_NATION_DATE),
    days: updatedDays,
  };
}

export const DEC2_BADMINTON_DATE = "2026-12-02";

export function applyDec2BadmintonBackfill(
  state: MonarchPersistedState,
  today: Date = new Date()
): MonarchPersistedState {
  if (state.backfilledDec2Badminton) {
    return state;
  }
  if (getTodayKey(today) < "2026-12-03") {
    return state;
  }

  const existingDay = state.days?.[DEC2_BADMINTON_DATE] ?? createEmptyDay(DEC2_BADMINTON_DATE);
  const existingMovements = existingDay.movements ?? [];
  const alreadyHasBadminton = existingMovements.some(
    (m) => m.kind === "badminton_1h" || m.kind === "badminton_2h"
  );
  if (alreadyHasBadminton) {
    return {
      ...state,
      backfilledDec2Badminton: true,
    };
  }

  const spec = MOVEMENT_PRESETS.badminton_1h;
  const entry: MovementLogEntry = {
    id: "mv_dec2_badminton",
    timeIso: "2026-12-02T20:30:00+05:30",
    kind: "badminton_1h",
    label: spec.label,
    grantsFlex: spec.grantsFlex,
    xpAwarded: spec.xp,
  };

  const updatedDays: Record<string, DayRecord> = {
    ...(state.days ?? {}),
    [DEC2_BADMINTON_DATE]: {
      ...existingDay,
      activeFlexKcal: Math.max(existingDay.activeFlexKcal ?? 0, 220),
      movements: [...existingMovements, entry],
    },
  };
  const bestHist = computeBestHistoricalStreaks(updatedDays, today);

  return {
    ...state,
    backfilledDec2Badminton: true,
    earnedXp: (state.earnedXp ?? 0) + spec.xp,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
    pendingSyncDates: enqueuePending(state.pendingSyncDates ?? [], DEC2_BADMINTON_DATE),
    days: updatedDays,
  };
}

const NOV30_EXERCISES: LoggedExerciseDetail[] = [
  {
    key: "cg_bench_heavy",
    name: "Flat Barbell Bench Press",
    muscleGroup: "Chest",
    sets: [{ setNumber: 1, weightKg: 60, reps: 8 }],
    bestE1rm: 76,
    tonnageKg: 480,
  },
  {
    key: "cg_cable_row",
    name: "Seated Cable Row (Neutral)",
    muscleGroup: "Upper Back",
    sets: [{ setNumber: 1, weightKg: 72, reps: 15 }],
    bestE1rm: 108,
    tonnageKg: 1080,
  },
  {
    key: "cg_inc_db",
    name: "Incline Dumbbell Press",
    muscleGroup: "Chest",
    sets: [{ setNumber: 1, weightKg: 25, reps: 8 }],
    bestE1rm: 31.7,
    tonnageKg: 200,
  },
  {
    key: "cg_lat_pd_wide",
    name: "Wide-Grip Lat Pulldown",
    muscleGroup: "Back",
    sets: [{ setNumber: 1, weightKg: 54, reps: 9 }],
    bestE1rm: 70.2,
    tonnageKg: 486,
  },
  {
    key: "swap_cg_lat_cable",
    name: "Cable Lateral Raise",
    muscleGroup: "Shoulders",
    sets: [{ setNumber: 1, weightKg: 10, reps: 12 }],
    bestE1rm: 14,
    tonnageKg: 120,
  },
  {
    key: "cg_inc_curl",
    name: "Incline Dumbbell Curl",
    muscleGroup: "Biceps",
    sets: [{ setNumber: 1, weightKg: 7.5, reps: 10 }],
    bestE1rm: 10,
    tonnageKg: 75,
  },
  {
    key: "cg_rope_tri",
    name: "Cable Rope Pushdown",
    muscleGroup: "Triceps",
    sets: [{ setNumber: 1, weightKg: 36, reps: 10 }],
    bestE1rm: 48,
    tonnageKg: 360,
  },
];

const DEC2_EXERCISES: LoggedExerciseDetail[] = [
  {
    key: "cg_leg_ext",
    name: "Leg Extension",
    muscleGroup: "Quads",
    sets: [{ setNumber: 1, weightKg: 55, reps: 15 }],
    bestE1rm: 82.5,
    tonnageKg: 825,
  },
  {
    key: "cg_goblet_squat",
    name: "Goblet Squat",
    muscleGroup: "Quads",
    sets: [{ setNumber: 1, weightKg: 25, reps: 15 }],
    bestE1rm: 37.5,
    tonnageKg: 375,
  },
  {
    key: "cg_bb_rdl",
    name: "Barbell Romanian Deadlift",
    muscleGroup: "Hamstrings",
    sets: [{ setNumber: 1, weightKg: 60, reps: 15 }],
    bestE1rm: 90,
    tonnageKg: 900,
  },
  {
    key: "cg_leg_press",
    name: "45 deg Leg Press",
    muscleGroup: "Quads",
    sets: [{ setNumber: 1, weightKg: 100, reps: 15 }],
    bestE1rm: 150,
    tonnageKg: 1500,
  },
  {
    key: "cg_cable_crunch",
    name: "Cable Crunch",
    muscleGroup: "Core",
    sets: [{ setNumber: 1, weightKg: 66, reps: 12 }],
    bestE1rm: 92.4,
    tonnageKg: 792,
  },
];

export function applyNov30Dec2HistoryBackfill(
  state: MonarchPersistedState
): MonarchPersistedState {
  if (state.backfilledNov30Dec2History) {
    return state;
  }

  const updatedDays: Record<string, DayRecord> = { ...(state.days ?? {}) };

  const mergeMissingFoods = (
    existingFoods: FoodLogEntry[],
    candidates: FoodLogEntry[]
  ): FoodLogEntry[] => {
    const out = [...existingFoods];
    for (const item of candidates) {
      const hasMatch = out.some(
        (f) =>
          f.id === item.id ||
          f.label.trim().toLowerCase() === item.label.trim().toLowerCase()
      );
      if (!hasMatch) {
        out.push(item);
      }
    }
    return out;
  };

  // --- 2026-11-30: Upper A + 114.8kg + 35.3% BF + 18,193 steps + OMAD + Great Expectations p.70 ---
  const nov30Base = updatedDays["2026-11-30"] ?? createEmptyDay("2026-11-30");
  const nov30Foods = mergeMissingFoods(nov30Base.foods ?? [], [
    {
      id: "fd_nov30_salsa",
      timeIso: "2026-11-30T13:30:00+05:30",
      label: "Hebe's Salsa Egg (Solo)",
      spot: "Hebe's Cafe, HSR Sec 3",
      kcal: 380,
      proteinG: 19,
      fatG: 20,
      multiplier: 1,
      slot: "lunch",
    },
    {
      id: "fd_nov30_mega",
      timeIso: "2026-11-30T13:40:00+05:30",
      label: "Mega Sandwitch",
      spot: "Hebe's",
      kcal: 1000,
      proteinG: 60,
      fatG: 38,
      multiplier: 1,
      slot: "lunch",
    },
    {
      id: "fd_nov30_shake",
      timeIso: "2026-11-30T14:00:00+05:30",
      label: "Banana Almond Shake",
      spot: "Hebe's",
      kcal: 320,
      proteinG: 10,
      fatG: 12,
      multiplier: 1,
      slot: "lunch",
    },
  ]);

  let nov30Workouts = [...(nov30Base.workouts ?? [])];
  const hasNov30UpperA = nov30Workouts.some((w) => w.split === "upper_a");
  if (!hasNov30UpperA) {
    nov30Workouts.push({
      id: "wo_94290b99",
      timeIso: "2026-11-30T15:34:48.135Z",
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 21,
      benchWeightKg: 60,
      benchReps: 8,
      e1rm: 76,
      tonnageKg: 10500,
      exercises: NOV30_EXERCISES,
      xpAwarded: 175,
    });
  } else {
    nov30Workouts = nov30Workouts.map((w) =>
      w.id === "wo_94290b99"
        ? {
            ...w,
            tonnageKg: w.tonnageKg ?? 10500,
            exercises: w.exercises?.length ? w.exercises : NOV30_EXERCISES,
          }
        : w
    );
  }

  const anyReadingLogsExist = Object.values(updatedDays).some(
    (d) => (d?.readingLogs?.length ?? 0) > 0
  );
  const nov30ReadingLogs = [...(nov30Base.readingLogs ?? [])];
  if (!anyReadingLogsExist && !nov30ReadingLogs.some((r) => r.id === "rd_nov30_great_exp")) {
    nov30ReadingLogs.push({
      id: "rd_nov30_great_exp",
      timeIso: "2026-11-30T16:39:19.462Z",
      bookId: "bk_1d0ffbb1",
      bookTitle: "Great Expectations",
      fromPage: 0,
      toPage: 70,
      pagesDelta: 70,
    });
  }

  const nov30Steps = Math.max(nov30Base.samsungSteps ?? 0, 18193);
  updatedDays["2026-11-30"] = {
    ...nov30Base,
    scaleWeightKg: nov30Base.scaleWeightKg ?? 114.8,
    bodyFatPct: nov30Base.bodyFatPct ?? 35.3,
    samsungSteps: nov30Steps,
    steps10kAwarded: Boolean(nov30Base.steps10kAwarded || nov30Steps >= 10000),
    steps15kAwarded: Boolean(nov30Base.steps15kAwarded || nov30Steps >= 15000),
    dinnerSkipped: true,
    survivalFloorCleared: true,
    readingFloorXpAwarded: Boolean(
      nov30Base.readingFloorXpAwarded || nov30ReadingLogs.length > 0
    ),
    foods: nov30Foods,
    workouts: nov30Workouts,
    readingLogs: nov30ReadingLogs,
  };

  // --- 2026-12-01: 113.3kg + 34.9% BF + 8,821 steps + Hebe's Dbl-Chicken Bowl & Shake ---
  const dec1Base = updatedDays["2026-12-01"] ?? createEmptyDay("2026-12-01");
  const dec1Foods = mergeMissingFoods(dec1Base.foods ?? [], [
    {
      id: "fd_dec1_dbl_chicken",
      timeIso: "2026-12-01T13:30:00+05:30",
      label: "Hebe's Dbl-Chicken Bowl",
      spot: "Hebe's Cafe, HSR Sec 3",
      kcal: 520,
      proteinG: 50,
      fatG: 22,
      multiplier: 1,
      slot: "lunch",
    },
    {
      id: "fd_dec1_shake",
      timeIso: "2026-12-01T13:45:00+05:30",
      label: "Banana Almond Shake",
      spot: "Hebe's",
      kcal: 320,
      proteinG: 10,
      fatG: 12,
      multiplier: 1,
      slot: "lunch",
    },
  ]);

  updatedDays["2026-12-01"] = {
    ...dec1Base,
    scaleWeightKg: dec1Base.scaleWeightKg ?? 113.3,
    bodyFatPct: dec1Base.bodyFatPct ?? 34.9,
    samsungSteps: Math.max(dec1Base.samsungSteps ?? 0, 8821),
    foods: dec1Foods,
  };

  // --- 2026-12-02: Lower A + 2,338 steps + OMAD + Snacks ---
  const dec2Base = updatedDays["2026-12-02"] ?? createEmptyDay("2026-12-02");
  const dec2Foods = mergeMissingFoods(dec2Base.foods ?? [], [
    {
      id: "fd_dec2_snacks",
      timeIso: "2026-12-02T12:11:44.140Z",
      label: "Snacks",
      spot: "My Saved Foods",
      kcal: 450,
      proteinG: 3,
      fatG: 22,
      multiplier: 1,
      slot: "lunch",
    },
  ]);

  let dec2Workouts = [...(dec2Base.workouts ?? [])];
  const hasDec2LowerA = dec2Workouts.some((w) => w.split === "lower_a");
  if (!hasDec2LowerA) {
    dec2Workouts.push({
      id: "wo_937884ab",
      timeIso: "2026-12-02T15:06:39.616Z",
      split: "lower_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 18,
      durationMin: 115,
      totalRestSec: 5168,
      avgRestSec: 161,
      tonnageKg: 11500,
      exercises: DEC2_EXERCISES,
      xpAwarded: 120,
    });
  } else {
    dec2Workouts = dec2Workouts.map((w) =>
      w.id === "wo_937884ab"
        ? {
            ...w,
            tonnageKg: w.tonnageKg ?? 11500,
            exercises: w.exercises?.length ? w.exercises : DEC2_EXERCISES,
          }
        : w
    );
  }

  updatedDays["2026-12-02"] = {
    ...dec2Base,
    samsungSteps: Math.max(dec2Base.samsungSteps ?? 0, 2338),
    dinnerSkipped: true,
    survivalFloorCleared: true,
    foods: dec2Foods,
    workouts: dec2Workouts,
  };

  // --- Merge all 12 verified Nov 30 & Dec 2 CG Gym lifts ---
  const seedExerciseLogs: Record<string, ExerciseProgress> = {
    cg_bench_heavy: {
      exerciseId: "cg_bench_heavy",
      lastWeightKg: 60,
      lastReps: 8,
      allSetsAtCap: true,
      bestWeightKg: 60,
      bestReps: 8,
      bestE1rm: 76,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    cg_cable_row: {
      exerciseId: "cg_cable_row",
      lastWeightKg: 72,
      lastReps: 15,
      allSetsAtCap: true,
      bestWeightKg: 72,
      bestReps: 15,
      bestE1rm: 108,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    cg_inc_db: {
      exerciseId: "cg_inc_db",
      lastWeightKg: 25,
      lastReps: 8,
      allSetsAtCap: false,
      bestWeightKg: 25,
      bestReps: 8,
      bestE1rm: 31.7,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    cg_lat_pd_wide: {
      exerciseId: "cg_lat_pd_wide",
      lastWeightKg: 54,
      lastReps: 9,
      allSetsAtCap: false,
      bestWeightKg: 54,
      bestReps: 9,
      bestE1rm: 70.2,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    swap_cg_lat_cable: {
      exerciseId: "swap_cg_lat_cable",
      lastWeightKg: 10,
      lastReps: 12,
      allSetsAtCap: false,
      bestWeightKg: 10,
      bestReps: 12,
      bestE1rm: 14,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    cg_inc_curl: {
      exerciseId: "cg_inc_curl",
      lastWeightKg: 7.5,
      lastReps: 10,
      allSetsAtCap: false,
      bestWeightKg: 7.5,
      bestReps: 10,
      bestE1rm: 10,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    cg_rope_tri: {
      exerciseId: "cg_rope_tri",
      lastWeightKg: 36,
      lastReps: 10,
      allSetsAtCap: false,
      bestWeightKg: 36,
      bestReps: 10,
      bestE1rm: 48,
      lastDate: "2026-11-30",
      sessionsCount: 1,
    },
    cg_leg_ext: {
      exerciseId: "cg_leg_ext",
      lastWeightKg: 55,
      lastReps: 15,
      allSetsAtCap: true,
      bestWeightKg: 55,
      bestReps: 15,
      bestE1rm: 82.5,
      lastDate: "2026-12-02",
      sessionsCount: 1,
    },
    cg_goblet_squat: {
      exerciseId: "cg_goblet_squat",
      lastWeightKg: 25,
      lastReps: 15,
      allSetsAtCap: true,
      bestWeightKg: 25,
      bestReps: 15,
      bestE1rm: 37.5,
      lastDate: "2026-12-02",
      sessionsCount: 1,
    },
    cg_bb_rdl: {
      exerciseId: "cg_bb_rdl",
      lastWeightKg: 60,
      lastReps: 15,
      allSetsAtCap: false,
      bestWeightKg: 60,
      bestReps: 15,
      bestE1rm: 90,
      lastDate: "2026-12-02",
      sessionsCount: 1,
    },
    cg_leg_press: {
      exerciseId: "cg_leg_press",
      lastWeightKg: 100,
      lastReps: 15,
      allSetsAtCap: true,
      bestWeightKg: 100,
      bestReps: 15,
      bestE1rm: 150,
      lastDate: "2026-12-02",
      sessionsCount: 1,
    },
    cg_cable_crunch: {
      exerciseId: "cg_cable_crunch",
      lastWeightKg: 66,
      lastReps: 12,
      allSetsAtCap: false,
      bestWeightKg: 66,
      bestReps: 12,
      bestE1rm: 92.4,
      lastDate: "2026-12-02",
      sessionsCount: 1,
    },
  };

  const mergedExerciseLogs: Record<string, ExerciseProgress> = {
    ...(state.exerciseLogs ?? {}),
  };
  for (const [exId, seedLog] of Object.entries(seedExerciseLogs)) {
    const cur = mergedExerciseLogs[exId];
    if (!cur || !cur.lastDate || cur.lastDate < seedLog.lastDate) {
      mergedExerciseLogs[exId] = seedLog;
    }
  }

  const benchBest =
    (state.benchBest?.e1rm ?? 0) < 76
      ? { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-11-30" }
      : state.benchBest;
  const totalPrs = Math.max(state.totalPrs ?? 0, 4);

  const books: BookItem[] = [...(state.books ?? [])];
  const hasGreatExpectations = books.some(
    (b) =>
      b.id === "bk_1d0ffbb1" ||
      b.title.trim().toLowerCase() === "great expectations"
  );
  if (!hasGreatExpectations) {
    books.push({
      id: "bk_1d0ffbb1",
      title: "Great Expectations",
      author: "Charles Dickens",
      currentPage: 70,
      totalPages: 443,
      status: "reading",
      startedAtIso: "2026-11-30T16:39:19.462Z",
    });
  }

  const savedFoods: SavedFoodItem[] = [...(state.savedFoods ?? [])];
  const seedSavedFoods: SavedFoodItem[] = [
    {
      id: "sf_27d10b9b",
      label: "Snacks",
      spot: "My Saved Foods",
      kcal: 450,
      proteinG: 3,
      defaultSlot: "lunch",
      createdAtIso: "2026-12-02T12:11:42.111Z",
    },
    {
      id: "sf_d9dd772d",
      label: "Banana Almond Shake",
      spot: "Hebe's",
      kcal: 320,
      proteinG: 10,
      defaultSlot: "lunch",
      createdAtIso: "2026-11-30T12:14:43.842Z",
    },
    {
      id: "sf_c2aac698",
      label: "Mega Sandwitch",
      spot: "Hebe's",
      kcal: 1000,
      proteinG: 60,
      defaultSlot: "lunch",
      createdAtIso: "2026-11-30T12:14:00.903Z",
    },
  ];
  for (const sf of seedSavedFoods) {
    const exists = savedFoods.some(
      (x) =>
        x.id === sf.id ||
        x.label.trim().toLowerCase() === sf.label.trim().toLowerCase()
    );
    if (!exists) {
      savedFoods.push(sf);
    }
  }

  const reconciled = reconcileWeightAndRecords({
    ...state,
    days: updatedDays,
  });
  const minXp = computeMinimumEarnedXpFromDays(updatedDays);
  const omadCount = Object.values(updatedDays).filter((d) =>
    Boolean(d?.dinnerSkipped)
  ).length;

  const nextEarnedXp = Math.max(state.earnedXp ?? 0, minXp);
  const seededLvl = levelFromMonarchXp((state.legacyXp ?? 0) + nextEarnedXp).level;
  const shouldSyncSeedAck =
    (state.lastAcknowledgedLevel ?? 1) <= 1 &&
    (state.lastAcknowledgedJob === "Awakened E-Rank Hunter" ||
      state.lastAcknowledgedJob === "Awakened Player");
  const seededIdentity = shouldSyncSeedAck
    ? computePlayerIdentity({
        ...state,
        ...reconciled,
        earnedXp: nextEarnedXp,
        days: updatedDays,
      })
    : null;

  return {
    ...state,
    ...reconciled,
    backfilledNov30Dec2History: true,
    bodyFatPct: state.bodyFatPct ?? 34.9,
    benchBest,
    totalPrs,
    exerciseLogs: mergedExerciseLogs,
    books,
    activeBookId: state.activeBookId ?? "bk_1d0ffbb1",
    savedFoods,
    lateNightsSaved: Math.max(state.lateNightsSaved ?? 0, omadCount),
    earnedXp: nextEarnedXp,
    ...(seededIdentity
      ? {
          lastAcknowledgedLevel: seededLvl,
          lastAcknowledgedJob: seededIdentity.jobClass,
        }
      : {}),
    days: updatedDays,
  };
}

/**
 * Recompute per-exercise PR/last records and benchBest purely from logged workout days.
 * Preserves bodyweight exercises with weightKg === 0 without discarding zero loads.
 */
export function recomputeExerciseRecordsFromDays(
  days: Record<string, DayRecord>,
  prevExerciseLogs?: Record<string, ExerciseProgress>
): {
  exerciseLogs: Record<string, ExerciseProgress>;
  benchBest: MonarchPersistedState["benchBest"];
} {
  const exerciseLogs: Record<string, ExerciseProgress> = {};
  let benchBest: MonarchPersistedState["benchBest"] = {
    weightKg: 0,
    reps: 0,
    e1rm: 0,
    updatedAt: EPOCH_START_DATE,
  };

  for (const dt of Object.keys(days ?? {}).sort()) {
    if (dt < EPOCH_START_DATE) continue;
    const day = days[dt];
    if (!day) continue;
    for (const wo of day.workouts ?? []) {
      const details: LoggedExerciseDetail[] =
        wo.exercises && wo.exercises.length > 0
          ? wo.exercises
          : wo.benchWeightKg && wo.benchReps && wo.benchWeightKg > 0 && wo.benchReps > 0
            ? [
                {
                  key: "cg_bench_heavy",
                  name: "Flat Barbell Bench Press",
                  muscleGroup: "Chest",
                  sets: [{ setNumber: 1, weightKg: wo.benchWeightKg, reps: wo.benchReps }],
                  bestE1rm: epley1Rm(wo.benchWeightKg, wo.benchReps),
                  tonnageKg: wo.benchWeightKg * wo.benchReps,
                },
              ]
            : [];

      for (const ex of details) {
        if (!ex.key) continue;
        const validSets = (ex.sets ?? []).filter((st) => st.reps > 0 && st.weightKg >= 0);
        const bestSet = validSets.reduce<{ weightKg: number; reps: number; score: number } | null>(
          (best, cur) => {
            const score = cur.weightKg > 0 ? epley1Rm(cur.weightKg, cur.reps) : cur.reps;
            if (!best || score >= best.score) {
              return { weightKg: cur.weightKg, reps: cur.reps, score };
            }
            return best;
          },
          null
        );
        const lastRaw = validSets[validSets.length - 1];
        const lastWeightKg = bestSet ? bestSet.weightKg : lastRaw?.weightKg ?? 0;
        const lastReps = bestSet ? bestSet.reps : lastRaw?.reps ?? 0;
        const entryE1rm =
          bestSet !== null
            ? bestSet.score
            : typeof ex.bestE1rm === "number" && ex.bestE1rm > 0
              ? ex.bestE1rm
              : 0;
        if (lastReps <= 0 && entryE1rm <= 0) continue;

        const prev = exerciseLogs[ex.key];
        const prevBest = prev?.bestE1rm ?? -1;
        const needsSpotter =
          ex.key === "cg_bench_heavy" &&
          lastWeightKg > 0 &&
          (lastWeightKg >= 80 ||
            (benchBest.e1rm > 0 && lastWeightKg >= benchBest.e1rm * 0.85));
        const spotterOk = !needsSpotter || wo.spotterConfirmed === true;
        const beatBest = spotterOk && (!prev || entryE1rm >= prevBest);
        const prevCap =
          prevExerciseLogs?.[ex.key]?.lastDate === dt
            ? prevExerciseLogs[ex.key]?.allSetsAtCap
            : undefined;
        const nextSpotterConfirmed =
          ex.key === "cg_bench_heavy"
            ? spotterOk
              ? true
              : prev?.spotterConfirmed ?? false
            : prev?.spotterConfirmed;

        exerciseLogs[ex.key] = {
          exerciseId: ex.key,
          lastWeightKg,
          lastReps,
          allSetsAtCap: prevCap ?? prev?.allSetsAtCap,
          bestWeightKg: beatBest ? lastWeightKg : prev?.bestWeightKg ?? 0,
          bestReps: beatBest ? lastReps : prev?.bestReps ?? 0,
          bestE1rm: beatBest ? entryE1rm : prev?.bestE1rm ?? 0,
          spotterConfirmed: nextSpotterConfirmed,
          lastDate: dt,
          sessionsCount: (prev?.sessionsCount ?? 0) + 1,
        };

        if (
          ex.key === "cg_bench_heavy" &&
          lastWeightKg > 0 &&
          isReliableBenchPrSet(lastReps) &&
          spotterOk &&
          entryE1rm > benchBest.e1rm
        ) {
          benchBest = {
            weightKg: lastWeightKg,
            reps: lastReps,
            e1rm: entryE1rm,
            updatedAt: dt,
          };
        }
      }
    }
  }

  return { exerciseLogs, benchBest };
}

/**
 * Reconcile daily quest sweep validity, streaks, gold debt, and bumped revision on a date mutation.
 */
export function reconcileDailySweepAndStreaks(
  days: Record<string, DayRecord>,
  state: MonarchPersistedState,
  dateKey: string,
  nextEarnedXp: number
): {
  days: Record<string, DayRecord>;
  earnedXp: number;
  goldDebt: number;
  bestActiveStreak: number;
  bestFastingStreak: number;
  bestCombo: number;
  lateNightsSaved: number;
} {
  const nextDays = { ...days };
  const target = nextDays[dateKey];
  let adjustedXp = nextEarnedXp;

  if (target) {
    let workingDay = target;
    if (
      (workingDay.dinnerSkipped || workingDay.flexWindowSealed) &&
      !isOmadWindowAdhered(workingDay, state.kcalTarget)
    ) {
      const sealRevoke =
        workingDay.xpLedger?.omadEarlySealXp ??
        (workingDay.earlySealXpAwarded ? 30 : 0);
      adjustedXp = Math.max(0, adjustedXp - sealRevoke);
      workingDay = {
        ...workingDay,
        dinnerSkipped: false,
        omadSealedAtIso: undefined,
        flexWindowSealed: false,
        flexSealedAtIso: undefined,
        earlySealXpAwarded: false,
        xpLedger: workingDay.xpLedger
          ? { ...workingDay.xpLedger, omadEarlySealXp: 0 }
          : undefined,
      };
    }

    const totals = getDailyTotals(workingDay, state.kcalTarget, state.proteinTargetG);
    const dailyQuestOk = computeDailyQuestStatus(
      workingDay,
      totals,
      state.readingMinPages || 5,
      state.stepTarget || 12000
    ).allDone;
    if (workingDay.dailyQuestSweepXpAwarded && !dailyQuestOk) {
      const sweepXp = workingDay.xpLedger?.dailyQuestSweepXp ?? 50;
      adjustedXp = Math.max(0, adjustedXp - sweepXp);
      workingDay = {
        ...workingDay,
        dailyQuestSweepXpAwarded: false,
        xpLedger: workingDay.xpLedger ? { ...workingDay.xpLedger, dailyQuestSweepXp: 0 } : undefined,
      };
    }
    nextDays[dateKey] = bumpDayRevision(workingDay);
  }

  const daysWithTrialCheck = Object.keys(nextDays).some(
    (dk) => (nextDays[dk]?.ironTrialSurgesClaimed?.length ?? 0) > 0
  );
  if (daysWithTrialCheck) {
    const recomputedRecs = recomputeExerciseRecordsFromDays(nextDays, state.exerciseLogs);
    const trialsNow = computeIronTrials(
      {
        ...state,
        days: nextDays,
        benchBest: recomputedRecs.benchBest,
        exerciseLogs: recomputedRecs.exerciseLogs,
      },
      dateKey
    );
    for (const dk of Object.keys(nextDays)) {
      const dayItem = nextDays[dk];
      const prevClaimed = dayItem?.ironTrialSurgesClaimed ?? [];
      if (prevClaimed.length === 0) continue;
      const keptByTrial: Record<string, number> = {};
      const keptClaimed = prevClaimed.filter((tok) => {
        const matchedTrial = trialsNow.find(
          (t) => tok === t.id || tok.startsWith(`${t.id}_`) || tok.startsWith(`${t.id}:`)
        );
        if (!matchedTrial) return true;
        const clearedWaves = matchedTrial.waves.filter((w) => w.cleared).length;
        const waveMatch = /(?:_w|:w|:)(\d+)$/i.exec(tok);
        if (waveMatch) {
          const waveIdx = Number(waveMatch[1]);
          if (waveIdx >= 1 && waveIdx <= matchedTrial.waves.length) {
            return Boolean(matchedTrial.waves[waveIdx - 1]?.cleared);
          }
          const byTarget = matchedTrial.waves.find((w) => w.targetKg === waveIdx);
          if (byTarget) return byTarget.cleared;
        }
        const curCount = keptByTrial[matchedTrial.id] ?? 0;
        if (curCount < clearedWaves) {
          keptByTrial[matchedTrial.id] = curCount + 1;
          return true;
        }
        return false;
      });
      if (keptClaimed.length < prevClaimed.length) {
        const prevTrialXp = dayItem.xpLedger?.ironTrialXp ?? 0;
        const revokedCount = prevClaimed.length - keptClaimed.length;
        const unitXp =
          prevClaimed.length > 0 && prevTrialXp > 0
            ? prevTrialXp / prevClaimed.length
            : 50;
        const revokeXp = Math.round(unitXp * revokedCount);
        adjustedXp = Math.max(0, adjustedXp - revokeXp);
        nextDays[dk] = bumpDayRevision({
          ...dayItem,
          ironTrialSurgesClaimed: keptClaimed,
          xpLedger: {
            ...(dayItem.xpLedger ?? {}),
            ironTrialXp: Math.max(0, prevTrialXp - revokeXp),
          },
        });
      }
    }
  }

  const minXp = computeMinimumEarnedXpFromDays(nextDays);
  const clampedXp = Math.max(minXp, adjustedXp);
  const bestHist = computeBestHistoricalStreaks(nextDays);
  const omadCount = Object.values(nextDays).filter((d) =>
    Boolean(d?.dinnerSkipped || d?.flexWindowSealed)
  ).length;
  const candidateIdentity = computePlayerIdentity({
    ...state,
    days: nextDays,
    earnedXp: clampedXp,
    goldDebt: 0,
  });
  const nextGoldDebt = Math.max(
    0,
    (state.goldSpent ?? 0) - candidateIdentity.totalGoldEarned
  );

  return {
    days: nextDays,
    earnedXp: clampedXp,
    goldDebt: nextGoldDebt,
    bestActiveStreak: bestHist.bestActiveStreak,
    bestFastingStreak: bestHist.bestFastingStreak,
    bestCombo: bestHist.bestCombo,
    lateNightsSaved: omadCount,
  };
}

/**
 * Idempotent v3.6.4 -> v4.0 migration:
 * - Backfills normalized exerciseDetails onto Nov 30 (wo_94290b99) & Dec 2 (wo_937884ab) before recompute
 * - Strips removed "tank" shadow & removes legacy theme passes
 * - Clamps kcalTarget >= 1650 (MIN_TARGET_KCAL)
 * - Resets synthetic 50x15=75 benchBest only when zero epoch bench logs exist (keeping 60x8=76)
 * - Migrates XP curve proportionally once via xpCurveMigratedV4 into legacyXp
 */
export function migrateV364ToV40(state: MonarchPersistedState): MonarchPersistedState {
  const days: Record<string, DayRecord> = { ...(state.days ?? {}) };
  let didTouchNovDec = false;

  const nov30 = days["2026-11-30"];
  if (nov30?.workouts?.some((w) => w.id === "wo_94290b99" && !w.exercises?.length)) {
    didTouchNovDec = true;
    days["2026-11-30"] = {
      ...nov30,
      workouts: nov30.workouts.map((w) =>
        w.id === "wo_94290b99" && !w.exercises?.length ? { ...w, exercises: NOV30_EXERCISES } : w
      ),
    };
  }
  const dec2 = days["2026-12-02"];
  if (dec2?.workouts?.some((w) => w.id === "wo_937884ab" && !w.exercises?.length)) {
    didTouchNovDec = true;
    days["2026-12-02"] = {
      ...dec2,
      workouts: dec2.workouts.map((w) =>
        w.id === "wo_937884ab" && !w.exercises?.length ? { ...w, exercises: DEC2_EXERCISES } : w
      ),
    };
  }

  const sanitizedShadows = Array.from(
    new Set(
      (state.extractedShadowIds ?? ["igris"]).filter(
        (id) => id !== "tank"
      )
    )
  );
  if (sanitizedShadows.length === 0) {
    sanitizedShadows.push("igris");
  }

  const rawGrades = { ...(state.shadowGrades ?? {}) } as Record<string, ShadowGrade>;
  delete rawGrades.tank;
  const shadowGrades: Partial<Record<ShadowId, ShadowGrade>> = {
    igris: 1,
    ...(rawGrades as Partial<Record<ShadowId, ShadowGrade>>),
  };

  const nextExerciseLogs = { ...(state.exerciseLogs ?? {}) };
  let nextBenchBest = state.benchBest ?? {
    weightKg: 0,
    reps: 0,
    e1rm: 0,
    updatedAt: EPOCH_START_DATE,
  };

  if (didTouchNovDec || !state.v4LedgerMigrated) {
    const recomputed = recomputeExerciseRecordsFromDays(days, nextExerciseLogs);
    if (Object.keys(recomputed.exerciseLogs).length > 0) {
      for (const [k, rec] of Object.entries(recomputed.exerciseLogs)) {
        const existing = nextExerciseLogs[k];
        if (!existing) {
          nextExerciseLogs[k] = rec;
        } else {
          nextExerciseLogs[k] = {
            ...existing,
            bestWeightKg:
              rec.bestE1rm >= existing.bestE1rm ? rec.bestWeightKg : existing.bestWeightKg,
            bestReps: rec.bestE1rm >= existing.bestE1rm ? rec.bestReps : existing.bestReps,
            bestE1rm: Math.max(existing.bestE1rm, rec.bestE1rm),
            sessionsCount: Math.max(existing.sessionsCount ?? 0, rec.sessionsCount),
            lastDate: existing.lastDate > rec.lastDate ? existing.lastDate : rec.lastDate,
          };
        }
      }
    }
    if (recomputed.benchBest.e1rm > 0) {
      if (
        nextBenchBest.e1rm === 0 ||
        recomputed.benchBest.e1rm >= nextBenchBest.e1rm ||
        (nextBenchBest.weightKg === 50 && nextBenchBest.reps === 15 && nextBenchBest.e1rm === 75)
      ) {
        nextBenchBest = recomputed.benchBest;
      }
    }
  }

  const hasEpochBenchSessions =
    Object.values(days).some((d) =>
      (d?.workouts ?? []).some(
        (w) =>
          (w.benchWeightKg && w.benchWeightKg > 0) ||
          (w.exercises ?? []).some((e) => e.key === "cg_bench_heavy")
      )
    ) || (nextExerciseLogs.cg_bench_heavy?.sessionsCount ?? 0) > 0;

  if (
    !hasEpochBenchSessions &&
    nextBenchBest.weightKg === 50 &&
    nextBenchBest.reps === 15 &&
    nextBenchBest.e1rm === 75
  ) {
    nextBenchBest = {
      weightKg: 0,
      reps: 0,
      e1rm: 0,
      updatedAt: EPOCH_START_DATE,
    };
  }

  let nextLegacyXp = state.legacyXp ?? 0;
  let xpCurveMigratedV4 = state.xpCurveMigratedV4 === true;
  if (!xpCurveMigratedV4) {
    const oldTotalXp = Math.max(0, (state.legacyXp ?? 0) + (state.earnedXp ?? 0));
    const delta = oldTotalXp > 0 ? computeV4LevelMigrationDelta(oldTotalXp) : 0;
    nextLegacyXp = Math.max(0, nextLegacyXp + delta);
    xpCurveMigratedV4 = true;
  }

  const clampedKcalTarget = Math.max(MIN_TARGET_KCAL, state.kcalTarget || 1800);

  if (
    state.v4LedgerMigrated &&
    xpCurveMigratedV4 &&
    !didTouchNovDec &&
    clampedKcalTarget === state.kcalTarget &&
    sanitizedShadows.length === (state.extractedShadowIds?.length ?? 0)
  ) {
    return state;
  }

  return {
    ...state,
    days,
    v4LedgerMigrated: true,
    xpCurveMigratedV4,
    legacyXp: nextLegacyXp,
    kcalTarget: clampedKcalTarget,
    extractedShadowIds: sanitizedShadows,
    shadowGrades,
    exerciseLogs: nextExerciseLogs,
    benchBest: nextBenchBest,
    amnestyBlocks: state.amnestyBlocks ?? 2,
    breathGuard: state.breathGuard ?? { active: false },
    goldDebt: state.goldDebt ?? 0,
    syncedDateKeys: state.syncedDateKeys ?? [],
    pushedRevisionByDate: state.pushedRevisionByDate ?? {},
  };
}

export function applyShadowStateReset(state: MonarchPersistedState): MonarchPersistedState {
  if (state.shadowStateResetV1) {
    return state;
  }

  const bestHist = computeBestHistoricalStreaks(state.days ?? {});
  return {
    ...state,
    shadowStateResetV1: true,
    lowMana: false,
    gateRank: state.gateRank === "low_mana_rir2" ? "regular" : state.gateRank,
    debloatMode: false,
    swappedExercises: {},
    lastDeloadDate: null,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
    bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, bestHist.bestFastingStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
  };
}

function reconcileWeightAndRecords(
  state: Pick<MonarchPersistedState, "days" | "bestWeightEma" | "slainBossIds" | "bestActiveStreak" | "bestFastingStreak" | "bestCombo" | "rawWeight" | "weightEma">
) {
  const trend = recomputeWeightTrend(
    state.days,
    EPOCH_BASELINE_KG,
    state.rawWeight || EPOCH_BASELINE_KG,
    DEFAULT_EMA_ALPHA
  );
  const hasAnyWeighIn = Object.values(state.days).some(
    (d) => typeof d.scaleWeightKg === "number" && d.scaleWeightKg >= 40
  );
  const weightEma = hasAnyWeighIn ? trend.latestEmaKg : state.weightEma;
  const rawWeight = hasAnyWeighIn ? trend.latestRawKg : state.rawWeight;
  const bestWeightEma = Math.min(state.bestWeightEma || weightEma, trend.bestEmaKg, weightEma);
  const slainBossIds = syncBossSlainIds(state.slainBossIds ?? [], weightEma);
  const bestHist = computeBestHistoricalStreaks(state.days);

  return {
    weightEma,
    rawWeight,
    bestWeightEma,
    slainBossIds,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
    bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, bestHist.bestFastingStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
  };
}

const MIDNIGHT_ROLLOVER_WINDOW_MS = 12 * 3600 * 1000;

export function hasActiveSessionProgress(
  session: ActiveWorkoutSession | null | undefined
): boolean {
  if (!session) return false;
  return (
    Object.values(session.completedSets ?? {}).some((arr) => arr.some(Boolean)) ||
    (session.bonusExercises ?? []).some((b) => b.sets.some((s) => s.done))
  );
}

export function isActiveSessionAliveForDate(
  session: ActiveWorkoutSession | null | undefined,
  todayKey: string,
  nowMs: number = Date.now()
): boolean {
  if (!session) return false;
  if (session.date === todayKey) return true;
  if (!hasActiveSessionProgress(session)) return false;
  if (typeof session.startedAtMs !== "number") return false;
  const elapsed = nowMs - session.startedAtMs;
  return elapsed >= 0 && elapsed < MIDNIGHT_ROLLOVER_WINDOW_MS;
}

function getOrCreateActiveSession(
  s: MonarchPersistedState,
  key: string,
  overrides?: Partial<Pick<ActiveWorkoutSession, "split" | "arena" | "gateRank">>
): ActiveWorkoutSession {
  const current = s.activeSession;
  if (
    current &&
    isActiveSessionAliveForDate(current, key) &&
    (!overrides?.split || current.split === overrides.split) &&
    (!overrides?.arena || current.arena === overrides.arena) &&
    (!overrides?.gateRank || current.gateRank === overrides.gateRank)
  ) {
    return {
      ...current,
      startedAtMs: current.startedAtMs ?? Date.now(),
      pausedAtMs: current.pausedAtMs ?? null,
      totalPausedMs: current.totalPausedMs ?? 0,
      lastSetIdx: current.lastSetIdx ?? null,
      completedWarmupDrillIds: current.completedWarmupDrillIds ?? [],
      completedWarmupSetKeys: current.completedWarmupSetKeys ?? [],
      restDurationsSec: current.restDurationsSec ?? [],
      restAfterSetSec: current.restAfterSetSec ?? {},
      extraSetsByEx: current.extraSetsByEx ?? {},
      bonusExercises: current.bonusExercises ?? [],
    };
  }
  return {
    date: key,
    split: overrides?.split ?? s.split,
    arena: overrides?.arena ?? s.arena,
    gateRank: overrides?.gateRank ?? s.gateRank,
    completedSets: {},
    extraSetsByEx: {},
    bonusExercises: [],
    draftLoads: {},
    setLogs: {},
    benchWeight: s.benchBest.weightKg || 60,
    benchReps: 8,
    startedAtMs: Date.now(),
    pausedAtMs: null,
    totalPausedMs: 0,
    lastSetAtMs: null,
    activeRestTargetSec: null,
    lastExerciseId: null,
    lastSetIdx: null,
    completedWarmupDrillIds: [],
    completedWarmupSetKeys: [],
    restDurationsSec: [],
    restAfterSetSec: {},
  };
}

function recordCompletedRest(
  prev: ActiveWorkoutSession,
  nowMs: number
): {
  restDurationsSec: number[];
  restAfterSetSec: Record<string, Record<number, number>>;
} {
  const existingList = prev.restDurationsSec ?? [];
  const existingMap = prev.restAfterSetSec ?? {};
  if (!prev.lastSetAtMs) {
    return { restDurationsSec: existingList, restAfterSetSec: existingMap };
  }
  const effectiveNow = prev.pausedAtMs ?? nowMs;
  const elapsedSec = Math.round((effectiveNow - prev.lastSetAtMs) / 1000);
  if (elapsedSec < 5 || elapsedSec > 900) {
    return { restDurationsSec: existingList, restAfterSetSec: existingMap };
  }
  const nextList = [...existingList, elapsedSec];
  if (prev.lastExerciseId && prev.lastSetIdx !== null && prev.lastSetIdx !== undefined) {
    const prevExMap = existingMap[prev.lastExerciseId] ?? {};
    return {
      restDurationsSec: nextList,
      restAfterSetSec: {
        ...existingMap,
        [prev.lastExerciseId]: {
          ...prevExMap,
          [prev.lastSetIdx]: elapsedSec,
        },
      },
    };
  }
  return { restDurationsSec: nextList, restAfterSetSec: existingMap };
}

export const useMonarchStore = create<MonarchStore>()(
  persist(
    (set, get) => ({
      ...INITIAL_PERSISTED_STATE,
      hasHydrated: false,
      lastSyncError: null,

      setHasHydrated: (v) => set({ hasHydrated: v }),

      applyCleanEpochIfNeeded: () =>
        set((s) => applyNov30CleanStart(s)),

      applyMigrationsIfNeeded: () =>
        set((s) => {
          const migrated = migrateV364ToV40(
            applyShadowStateReset(
              applyNov30Dec2HistoryBackfill(
                applyDec2BadmintonBackfill(applyDec1BbqBackfill(applyNov30CleanStart(s)))
              )
            )
          );
          const minXp = computeMinimumEarnedXpFromDays(migrated.days);
          const nextEarnedXp = Math.max(migrated.earnedXp, minXp);
          const bestHist = computeBestHistoricalStreaks(migrated.days);
          const bestActiveStreak = Math.max(
            migrated.bestActiveStreak ?? 0,
            bestHist.bestActiveStreak
          );
          const bestFastingStreak = Math.max(
            migrated.bestFastingStreak ?? 0,
            bestHist.bestFastingStreak
          );
          const bestCombo = Math.max(migrated.bestCombo ?? 0, bestHist.bestCombo);
          const needAckFix =
            migrated.lastAcknowledgedJob === "Awakened E-Rank Hunter";
          const nextAck = needAckFix
            ? (() => {
                const lvl = levelFromMonarchXp(
                  (migrated.legacyXp ?? 0) + nextEarnedXp
                ).level;
                const id = computePlayerIdentity({
                  ...migrated,
                  earnedXp: nextEarnedXp,
                });
                return {
                  lastAcknowledgedLevel: lvl,
                  lastAcknowledgedJob: id.jobClass,
                };
              })()
            : null;
          if (
            nextEarnedXp === migrated.earnedXp &&
            bestActiveStreak === migrated.bestActiveStreak &&
            bestFastingStreak === migrated.bestFastingStreak &&
            bestCombo === migrated.bestCombo &&
            !nextAck
          ) {
            return migrated;
          }
          return {
            ...migrated,
            earnedXp: nextEarnedXp,
            bestActiveStreak,
            bestFastingStreak,
            bestCombo,
            ...(nextAck ?? {}),
          };
        }),

      dismissCoachBanner: () =>
        set((s) => ({
          dismissedBannerText: s.coachBanner || s.dismissedBannerText || "",
          coachBanner: "",
        })),

      setContext: (context) =>
        set((s) => ({
          context,
          arena:
            context === "travel"
              ? "nomad_hotel"
              : s.arena === "nomad_hotel"
                ? CONTEXTS[context].defaultArena
                : s.arena,
        })),

      maybeAutoDetectContext: () => {
        const key = getTodayKey();
        const s = get();
        s.syncWeeklySplitReset();
        if (s.lastAutoContextDate === key) return;
        const detected = autoDetectContext();
        set({
          context: detected,
          lastAutoContextDate: key,
          arena:
            detected === "travel"
              ? "nomad_hotel"
              : s.arena === "nomad_hotel"
                ? CONTEXTS[detected].defaultArena
                : s.arena,
        });
      },

      syncWeeklySplitReset: (now = new Date()) => {
        const weekKey = getMondayKey(now);
        const s = get();
        if (s.lastSplitResetWeekKey === weekKey) {
          return { reset: false, weekKey };
        }
        const weekly = computeWeeklyTraining(s.days, now);
        const sessionInProgress = hasActiveSessionProgress(s.activeSession);
        if (weekly.totalSessionsThisWeek === 0 && !sessionInProgress) {
          const didChangeSplit = s.split !== "upper_a";
          set({
            split: "upper_a",
            lastSplitResetWeekKey: weekKey,
            ...(s.activeSession && s.activeSession.date !== getTodayKey(now)
              ? { activeSession: null }
              : {}),
          });
          return { reset: didChangeSplit, weekKey };
        }
        set({ lastSplitResetWeekKey: weekKey });
        return { reset: false, weekKey };
      },

      setSplit: (split) => set({ split }),

      setArena: (arena) => set({ arena }),

      setGateRank: (gateRank) =>
        set({
          gateRank,
          lowMana: gateRank === "low_mana_rir2",
        }),

      setMesocycleBlock: (mesocycleBlock) => set({ mesocycleBlock }),

      toggleLowMana: () =>
        set((s) => {
          const nextLow = !s.lowMana;
          return {
            lowMana: nextLow,
            gateRank: nextLow ? "low_mana_rir2" : "regular",
          };
        }),

      toggleDebloat: () => set((s) => ({ debloatMode: !s.debloatMode })),

      toggleExerciseSwap: (exerciseId) =>
        set((s) => ({
          swappedExercises: {
            ...s.swappedExercises,
            [exerciseId]: !s.swappedExercises[exerciseId],
          },
        })),

      setExerciseNote: (progKey, note) =>
        set((s) => {
          const trimmed = note.trim();
          const prev = s.exerciseNotes ?? {};
          if (!trimmed) {
            if (!(progKey in prev)) return {};
            const next = { ...prev };
            delete next[progKey];
            return { exerciseNotes: next };
          }
          return {
            exerciseNotes: {
              ...prev,
              [progKey]: trimmed,
            },
          };
        }),

      syncActiveSession: (patch) => {
        const key = getTodayKey();
        const s = get();
        const base = patch.reset
          ? getOrCreateActiveSession({ ...s, activeSession: null }, key)
          : getOrCreateActiveSession(s, key);
        const { reset, ...rest } = patch;
        void reset;
        set({
          activeSession: {
            ...base,
            ...rest,
            date: patch.reset ? key : base.date,
          },
        });
      },

      setActiveDraftLoad: (exKey, weightKg, reps) => {
        const key = getTodayKey();
        const s = get();
        const base = getOrCreateActiveSession(s, key);
        const cleanWeight = Math.round(Math.max(0, weightKg) * 10) / 10;
        const cleanReps = Math.max(1, Math.round(reps));
        const isBenchKey = exKey === "cg_bench_heavy" || exKey === "cg_bench";
        set({
          activeSession: {
            ...base,
            benchWeight: isBenchKey ? cleanWeight : base.benchWeight,
            benchReps: isBenchKey ? cleanReps : base.benchReps,
            draftLoads: {
              ...(base.draftLoads ?? {}),
              [exKey]: { weightKg: cleanWeight, reps: cleanReps },
            },
          },
        });
      },

      setActiveSetLog: (exKey, setIdx, totalSetsForEx, weightKg, reps, opts) => {
        const key = getTodayKey();
        const s = get();
        const base = getOrCreateActiveSession(s, key);

        const cleanWeight = Math.round(Math.max(0, weightKg) * 10) / 10;
        const cleanReps = Math.max(1, Math.round(reps));
        const existingLogs = base.setLogs?.[exKey] ?? [];
        const fallbackLoad = base.draftLoads?.[exKey] ?? { weightKg: cleanWeight, reps: cleanReps };
        const padded: ActiveSetDraft[] = Array.from({ length: totalSetsForEx }, (_, i) =>
          existingLogs[i]
            ? { ...existingLogs[i] }
            : { weightKg: fallbackLoad.weightKg, reps: fallbackLoad.reps, done: false }
        );
        const prevTargetSet = padded[setIdx];
        const repsChanged = prevTargetSet.reps !== cleanReps;
        padded[setIdx] = {
          ...prevTargetSet,
          weightKg: cleanWeight,
          reps: cleanReps,
          ...(setIdx > 0 && repsChanged ? { repsCustomized: true } : {}),
        };

        // Cascade Set 1 weight/reps to unedited uncompleted later sets, or cascade weightKg to all unchecked Sets 2..N
        if (setIdx === 0) {
          const exCompleted = opts?.exId ? (base.completedSets?.[opts.exId] ?? []) : [];
          for (let i = 1; i < padded.length; i++) {
            const isChecked = opts?.exId ? Boolean(exCompleted[i]) : Boolean(padded[i].done);
            if (opts?.cascadeUnchecked && opts?.exId) {
              if (!isChecked) {
                padded[i] = {
                  ...padded[i],
                  weightKg: cleanWeight,
                  ...(repsChanged && !padded[i].repsCustomized ? { reps: cleanReps } : {}),
                };
              }
            } else if (!existingLogs[i] && !isChecked) {
              padded[i] = { ...padded[i], weightKg: cleanWeight, reps: cleanReps };
            }
          }
        }

        const isBenchKey = exKey === "cg_bench_heavy" || exKey === "cg_bench";
        set({
          activeSession: {
            ...base,
            benchWeight: isBenchKey ? cleanWeight : base.benchWeight,
            benchReps: isBenchKey ? cleanReps : base.benchReps,
            draftLoads: {
              ...(base.draftLoads ?? {}),
              [exKey]: { weightKg: cleanWeight, reps: cleanReps },
            },
            setLogs: {
              ...(base.setLogs ?? {}),
              [exKey]: padded,
            },
          },
        });
      },

      adjustActiveExerciseSets: (exId, progKey, baseSets, delta, defaultWeightKg, defaultReps) => {
        const key = getTodayKey();
        const s = get();
        const base = getOrCreateActiveSession(s, key);
        const curExtra = base.extraSetsByEx?.[exId] ?? 0;
        const curTotal = Math.max(1, Math.min(6, baseSets + curExtra));
        const targetTotal = Math.max(1, Math.min(6, curTotal + delta));
        const nextExtra = targetTotal - baseSets;

        const nextExtraMap = { ...(base.extraSetsByEx ?? {}) };
        if (nextExtra === 0) {
          delete nextExtraMap[exId];
        } else {
          nextExtraMap[exId] = nextExtra;
        }

        const prevSetLogs = base.setLogs?.[progKey] ?? [];
        const fallbackLoad = base.draftLoads?.[progKey] ?? {
          weightKg: Math.round(Math.max(0, defaultWeightKg) * 10) / 10,
          reps: Math.max(1, Math.round(defaultReps)),
        };
        const lastKnown = prevSetLogs[prevSetLogs.length - 1] ?? fallbackLoad;
        const resizedSetLogs: ActiveSetDraft[] = Array.from({ length: targetTotal }, (_, i) =>
          prevSetLogs[i]
            ? { ...prevSetLogs[i] }
            : { weightKg: lastKnown.weightKg, reps: lastKnown.reps, done: false }
        );

        const prevDone = base.completedSets?.[exId] ?? [];
        const resizedDone = Array.from({ length: targetTotal }, (_, i) => Boolean(prevDone[i]));

        set({
          activeSession: {
            ...base,
            extraSetsByEx: nextExtraMap,
            completedSets: {
              ...base.completedSets,
              [exId]: resizedDone,
            },
            setLogs: {
              ...(base.setLogs ?? {}),
              [progKey]: resizedSetLogs,
            },
          },
        });
      },

      addBonusExercise: (input) => {
        const key = getTodayKey();
        const s = get();
        const base = getOrCreateActiveSession(s, key);
        const count = Math.max(1, Math.min(6, Math.round(input.sets || 1)));
        const cleanWeight = Math.round(Math.max(0, input.weightKg) * 10) / 10;
        const cleanReps = Math.max(1, Math.round(input.reps || 1));
        const id = makeId("bonus");
        const bonus: BonusExerciseDraft = {
          id,
          name: input.name.trim() || "Bonus Lift",
          muscleGroup: input.muscleGroup.trim() || "Chest",
          sets: Array.from({ length: count }, () => ({
            weightKg: cleanWeight,
            reps: cleanReps,
            done: false,
          })),
        };
        set({
          activeSession: {
            ...base,
            bonusExercises: [...(base.bonusExercises ?? []), bonus],
          },
        });
        return id;
      },

      updateBonusExerciseSet: (bonusId, setIdx, patch) => {
        const key = getTodayKey();
        const s = get();
        const prev = s.activeSession;
        if (!prev || !isActiveSessionAliveForDate(prev, key)) return { turnedOn: false };
        const list = prev.bonusExercises ?? [];
        const bIdx = list.findIndex((b) => b.id === bonusId);
        if (bIdx === -1) return { turnedOn: false };
        const bonus = list[bIdx];
        if (setIdx < 0 || setIdx >= bonus.sets.length) return { turnedOn: false };

        const prevSet = bonus.sets[setIdx];
        const nextSet: ActiveSetDraft = {
          weightKg:
            patch.weightKg !== undefined
              ? Math.round(Math.max(0, patch.weightKg) * 10) / 10
              : prevSet.weightKg,
          reps:
            patch.reps !== undefined
              ? Math.max(1, Math.round(patch.reps))
              : prevSet.reps,
          done: patch.done !== undefined ? Boolean(patch.done) : prevSet.done,
        };
        const turnedOn = !prevSet.done && nextSet.done;

        const nextSets = [...bonus.sets];
        nextSets[setIdx] = nextSet;
        const nextList = [...list];
        nextList[bIdx] = { ...bonus, sets: nextSets };

        if (!turnedOn) {
          set({
            activeSession: {
              ...prev,
              bonusExercises: nextList,
            },
          });
          return { turnedOn: false };
        }

        const now = Date.now();
        const recorded = recordCompletedRest(prev, now);
        const unpauseDelta = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
        set({
          activeSession: {
            ...prev,
            pausedAtMs: null,
            totalPausedMs: (prev.totalPausedMs ?? 0) + unpauseDelta,
            bonusExercises: nextList,
            lastSetAtMs: now,
            activeRestTargetSec: 90,
            lastExerciseId: bonusId,
            lastSetIdx: setIdx,
            restDurationsSec: recorded.restDurationsSec,
            restAfterSetSec: recorded.restAfterSetSec,
          },
        });
        return { turnedOn: true };
      },

      removeBonusExercise: (bonusId) => {
        const s = get();
        if (!s.activeSession) return;
        set({
          activeSession: {
            ...s.activeSession,
            bonusExercises: (s.activeSession.bonusExercises ?? []).filter(
              (b) => b.id !== bonusId
            ),
          },
        });
      },

      toggleActiveSet: ({ split, arena, gateRank, exId, setIdx, totalSetsForEx, restSec }) => {
        const key = getTodayKey();
        const s = get();
        const prev = getOrCreateActiveSession(s, key, { split, arena, gateRank });

        const existingArr = prev.completedSets[exId] ?? [];
        const padded = Array.from({ length: totalSetsForEx }, (_, i) =>
          Boolean(existingArr[i])
        );
        const turnedOn = !padded[setIdx];
        padded[setIdx] = turnedOn;
        const now = Date.now();
        const recorded = turnedOn
          ? recordCompletedRest(prev, now)
          : {
              restDurationsSec: prev.restDurationsSec ?? [],
              restAfterSetSec: prev.restAfterSetSec ?? {},
            };
        const unpauseDelta =
          turnedOn && prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;

        set({
          activeSession: {
            ...prev,
            pausedAtMs: turnedOn ? null : prev.pausedAtMs,
            totalPausedMs: (prev.totalPausedMs ?? 0) + unpauseDelta,
            completedSets: {
              ...prev.completedSets,
              [exId]: padded,
            },
            lastSetAtMs: turnedOn ? now : prev.lastSetAtMs,
            activeRestTargetSec: turnedOn ? (restSec ?? 90) : prev.activeRestTargetSec,
            lastExerciseId: turnedOn ? exId : prev.lastExerciseId,
            lastSetIdx: turnedOn ? setIdx : prev.lastSetIdx,
            restDurationsSec: recorded.restDurationsSec,
            restAfterSetSec: recorded.restAfterSetSec,
          },
        });
        return { turnedOn };
      },

      toggleWarmupDrill: (drillId) => {
        const key = getTodayKey();
        const base = getOrCreateActiveSession(get(), key);
        const cur = base.completedWarmupDrillIds ?? [];
        const next = cur.includes(drillId)
          ? cur.filter((id) => id !== drillId)
          : [...cur, drillId];
        set({
          activeSession: {
            ...base,
            completedWarmupDrillIds: next,
          },
        });
      },

      toggleWarmupSet: (exId, warmupId, restSec) => {
        const key = getTodayKey();
        const base = getOrCreateActiveSession(get(), key);
        const setKey = `${exId}:${warmupId}`;
        const cur = base.completedWarmupSetKeys ?? [];
        const turnedOn = !cur.includes(setKey);
        const next = turnedOn ? [...cur, setKey] : cur.filter((k) => k !== setKey);
        const now = Date.now();
        const recorded = turnedOn
          ? recordCompletedRest(base, now)
          : {
              restDurationsSec: base.restDurationsSec ?? [],
              restAfterSetSec: base.restAfterSetSec ?? {},
            };
        const unpauseDelta =
          turnedOn && base.pausedAtMs ? Math.max(0, now - base.pausedAtMs) : 0;

        set({
          activeSession: {
            ...base,
            pausedAtMs: turnedOn ? null : base.pausedAtMs,
            totalPausedMs: (base.totalPausedMs ?? 0) + unpauseDelta,
            completedWarmupSetKeys: next,
            lastSetAtMs: turnedOn ? now : base.lastSetAtMs,
            activeRestTargetSec: turnedOn ? restSec : base.activeRestTargetSec,
            lastExerciseId: turnedOn ? exId : base.lastExerciseId,
            lastSetIdx: turnedOn ? null : base.lastSetIdx,
            restDurationsSec: recorded.restDurationsSec,
            restAfterSetSec: recorded.restAfterSetSec,
          },
        });
        return { turnedOn };
      },

      toggleActiveSessionPause: () => {
        const key = getTodayKey();
        const base = getOrCreateActiveSession(get(), key);
        const now = Date.now();
        if (base.pausedAtMs === null || base.pausedAtMs === undefined) {
          set({
            activeSession: {
              ...base,
              pausedAtMs: now,
            },
          });
          return;
        }
        const pausedDelta = Math.max(0, now - base.pausedAtMs);
        set({
          activeSession: {
            ...base,
            pausedAtMs: null,
            totalPausedMs: (base.totalPausedMs ?? 0) + pausedDelta,
            lastSetAtMs: base.lastSetAtMs !== null ? base.lastSetAtMs + pausedDelta : null,
          },
        });
      },

      startActiveRestTimer: (durationSec) => {
        const key = getTodayKey();
        const base = getOrCreateActiveSession(get(), key);
        const now = Date.now();
        const recorded = recordCompletedRest(base, now);
        const unpauseDelta = base.pausedAtMs ? Math.max(0, now - base.pausedAtMs) : 0;
        set({
          activeSession: {
            ...base,
            pausedAtMs: null,
            totalPausedMs: (base.totalPausedMs ?? 0) + unpauseDelta,
            lastSetAtMs: now,
            activeRestTargetSec: Math.max(15, Math.round(durationSec)),
            restDurationsSec: recorded.restDurationsSec,
            restAfterSetSec: recorded.restAfterSetSec,
          },
        });
      },

      extendActiveRestTimer: (deltaSec) => {
        const key = getTodayKey();
        const base = getOrCreateActiveSession(get(), key);
        const now = Date.now();
        if (!base.lastSetAtMs) {
          set({
            activeSession: {
              ...base,
              lastSetAtMs: now,
              activeRestTargetSec: Math.max(15, 90 + deltaSec),
            },
          });
          return;
        }
        set({
          activeSession: {
            ...base,
            activeRestTargetSec: Math.max(15, (base.activeRestTargetSec ?? 90) + deltaSec),
          },
        });
      },

      clearActiveRestTimer: () =>
        set((s) => {
          if (!s.activeSession) return { activeSession: null };
          const now = Date.now();
          const recorded = recordCompletedRest(s.activeSession, now);
          return {
            activeSession: {
              ...s.activeSession,
              lastSetAtMs: null,
              activeRestTargetSec: null,
              restDurationsSec: recorded.restDurationsSec,
              restAfterSetSec: recorded.restAfterSetSec,
            },
          };
        }),

      discardActiveSession: () => set({ activeSession: null }),

      toggleRestDay: () => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const nextRest = !Boolean(existing.restDay);

        if (nextRest) {
          const weekMon = getMondayKey();
          let awardedThisWeek = 0;
          for (const [dt, rec] of Object.entries(state.days)) {
            if (dt === key || !rec) continue;
            if (
              getMondayKey(new Date(`${dt}T12:00:00`)) === weekMon &&
              (rec.restDayXpAwarded || (rec.xpLedger?.restDayXp ?? 0) > 0)
            ) {
              awardedThisWeek++;
            }
          }
          const canAwardXp =
            !existing.restDayXpAwarded &&
            (existing.xpLedger?.restDayXp ?? 0) === 0 &&
            (existing.workouts?.length ?? 0) === 0 &&
            awardedThisWeek < 3;
          const xpAwarded = canAwardXp ? 25 : 0;
          const nextDay = bumpDayRevision({
            ...existing,
            restDay: true,
            ...(xpAwarded > 0 ? { restDayXpAwarded: true } : {}),
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              restDayXp: (existing.xpLedger?.restDayXp ?? 0) + xpAwarded,
            },
          });
          const updatedDays = {
            ...state.days,
            [key]: nextDay,
          };
          const streak = computeStreakAndCombo(updatedDays);
          const bestHist = computeBestHistoricalStreaks(updatedDays);
          const nextEarnedXp = state.earnedXp + xpAwarded;
          const nextGoldDebt = computeSyncedGoldDebt({
            ...state,
            earnedXp: nextEarnedXp,
            days: updatedDays,
          });
          set({
            earnedXp: nextEarnedXp,
            goldDebt: nextGoldDebt,
            bestActiveStreak: Math.max(
              state.bestActiveStreak ?? 0,
              streak.activeStreak,
              bestHist.bestActiveStreak
            ),
            bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
            pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
            days: updatedDays,
          });
          flushPendingStorageWrites();
          fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
          return { isRest: true, xpAwarded };
        }

        const prevRestXp = existing.xpLedger?.restDayXp ?? (existing.restDayXpAwarded ? 25 : 0);
        const draftDays: Record<string, DayRecord> = {
          ...state.days,
          [key]: {
            ...existing,
            restDay: false,
            restDayXpAwarded: false,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              restDayXp: 0,
            },
          },
        };
        const reconciled = reconcileDailySweepAndStreaks(
          draftDays,
          state,
          key,
          Math.max(0, state.earnedXp - prevRestXp)
        );
        set({
          earnedXp: reconciled.earnedXp,
          goldDebt: reconciled.goldDebt,
          bestActiveStreak: reconciled.bestActiveStreak,
          bestFastingStreak: reconciled.bestFastingStreak,
          bestCombo: reconciled.bestCombo,
          lateNightsSaved: reconciled.lateNightsSaved,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: reconciled.days,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { isRest: false, xpAwarded: -prevRestXp };
      },

      toggleDailyRitual: (kind) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const field =
          kind === "water"
            ? "waterDone"
            : kind === "electrolytes"
              ? "electrolytesDone"
              : "creatineDone";
        const ledgerField =
          kind === "water"
            ? "ritualWaterXp"
            : kind === "electrolytes"
              ? "ritualElectrolytesXp"
              : "ritualCreatineXp";
        const flatXp = kind === "water" ? 15 : 5;
        const nextDone = !Boolean(existing[field]);
        const prevRitualXp = existing.ritualXpAwarded ?? {};
        const prevLedger = existing.xpLedger ?? {};
        const prevGrantedXp =
          prevLedger[ledgerField] ?? (prevRitualXp[kind] ? flatXp : 0);

        let xpAwarded = 0;
        let nextEarnedXp = state.earnedXp;
        let nextLedgerField = prevGrantedXp;
        if (nextDone) {
          xpAwarded = prevGrantedXp > 0 ? 0 : flatXp;
          nextEarnedXp = state.earnedXp + xpAwarded;
          nextLedgerField = prevGrantedXp > 0 ? prevGrantedXp : flatXp;
        } else {
          // B-P1-07 full undo: revert granted XP for unchecked ritual cleanly
          xpAwarded = -prevGrantedXp;
          nextEarnedXp = Math.max(0, state.earnedXp - prevGrantedXp);
          nextLedgerField = 0;
        }

        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          [field]: nextDone,
          ...(kind === "water" ? { waterLiters: nextDone ? 4 : 0 } : {}),
          ritualXpAwarded: {
            ...prevRitualXp,
            [kind]: nextDone,
          },
          xpLedger: {
            ...prevLedger,
            [ledgerField]: nextLedgerField,
          },
        });
        const nextDays = { ...state.days, [key]: nextDay };
        const minXp = computeMinimumEarnedXpFromDays(nextDays);
        set({
          earnedXp: Math.max(minXp, nextEarnedXp),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        if (nextDone && xpAwarded > 0) {
          dispatchCue("system_ping");
        }
        return { done: nextDone, xpAwarded };
      },

      stepWaterLiters: (delta = 1) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const cur = existing.waterLiters ?? (existing.waterDone ? 4 : 0);
        const next =
          delta === 1
            ? cur >= 4
              ? 0
              : cur + 1
            : Math.max(0, Math.min(4, cur + delta));
        const waterDone = next >= 4;
        const prevRitualXp = existing.ritualXpAwarded ?? {};
        const prevLedger = existing.xpLedger ?? {};
        const prevWaterXp =
          prevLedger.ritualWaterXp ?? (prevRitualXp.water ? 15 : 0);

        let xpAwarded = 0;
        let nextEarnedXp = state.earnedXp;
        let nextWaterXp = prevWaterXp;
        if (waterDone && !prevRitualXp.water && prevWaterXp === 0) {
          xpAwarded = 15;
          nextEarnedXp += xpAwarded;
          nextWaterXp = xpAwarded;
        } else if (!waterDone && prevWaterXp > 0) {
          xpAwarded = -prevWaterXp;
          nextEarnedXp = Math.max(0, nextEarnedXp - prevWaterXp);
          nextWaterXp = 0;
        }

        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          waterLiters: next,
          waterDone,
          ritualXpAwarded: {
            ...prevRitualXp,
            water: waterDone,
          },
          xpLedger: {
            ...prevLedger,
            ritualWaterXp: nextWaterXp,
          },
        });
        const nextDays = { ...state.days, [key]: nextDay };
        const minXp = computeMinimumEarnedXpFromDays(nextDays);
        set({
          earnedXp: Math.max(minXp, nextEarnedXp),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        return { waterLiters: next, waterDone, xpAwarded };
      },

      setManualSleepHours: (hours, targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const cleanHours =
          hours === null ? null : Math.round(Math.max(0, Math.min(16, hours)) * 10) / 10;
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: {
              ...existing,
              sleepHours: cleanHours,
            },
          },
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      toggleKiliCheck: (id) => {
        void id;
      },

      equipTitle: (titleId) => {
        const state = get();
        const identity = computePlayerIdentity(state);
        if (!identity.unlockedTitleIds.includes(titleId)) {
          return { ok: false, reason: "Title not unlocked yet." };
        }
        set({ equippedTitleId: titleId });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return { ok: true };
      },

      setSystemTheme: (themeId: SystemThemeId) => {
        const state = get();
        const unlocked = new Set<SystemThemeId>([
          "monarch_cyan",
          ...(state.unlockedThemeIds ?? []),
        ]);
        if (!unlocked.has(themeId)) {
          return { ok: false, reason: "Theme is locked. Unlock it in the System Store." };
        }
        set({ activeThemeId: themeId });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return { ok: true };
      },

      purchaseStoreItem: (itemId) => {
        const state = get();
        const identity = computePlayerIdentity(state);
        const item = SYSTEM_STORE_ITEMS.find((it) => it.id === itemId);
        if (!item) {
          return {
            ok: false,
            reason: "Store item not found.",
            goldBalance: identity.goldBalance,
          };
        }

        const existingThemes = new Set<SystemThemeId>([
          "monarch_cyan",
          ...(state.unlockedThemeIds ?? []),
        ]);
        if (item.category === "theme" && item.themeId && existingThemes.has(item.themeId)) {
          return {
            ok: false,
            reason: "Theme already unlocked.",
            goldBalance: identity.goldBalance,
          };
        }

        if (identity.goldBalance < item.costGold) {
          return {
            ok: false,
            reason: `Need ${(item.costGold - identity.goldBalance).toLocaleString()} more Gold.`,
            goldBalance: identity.goldBalance,
          };
        }

        const purchase: StorePurchaseEntry = {
          id: makeId("pur"),
          itemId: item.id,
          name: item.name,
          category: item.category,
          costGold: item.costGold,
          purchasedAtIso: new Date().toISOString(),
        };

        const nextGoldSpent = (state.goldSpent ?? 0) + item.costGold;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          goldSpent: nextGoldSpent,
        });
        const nextPurchases = [...(state.storePurchases ?? []), purchase];

        if (item.category === "theme" && item.themeId) {
          existingThemes.add(item.themeId);
          set({
            goldSpent: nextGoldSpent,
            goldDebt: nextGoldDebt,
            storePurchases: nextPurchases,
            unlockedThemeIds: Array.from(existingThemes),
            activeThemeId: item.themeId,
          });
        } else if (item.consumableId === "whetstone") {
          set({
            goldSpent: nextGoldSpent,
            goldDebt: nextGoldDebt,
            storePurchases: nextPurchases,
            consumableWhetstoneCount: (state.consumableWhetstoneCount ?? 0) + 1,
          });
        } else if (item.consumableId === "shadow_banner") {
          set({
            goldSpent: nextGoldSpent,
            goldDebt: nextGoldDebt,
            storePurchases: nextPurchases,
            consumableShadowBannerCount: (state.consumableShadowBannerCount ?? 0) + 1,
          });
        } else if (item.consumableId === "red_gate_key") {
          set({
            goldSpent: nextGoldSpent,
            goldDebt: nextGoldDebt,
            storePurchases: nextPurchases,
            consumableRedGateKeyCount: (state.consumableRedGateKeyCount ?? 0) + 1,
          });
        } else {
          set({
            goldSpent: nextGoldSpent,
            goldDebt: nextGoldDebt,
            storePurchases: nextPurchases,
          });
        }

        flushPendingStorageWrites();
        dispatchCue("system_ping");
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return {
          ok: true,
          goldBalance: Math.max(0, identity.goldBalance - item.costGold),
        };
      },

      markDeloadWeek: () =>
        set({
          lastDeloadDate: getTodayKey(),
          lowMana: true,
          gateRank: "low_mana_rir2",
        }),

      clearSurvivalFloor: (track: FiveMinFloorTrackId = "bw_circuit") => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.survivalFloorCleared || existing.workouts.length > 0) {
          return {
            xpAwarded: 0,
            alreadyCleared: true,
            track: existing.survivalFloorTrack ?? track,
          };
        }
        const xpAwarded = applyMonarchXpBonus(50, state);
        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            survivalFloorCleared: true,
            survivalFloorTrack: track,
            independentSurvivalFloor: true,
            // Preserve Planned Rest Day when logging a 5m mobility/walk recovery floor
            restDay: Boolean(existing.restDay),
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              survivalFloorXp: xpAwarded,
            },
          }),
        };
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        fireWebhookIfConfigured(get().webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyCleared: false, track };
      },

      clearPenaltyQuest: (choice) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.penaltyQuestCleared) {
          return { xpAwarded: 0, alreadyCleared: true };
        }

        const xpAwarded = applyMonarchXpBonus(40, state);
        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          penaltyQuestCleared: true,
          penaltyQuestChoice: choice,
          restDay: false,
          xpLedger: {
            ...(existing.xpLedger ?? {}),
            penaltyQuestXp: xpAwarded,
          },
        });

        if (choice === "walk_10m" || choice === "recovery_walk_20m") {
          const entry: MovementLogEntry = {
            id: makeId("mv"),
            timeIso: makeTimeIsoForDate(key),
            kind: "brisk_walk",
            label:
              choice === "recovery_walk_20m"
                ? "Recovery Gate: 20m Walk"
                : "Recovery Gate: 10m+ Walk",
            grantsFlex: false,
            xpAwarded: 0,
          };
          nextDay.movements = [...(existing.movements ?? []), entry];
        } else if (choice === "zone1_squats_5m" || choice === "mobility_5m" || choice === "pushups_20") {
          nextDay.survivalFloorCleared = true;
        } else if (choice === "hydration_4l") {
          nextDay.waterLiters = 4;
          nextDay.waterDone = true;
        }

        const updatedDays = {
          ...state.days,
          [key]: nextDay,
        };
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyCleared: false };
      },

      allocateStatPoint: (stat) => {
        const state = get();
        const available = getAvailableStatPoints(state);
        if (available <= 0) {
          return { ok: false, remaining: 0 };
        }
        const prevAlloc = state.statAllocations ?? {};
        const nextAlloc = {
          ...prevAlloc,
          [stat]: Math.max(0, Math.floor(prevAlloc[stat] ?? 0)) + 1,
        };
        set({ statAllocations: nextAlloc });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return { ok: true, remaining: available - 1 };
      },

      resetStatAllocations: () => {
        set({ statAllocations: {} });
        fireBackupIfConfigured(get().webhookUrl, get().backupSnapshotToLedger);
      },

      claimShadowExtractions: () => {
        const state = get();
        const evaluation = evaluateShadowExtractions(state);
        if (evaluation.newlyUnlocked.length === 0) {
          return [];
        }
        const merged = Array.from(
          new Set([
            ...(state.extractedShadowIds ?? ["igris"]),
            ...evaluation.newlyUnlocked.map((s) => s.id),
          ])
        );
        const nextGrades: Partial<Record<ShadowId, ShadowGrade>> = {
          igris: 1,
          ...(state.shadowGrades ?? {}),
        };
        const newlyQueued: ArisePayload[] = [];
        for (const s of evaluation.newlyUnlocked) {
          const sid = s.id as ShadowId;
          if (!nextGrades[sid]) {
            nextGrades[sid] = 1;
          }
          newlyQueued.push({
            id: s.id,
            name: s.name,
            title: s.title,
            subtitle: s.reason,
          });
        }
        const nextAriseQueue = dedupeAriseQueue([
          ...(state.ariseQueue ?? []),
          ...newlyQueued,
        ]);
        // Single atomic state update prevents synchronous subscribers from re-entering claimShadowExtractions before extractedShadowIds is saved.
        set({
          extractedShadowIds: merged,
          shadowGrades: nextGrades,
          ariseQueue: nextAriseQueue,
        });
        emitVfx({
          kind: "shadow_arise",
          tone: "violet",
          label: evaluation.newlyUnlocked.map((x) => x.name).join(", "),
        });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return evaluation.newlyUnlocked;
      },

      upgradeShadowGrade: (shadowId) => {
        const state = get();
        const extracted = state.extractedShadowIds ?? ["igris"];
        if (!extracted.includes(shadowId)) {
          return {
            ok: false,
            grade: 1,
            costGold: 0,
            reason: "Shadow not extracted yet.",
          };
        }
        const curGrade = (state.shadowGrades?.[shadowId] ?? 1) as ShadowGrade;
        if (curGrade >= 4) {
          return {
            ok: false,
            grade: 4,
            costGold: 0,
            reason: "Already at Grand Marshal Grade 4.",
          };
        }
        const nextGrade = (curGrade + 1) as ShadowGrade;
        const costGold = SHADOW_GRADING_COSTS[nextGrade] ?? 200;
        const identity = computePlayerIdentity(state);
        if (identity.goldBalance < costGold) {
          return {
            ok: false,
            grade: curGrade,
            costGold,
            reason: `Need ${(costGold - identity.goldBalance).toLocaleString()} more Gold.`,
          };
        }
        const purchase: StorePurchaseEntry = {
          id: makeId("pur"),
          itemId: `shadow_grade_${shadowId}_${nextGrade}`,
          name: `Shadow Promotion: ${shadowId.toUpperCase()} Grade ${nextGrade}`,
          category: "consumable",
          costGold,
          purchasedAtIso: new Date().toISOString(),
        };
        set({
          goldSpent: (state.goldSpent ?? 0) + costGold,
          storePurchases: [...(state.storePurchases ?? []), purchase],
          shadowGrades: {
            ...(state.shadowGrades ?? { igris: 1 }),
            [shadowId]: nextGrade,
          },
        });
        flushPendingStorageWrites();
        dispatchCue("system_ping");
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return { ok: true, grade: nextGrade, costGold };
      },

      toggleBreathGuard: (active, reason) => {
        const state = get();
        const prevActive = Boolean(state.breathGuard?.active);
        const nextActive = active !== undefined ? active : !prevActive;
        const todayKey = getTodayKey();
        const nextGuard: BreathGuardState = {
          active: nextActive,
          armedDate: nextActive ? todayKey : state.breathGuard?.armedDate,
          reason: nextActive ? reason?.trim() || "Manual Foracort G Guard" : undefined,
          source: "manual",
          calmDays: nextActive ? 0 : state.breathGuard?.calmDays,
        };
        set({ breathGuard: nextGuard });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
      },

      setAudioPrefs: (patch) => {
        const state = get();
        const audioMuted =
          patch.audioMuted !== undefined ? Boolean(patch.audioMuted) : Boolean(state.audioMuted);
        const hapticMode: HapticMode = patch.hapticMode ?? state.hapticMode ?? "full";
        const masterVolume =
          patch.masterVolume !== undefined
            ? Math.max(0, Math.min(1, patch.masterVolume))
            : state.masterVolume ?? 0.85;
        setAudioMuted(audioMuted);
        setHapticMode(hapticMode);
        setMasterVolume(masterVolume);
        setNativeAudioPrefs(audioMuted, hapticMode);
        set({ audioMuted, hapticMode, masterVolume });
      },

      completeUrgeSurf: (targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const prevCount = existing.urgeSurfsCompleted ?? 0;
        const alreadyXp = (existing.xpLedger?.urgeSurfXp ?? 0) > 0;
        const xpAwarded = alreadyXp ? 0 : 15;
        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          urgeSurfsCompleted: prevCount + 1,
          xpLedger: {
            ...(existing.xpLedger ?? {}),
            urgeSurfXp: alreadyXp ? existing.xpLedger?.urgeSurfXp : xpAwarded,
          },
        });
        set({
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: { ...state.days, [key]: nextDay },
        });
        playUrgePulse();
        emitVfx({ kind: "urge_pulse", tone: "violet" });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded };
      },

      logNightBridge: (targetDateKey) => {
        const key = targetDateKey ?? resolvePriorNightDateKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.nightBridgeUsed) {
          return { xpAwarded: 0, goldEarned: 0 };
        }
        const xpAwarded = applyMonarchXpBonus(25, state);
        const goldEarned = 25;
        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          nightBridgeUsed: true,
          survivalFloorCleared: true,
          restDay: false,
          xpLedger: {
            ...(existing.xpLedger ?? {}),
            nightBridgeXp: xpAwarded,
          },
        });
        const nextDays = { ...state.days, [key]: nextDay };
        const streak = computeStreakAndCombo(nextDays);
        const bestHist = computeBestHistoricalStreaks(nextDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: nextDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, goldEarned };
      },

      activateAmnestyPause: (targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const remaining = Math.max(0, state.amnestyBlocks ?? 2);
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.amnestyTagged) {
          return { ok: true, remaining };
        }
        if (remaining <= 0) {
          return { ok: false, reason: "No Amnesty blocks remaining (2 max).", remaining: 0 };
        }
        const nextRemaining = remaining - 1;
        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          amnestyTagged: true,
          restDay: true,
        });
        const nextDays = { ...state.days, [key]: nextDay };
        set({
          amnestyBlocks: nextRemaining,
          lastAmnestyDate: key,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { ok: true, remaining: nextRemaining };
      },

      startRedGateKeyChallenge: (weekKey) => {
        const state = get();
        const curChallenge = state.activeRedGateKeyChallenge;
        if (curChallenge && !curChallenge.expired && !curChallenge.cleared) {
          return { ok: false, reason: "Red Gate challenge already active." };
        }
        if ((state.consumableRedGateKeyCount ?? 0) < 1) {
          return { ok: false, reason: "Purchase a Red Gate Key from System Store first." };
        }
        const resolvedWeek = weekKey ?? getMondayKey();
        set({
          consumableRedGateKeyCount: (state.consumableRedGateKeyCount ?? 1) - 1,
          activeRedGateKeyChallenge: {
            id: makeId("rgk"),
            startedAtIso: new Date().toISOString(),
            targetWeekKey: resolvedWeek,
            setsRequired: 4,
            completedWorkouts: 0,
          },
        });
        flushPendingStorageWrites();
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return { ok: true };
      },

      setWeeklyGateContract: (input) => {
        const state = get();
        const wk = input.weekKey ?? getMondayKey();
        set({
          redGateByWeek: {
            ...(state.redGateByWeek ?? {}),
            [wk]: {
              weekKey: wk,
              kind: input.kind,
              committedWorkouts:
                input.committedWorkouts ?? (input.kind === "red_gate" ? 4 : 3),
              committedZone2Min: input.committedZone2Min ?? 90,
            },
          },
        });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
      },

      claimIronTrialSurges: (trialIds) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const already = new Set(existing.ironTrialSurgesClaimed ?? []);
        const newlyClaimed = trialIds.filter((id) => Boolean(id) && !already.has(id));
        if (newlyClaimed.length === 0) {
          return { xpAwarded: 0, newlyClaimed: [] };
        }
        const xpAwarded = applyMonarchXpBonus(newlyClaimed.length * 50, state);
        const mergedClaimed = [...Array.from(already), ...newlyClaimed];
        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          ironTrialSurgesClaimed: mergedClaimed,
          xpLedger: {
            ...(existing.xpLedger ?? {}),
            ironTrialXp: (existing.xpLedger?.ironTrialXp ?? 0) + xpAwarded,
          },
        });
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextDays = { ...state.days, [key]: nextDay };
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: nextDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        emitVfx({ kind: "set_lock_spark", tone: "gold", label: `+${xpAwarded} XP` });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, newlyClaimed };
      },

      clearStorageError: () => {
        clearStorageError();
        set({ lastStorageError: null });
      },

      enqueueArise: (payload: ArisePayload) => {
        set((s) => ({
          ariseQueue: dedupeAriseQueue([...(s.ariseQueue ?? []), payload]),
        }));
      },

      shiftArise: () => {
        const queue = get().ariseQueue ?? [];
        if (queue.length === 0) return null;
        const [first, ...rest] = queue;
        set({ ariseQueue: rest });
        return first;
      },

      dismissAriseById: (id: string) => {
        set((s) => ({
          ariseQueue: (s.ariseQueue ?? []).filter((item) => item?.id !== id),
        }));
      },

      clearAriseQueue: () => {
        set({ ariseQueue: [] });
      },

      markStatusViewed: () => {
        set({ hasUnseenStatusUnlock: false });
      },

      acknowledgeRankAndJob: (level, job) => {
        set({
          lastAcknowledgedLevel: level,
          lastAcknowledgedJob: job,
          hasUnseenStatusUnlock: false,
        });
      },

      logCaffeine: (mg, source, targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const cleanMg = Math.max(0, Math.min(1000, Math.round(mg)));
        if (cleanMg <= 0) return;
        const entry: CaffeineLogEntry = {
          id: makeId("caf"),
          timeIso: new Date().toISOString(),
          mg: cleanMg,
          source: source?.trim() || undefined,
        };
        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          caffeineLogs: [...(existing.caffeineLogs ?? []), entry],
        });
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: { ...state.days, [key]: nextDay },
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      dismissWeeklyDebrief: (weekKey) => {
        set({ lastDebriefWeekKey: weekKey });
      },

      completeGateWorkout: ({
        split,
        arena,
        gateRank,
        setsCompleted,
        benchWeightKg,
        benchReps,
        spotterConfirmed,
        orderOverridden,
        jointFlags,
        techniqueUsed,
        useWhetstone,
        useShadowBanner,
        effort,
        loggedExercises,
        durationMin,
        totalRestSec,
        avgRestSec,
        tonnageKg,
        exerciseDetails,
      }) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const normRank = normalizeGateRankId(gateRank as string);
        const rankDef = GATE_RANKS.find((g) => g.id === normRank) ?? GATE_RANKS[0];
        const readiness = computeAuthoritativeReadinessAndFatigue(state);
        const baseRankXp =
          normRank === "low_mana_rir2" &&
          (state.lowMana ||
            readiness.fatigueBand === "STRAINED" ||
            readiness.fatigueBand === "CRITICAL" ||
            (readiness.acwr !== null && readiness.acwr > 1.5))
            ? 100
            : rankDef.baseXp;
        const isCombo = split === "ul_combo_a" || split === "ul_combo_b";
        const baseRawXp = isCombo ? Math.round(baseRankXp * 1.5) : baseRankXp;
        const techFactor = TECHNIQUE_FACTOR[techniqueUsed ?? "standard"] ?? 1.0;
        let prRawXp = 0;
        let isPr = false;
        let prsHit = 0;
        let newE1rm: number | undefined;
        let nextBench = state.benchBest;
        let nextTotalPrs = state.totalPrs;
        const nextExerciseLogs: Record<string, ExerciseProgress> = {
          ...(state.exerciseLogs ?? {}),
        };

        const baseEntries =
          loggedExercises && loggedExercises.length > 0
            ? [...loggedExercises]
            : benchWeightKg && benchReps && benchWeightKg > 0 && benchReps > 0
              ? [{ key: "cg_bench_heavy", weightKg: benchWeightKg, reps: benchReps, isBench: true }]
              : [];

        const mergedDetails: LoggedExerciseDetail[] = [...(exerciseDetails ?? [])];
        const activeBonusList =
          state.activeSession && isActiveSessionAliveForDate(state.activeSession, key)
            ? (state.activeSession.bonusExercises ?? [])
            : [];
        let resolvedTonnage = tonnageKg ?? 0;

        for (const bonus of activeBonusList) {
          const completedBonusPairs = bonus.sets
            .map((s, origIdx) => ({ s, origIdx }))
            .filter(({ s }) => s.done);
          if (completedBonusPairs.length === 0) continue;

          const slug = bonus.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_|_$/g, "");
          const bonusKey = `bonus_${slug || bonus.id}`;
          const alreadyInDetails = mergedDetails.some(
            (d) => d.key === bonusKey && d.name === bonus.name
          );
          if (alreadyInDetails) continue;

          const completedSetItems = completedBonusPairs.map((p) => p.s);
          const bestSet = completedSetItems.reduce((best, cur) => {
            const bestScore = best.weightKg > 0 ? epley1Rm(best.weightKg, best.reps) : best.reps;
            const curScore = cur.weightKg > 0 ? epley1Rm(cur.weightKg, cur.reps) : cur.reps;
            return curScore >= bestScore ? cur : best;
          }, completedSetItems[0]);
          const bestE1rm =
            bestSet.weightKg > 0 ? epley1Rm(bestSet.weightKg, bestSet.reps) : bestSet.reps;
          const exTonnage = Math.round(
            completedSetItems.reduce(
              (sum, s) => sum + (s.weightKg > 0 && s.reps > 0 ? s.weightKg * s.reps : 0),
              0
            )
          );
          const archivedSets: LoggedSetDetail[] = completedBonusPairs.map(({ s, origIdx }) => {
            const restLogged = state.activeSession?.restAfterSetSec?.[bonus.id]?.[origIdx];
            return {
              setNumber: origIdx + 1,
              weightKg: s.weightKg,
              reps: s.reps,
              ...(restLogged !== undefined ? { restAfterSec: restLogged } : {}),
            };
          });

          mergedDetails.push({
            key: bonusKey,
            name: bonus.name,
            muscleGroup: bonus.muscleGroup,
            sets: archivedSets,
            bestE1rm,
            tonnageKg: exTonnage,
          });
          baseEntries.push({
            key: bonusKey,
            weightKg: bestSet.weightKg,
            reps: bestSet.reps,
            isBench: false,
          });
          if (!tonnageKg) {
            resolvedTonnage += exTonnage;
          }
        }

        const entries = baseEntries;

        let effBenchWeight = benchWeightKg;
        let effBenchReps = benchReps;
        let requiresHeavySpotter = false;

        for (const item of entries) {
          if (!item.key || item.weightKg < 0 || item.reps <= 0) continue;
          const prev = nextExerciseLogs[item.key];
          const rawCalibrated =
            item.weightKg > 0 ? calibratedE1rm(item.weightKg, item.reps) : item.reps;
          const itemE1rm =
            item.weightKg > 0
              ? Math.round(rawCalibrated * techFactor * 10) / 10
              : item.reps;
          const isHeavyBenchItem =
            item.key === "cg_bench_heavy" || (Boolean(item.isBench) && item.key !== "cg_bench_vol");

          let canPromoteBest = true;
          let nextSpotterConfirmed = prev?.spotterConfirmed;

          if (isHeavyBenchItem && item.weightKg > 0) {
            effBenchWeight = item.weightKg;
            effBenchReps = item.reps;
            newE1rm = itemE1rm;
            const needsSpotter =
              item.weightKg >= 80 ||
              (nextBench.e1rm > 0 && item.weightKg >= nextBench.e1rm * 0.85);
            if (needsSpotter) requiresHeavySpotter = true;
            const spotterOk = !needsSpotter || spotterConfirmed === true;
            canPromoteBest = spotterOk;
            nextSpotterConfirmed = spotterOk ? true : prev?.spotterConfirmed ?? false;

            const minGain =
              nextBench.e1rm > 0 ? Math.max(0.5, nextBench.e1rm * 0.01) : 0;
            if (
              isReliableBenchPrSet(item.reps) &&
              spotterOk &&
              prsHit < 2 &&
              itemE1rm >= nextBench.e1rm + minGain
            ) {
              isPr = true;
              prsHit += 1;
              prRawXp += 75;
              nextTotalPrs += 1;
              nextBench = {
                weightKg: item.weightKg,
                reps: item.reps,
                e1rm: itemE1rm,
                updatedAt: key,
              };
            }
          } else if (
            item.weightKg > 0 &&
            item.reps >= 1 &&
            item.reps <= 12 &&
            isPrimaryCompoundKey(item.key) &&
            prev &&
            prev.bestE1rm > 0 &&
            prsHit < 2 &&
            itemE1rm >= prev.bestE1rm + Math.max(0.5, prev.bestE1rm * 0.01)
          ) {
            prsHit += 1;
            prRawXp += 25;
            nextTotalPrs += 1;
          }

          const beatBest = canPromoteBest && (!prev || itemE1rm >= prev.bestE1rm);
          nextExerciseLogs[item.key] = {
            exerciseId: item.key,
            lastWeightKg: item.weightKg,
            lastReps: item.reps,
            allSetsAtCap: item.allSetsAtCap,
            bestWeightKg: beatBest ? item.weightKg : prev?.bestWeightKg ?? 0,
            bestReps: beatBest ? item.reps : prev?.bestReps ?? 0,
            ...(item.weightKg === 0
              ? {
                  bestRepsAtZeroKg: Math.max(
                    prev?.bestRepsAtZeroKg ?? 0,
                    item.reps
                  ),
                }
              : prev?.bestRepsAtZeroKg !== undefined
                ? { bestRepsAtZeroKg: prev.bestRepsAtZeroKg }
                : {}),
            bestE1rm: canPromoteBest
              ? prev
                ? Math.max(prev.bestE1rm, itemE1rm)
                : itemE1rm
              : prev?.bestE1rm ?? 0,
            ...(nextSpotterConfirmed !== undefined
              ? { spotterConfirmed: nextSpotterConfirmed }
              : {}),
            lastDate: key,
            sessionsCount: (prev?.sessionsCount ?? 0) + 1,
          };
        }

        const baseXpAwarded = applyMonarchXpBonus(baseRawXp, state);
        const prXpAwarded =
          prRawXp > 0
            ? applyMonarchXpBonus(prRawXp, state, { isPrSlice: true })
            : 0;
        const xpAwarded = baseXpAwarded + prXpAwarded;

        const clock =
          state.activeSession && isActiveSessionAliveForDate(state.activeSession, key)
            ? computeWorkoutClock(state.activeSession, Date.now())
            : null;
        const resolvedDurationMin =
          durationMin ?? (clock ? Math.max(1, Math.round(clock.elapsedWorkoutSec / 60)) : 0);
        const resolvedTotalRestSec = totalRestSec ?? (clock?.totalRestSec ?? 0);
        const resolvedAvgRestSec = avgRestSec !== undefined ? avgRestSec : (clock?.avgRestSec ?? null);

        const streakBefore = computeStreakAndCombo(state.days);
        const raidBefore = computeDungeonRaidState(state.days, key, state);
        const completedTrialSplits = getCompletedTrialSplits(state, key);

        // Whetstone Gate Check: all 4 gates (warmup, guard, sets>=4 & non-fatigued RIR, spotter)
        const warmupGateOk =
          !state.activeSession ||
          (state.activeSession.completedWarmupDrillIds?.length ?? 0) > 0 ||
          (state.activeSession.completedWarmupSetKeys?.length ?? 0) > 0;
        const guardGateOk = !orderOverridden && !existing.swimBeforeLiftViolation;
        const rirGateOk =
          setsCompleted >= 4 &&
          effort !== "fatigued" &&
          (!jointFlags || jointFlags.length === 0) &&
          (readiness.fatigueBand !== "CRITICAL" || normRank === "low_mana_rir2");
        const spotterGateOk = !requiresHeavySpotter || spotterConfirmed === true;
        const whetstoneApplied = Boolean(
          useWhetstone &&
            (state.consumableWhetstoneCount ?? 0) >= 1 &&
            warmupGateOk &&
            guardGateOk &&
            rirGateOk &&
            spotterGateOk
        );
        const shadowBannerApplied = Boolean(
          useShadowBanner &&
            (state.consumableShadowBannerCount ?? 0) >= 1 &&
            (state.extractedShadowIds?.length ?? 0) >= 2 &&
            (readiness.fatigueBand !== "CRITICAL" || normRank === "low_mana_rir2")
        );

        const preCombatSummary: WorkoutLogSummary = {
          id: makeId("wo"),
          timeIso: new Date().toISOString(),
          split,
          arena,
          gateRank: normRank,
          setsCompleted,
          benchWeightKg: effBenchWeight,
          benchReps: effBenchReps,
          e1rm: newE1rm,
          xpAwarded,
          durationMin: resolvedDurationMin > 0 ? resolvedDurationMin : undefined,
          totalRestSec: resolvedTotalRestSec > 0 ? resolvedTotalRestSec : undefined,
          avgRestSec: resolvedAvgRestSec,
          tonnageKg: resolvedTonnage > 0 ? Math.round(resolvedTonnage) : undefined,
          exercises: mergedDetails.length > 0 ? mergedDetails : undefined,
          prsHit: prsHit > 0 ? prsHit : undefined,
          effort,
          spotterConfirmed: spotterConfirmed === true ? true : undefined,
          orderOverridden: orderOverridden ? true : undefined,
          jointFlags: jointFlags && jointFlags.length > 0 ? jointFlags : undefined,
          techniqueUsed,
        };

        const prevDayKey = shiftDateKey(key, -1);
        const prevRec = state.days[prevDayKey];
        const priorDayWasRest = Boolean(
          prevRec?.restDay && (prevRec.workouts?.length ?? 0) === 0
        );

        const dmgOutcome = computeWorkoutBossDamage(preCombatSummary, {
          day: existing,
          boss: raidBefore.currentBoss,
          bossHpPct: raidBefore.currentBossHpPct,
          comboMultiplier: streakBefore.comboMultiplier,
          extractedShadowIds: state.extractedShadowIds,
          shadowGrades: state.shadowGrades,
          fatigueBand: readiness.fatigueBand,
          trendKg: state.weightEma,
          kcalTarget: state.kcalTarget,
          proteinTargetG: state.proteinTargetG,
          useWhetstone: whetstoneApplied,
          useShadowBanner: shadowBannerApplied,
          equippedTitleId: state.equippedTitleId,
          streakDayAtLog: streakBefore.activeStreak + 1,
          abyssalCyclesCleared: state.abyssalCycle ?? 0,
          completedTrialSplits,
          priorDayWasRest,
        });

        const summary: WorkoutLogSummary = {
          ...preCombatSummary,
          combatMeta: {
            ...dmgOutcome.meta,
            ...(whetstoneApplied ? { whetstoneConsumed: true } : {}),
            ...(shadowBannerApplied ? { shadowBannerConsumed: true } : {}),
          },
        };
        const bossDamageDealt = dmgOutcome.damage;

        const nextDay: DayRecord = bumpDayRevision({
          ...existing,
          survivalFloorCleared: true,
          restDay: false,
          workouts: [...existing.workouts, summary],
        });
        const updatedDays = {
          ...state.days,
          [key]: nextDay,
        };
        const weeklyAfter = computeWeeklyTraining(updatedDays);
        const nextSplit = weeklyAfter.nextCoreSplit;
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);

        const workoutWeekKey = getMondayKey(new Date(`${key}T12:00:00`));
        const prevChallenge = state.activeRedGateKeyChallenge;
        const nextRedGateKeyChallenge =
          prevChallenge &&
          !prevChallenge.expired &&
          !prevChallenge.cleared &&
          prevChallenge.targetWeekKey === workoutWeekKey
            ? (() => {
                const nextCount = prevChallenge.completedWorkouts + 1;
                return {
                  ...prevChallenge,
                  completedWorkouts: nextCount,
                  cleared: nextCount >= prevChallenge.setsRequired,
                };
              })()
            : prevChallenge;

        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextStateForEval: MonarchPersistedState = {
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
          totalPrs: nextTotalPrs,
          benchBest: nextBench,
          exerciseLogs: nextExerciseLogs,
          activeRedGateKeyChallenge: nextRedGateKeyChallenge,
        };
        const identityBefore = computePlayerIdentity(state);
        const identityAfter = computePlayerIdentity(nextStateForEval);
        const raidAfter = computeDungeonRaidState(updatedDays, key, nextStateForEval);
        const bossDefeated =
          raidAfter.slainBosses.length > raidBefore.slainBosses.length ||
          raidAfter.abyssalCycle > raidBefore.abyssalCycle;

        set({
          split: nextSplit,
          earnedXp: nextEarnedXp,
          goldDebt: identityAfter.goldDebt,
          totalPrs: nextTotalPrs,
          benchBest: nextBench,
          exerciseLogs: nextExerciseLogs,
          activeRedGateKeyChallenge: nextRedGateKeyChallenge,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          activeSession: null,
          consumableWhetstoneCount: whetstoneApplied
            ? Math.max(0, (state.consumableWhetstoneCount ?? 1) - 1)
            : state.consumableWhetstoneCount ?? 0,
          consumableShadowBannerCount: shadowBannerApplied
            ? Math.max(0, (state.consumableShadowBannerCount ?? 1) - 1)
            : state.consumableShadowBannerCount ?? 0,
          abyssalCycle: raidAfter.abyssalCycle,
          hasUnseenStatusUnlock:
            Boolean(state.hasUnseenStatusUnlock) ||
            identityAfter.level > identityBefore.level ||
            identityAfter.jobClass !== identityBefore.jobClass,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        flushPendingStorageWrites();
        if (bossDefeated) {
          playBossShatter();
          emitVfx({ kind: "boss_slain", tone: "crimson", label: `-${bossDamageDealt.toLocaleString()} DMG` });
        } else if (isPr || prsHit > 0) {
          emitVfx({ kind: "set_lock_spark", tone: "gold", label: `-${bossDamageDealt.toLocaleString()} CRIT` });
        } else {
          emitVfx({ kind: "slash_burst", tone: "cyan", label: `-${bossDamageDealt.toLocaleString()} DMG` });
        }
        if (identityAfter.level > identityBefore.level) {
          emitVfx({ kind: "set_lock_spark", tone: "gold", label: `Lv.${identityAfter.level}` });
        }

        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);

        return {
          workoutId: summary.id,
          dateKey: key,
          xpAwarded,
          isPr,
          prsHit,
          newE1rm,
          nextSplit,
          durationMin: resolvedDurationMin,
          totalRestSec: resolvedTotalRestSec,
          avgRestSec: resolvedAvgRestSec,
          bossDamageDealt,
        };
      },

      removeWorkoutEntry: (dateKey, workoutId) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day || !day.workouts?.length) return;
        const target = day.workouts.find((w) => w.id === workoutId);
        if (!target) return;

        const nextWorkouts = day.workouts.filter((w) => w.id !== workoutId);
        const draftDays: Record<string, DayRecord> = {
          ...state.days,
          [dateKey]: {
            ...day,
            survivalFloorCleared:
              nextWorkouts.length > 0 ||
              Boolean(day.nightBridgeUsed) ||
              Boolean(day.independentSurvivalFloor)
                ? day.survivalFloorCleared
                : false,
            workouts: nextWorkouts,
          },
        };
        const recomputed = recomputeExerciseRecordsFromDays(draftDays, state.exerciseLogs);
        const nextTotalPrs = Math.max(0, (state.totalPrs ?? 0) - (target.prsHit ?? 0));
        const rawDeductedXp = Math.max(0, state.earnedXp - (target.xpAwarded ?? 0));

        const workoutWeekKey = getMondayKey(new Date(`${dateKey}T12:00:00`));
        const prevChallenge = state.activeRedGateKeyChallenge;
        const nextRedGateKeyChallenge =
          prevChallenge &&
          !prevChallenge.expired &&
          prevChallenge.targetWeekKey === workoutWeekKey &&
          prevChallenge.completedWorkouts > 0
            ? (() => {
                const nextCount = Math.max(0, prevChallenge.completedWorkouts - 1);
                return {
                  ...prevChallenge,
                  completedWorkouts: nextCount,
                  cleared: nextCount >= prevChallenge.setsRequired,
                };
              })()
            : prevChallenge;

        const nextStateForReconcile: MonarchPersistedState = {
          ...state,
          benchBest: recomputed.benchBest,
          exerciseLogs: recomputed.exerciseLogs,
          totalPrs: nextTotalPrs,
          activeRedGateKeyChallenge: nextRedGateKeyChallenge,
        };
        const reconciled = reconcileDailySweepAndStreaks(
          draftDays,
          nextStateForReconcile,
          dateKey,
          rawDeductedXp
        );
        const raidAfter = computeDungeonRaidState(
          reconciled.days,
          dateKey,
          nextStateForReconcile
        );

        set({
          earnedXp: reconciled.earnedXp,
          goldDebt: reconciled.goldDebt,
          totalPrs: nextTotalPrs,
          benchBest: recomputed.benchBest,
          exerciseLogs: recomputed.exerciseLogs,
          activeRedGateKeyChallenge: nextRedGateKeyChallenge,
          abyssalCycle: raidAfter.abyssalCycle,
          consumableWhetstoneCount:
            (state.consumableWhetstoneCount ?? 0) +
            (target.combatMeta?.whetstoneConsumed ? 1 : 0),
          consumableShadowBannerCount:
            (state.consumableShadowBannerCount ?? 0) +
            (target.combatMeta?.shadowBannerConsumed ? 1 : 0),
          bestActiveStreak: reconciled.bestActiveStreak,
          bestFastingStreak: reconciled.bestFastingStreak,
          bestCombo: reconciled.bestCombo,
          lateNightsSaved: reconciled.lateNightsSaved,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: reconciled.days,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
      },

      setWorkoutEffort: (dateKey, workoutId, effort, notes) => {
        const state = get();
        const existing = state.days[dateKey];
        if (!existing) return;
        const idx = existing.workouts.findIndex((w) => w.id === workoutId);
        if (idx === -1) return;
        const nextWorkouts = [...existing.workouts];
        nextWorkouts[idx] = {
          ...nextWorkouts[idx],
          effort,
          notes: notes !== undefined ? notes.trim() || undefined : nextWorkouts[idx].notes,
        };
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: {
            ...state.days,
            [dateKey]: bumpDayRevision({
              ...existing,
              workouts: nextWorkouts,
            }),
          },
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
      },

      logQuickMovement: (kind, targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const spec = MOVEMENT_PRESETS[kind];

        const curSteps = existing.samsungSteps ?? 0;
        let nextSteps = curSteps;
        let steps10kAwarded = existing.steps10kAwarded ?? false;
        let steps15kAwarded = existing.steps15kAwarded ?? false;
        let nextSteps10kXp = existing.xpLedger?.steps10kXp ?? (steps10kAwarded ? 30 : 0);
        let nextSteps15kXp = existing.xpLedger?.steps15kXp ?? (steps15kAwarded ? 15 : 0);
        const prevBestCardioXp =
          existing.xpLedger?.bestCardioXp ??
          computeBestCardioXpFromMovements(existing.movements ?? []);
        let nextBestCardioXp = prevBestCardioXp;

        let xpAwarded = 0;
        let bossDamageDealt = computeMovementBossDamage(kind, {
          extractedShadowIds: state.extractedShadowIds,
          shadowGrades: state.shadowGrades,
          swimBeforeLiftViolation: existing.swimBeforeLiftViolation,
        });

        if (kind === "steps_10k") {
          nextSteps = Math.max(curSteps, 10000);
          if (steps10kAwarded) {
            xpAwarded = 0;
            bossDamageDealt = 0;
          } else {
            steps10kAwarded = true;
            xpAwarded = 30;
            nextSteps10kXp = 30;
          }
        } else if (kind === "steps_15k") {
          nextSteps = Math.max(curSteps, 15000);
          if (steps15kAwarded) {
            xpAwarded = 0;
            bossDamageDealt = 0;
          } else if (steps10kAwarded) {
            xpAwarded = 15;
            nextSteps15kXp = 15;
            bossDamageDealt =
              computeMovementBossDamage("steps_15k", {
                extractedShadowIds: state.extractedShadowIds,
                shadowGrades: state.shadowGrades,
              }) -
              computeMovementBossDamage("steps_10k", {
                extractedShadowIds: state.extractedShadowIds,
                shadowGrades: state.shadowGrades,
              });
            steps15kAwarded = true;
          } else {
            steps10kAwarded = true;
            steps15kAwarded = true;
            xpAwarded = 45;
            nextSteps10kXp = 30;
            nextSteps15kXp = 15;
          }
        } else {
          const candidateCardioXp = spec.xp > 0 ? applyMonarchXpBonus(spec.xp, state) : 0;
          xpAwarded = Math.max(0, candidateCardioXp - prevBestCardioXp);
          nextBestCardioXp = Math.max(prevBestCardioXp, candidateCardioXp);
        }

        const entry: MovementLogEntry = {
          id: makeId("mv"),
          timeIso: makeTimeIsoForDate(key),
          kind,
          label: spec.label,
          grantsFlex: spec.grantsFlex,
          xpAwarded,
        };

        const nextFlex = spec.grantsFlex
          ? Math.max(existing.activeFlexKcal, 220)
          : existing.activeFlexKcal;

        const nextSwimMin =
          kind === "cg_swim"
            ? (existing.swimSportMin ?? 0) + 45
            : existing.swimSportMin;

        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            activeFlexKcal: nextFlex,
            samsungSteps: nextSteps,
            steps10kAwarded,
            steps15kAwarded,
            swimSportMin: nextSwimMin,
            movements: [...existing.movements, entry],
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              steps10kXp: nextSteps10kXp,
              steps15kXp: nextSteps15kXp,
              bestCardioXp: nextBestCardioXp,
            },
          }),
        };
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });

        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return { xpAwarded, bossDamageDealt };
      },

      removeMovementEntry: (dateKey, entryId) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day || !day.movements?.length) return;
        const target = day.movements.find((m) => m.id === entryId);
        if (!target) return;

        const nextMovements = day.movements.filter((m) => m.id !== entryId);
        const nextFlex = nextMovements.some((m) => m.grantsFlex)
          ? Math.max(220, day.activeFlexKcal)
          : 0;
        const has10kLeft = nextMovements.some(
          (m) => m.kind === "steps_10k" || m.kind === "steps_15k"
        );
        const has15kLeft = nextMovements.some((m) => m.kind === "steps_15k");
        const baseHcSteps = day.hcBaseSteps ?? 0;

        let nextSteps = day.samsungSteps ?? 0;
        let next10k = Boolean(day.steps10kAwarded);
        let next15k = Boolean(day.steps15kAwarded);
        if (target.kind === "steps_15k" && !has15kLeft && baseHcSteps < 15000) {
          next15k = false;
          nextSteps = has10kLeft ? Math.max(baseHcSteps, 10000) : baseHcSteps;
        }
        if (target.kind === "steps_10k" && !has10kLeft && baseHcSteps < 10000) {
          next10k = false;
          next15k = false;
          nextSteps = baseHcSteps;
        }
        if (!has15kLeft && nextSteps < 15000 && baseHcSteps < 15000) {
          next15k = false;
        }
        if (!has10kLeft && nextSteps < 10000 && baseHcSteps < 10000) {
          next10k = false;
          next15k = false;
        }
        const stepsDropped = nextSteps < (day.samsungSteps ?? 0);

        const prev10Xp = day.xpLedger?.steps10kXp ?? (day.steps10kAwarded ? 30 : 0);
        const prev15Xp = day.xpLedger?.steps15kXp ?? (day.steps15kAwarded ? 15 : 0);
        const next10Xp = next10k ? (prev10Xp || 30) : 0;
        const next15Xp = next15k ? (prev15Xp || 15) : 0;

        const prevBestCardioXp =
          day.xpLedger?.bestCardioXp ??
          computeBestCardioXpFromMovements(day.movements);
        const remainingCardio = nextMovements.filter(
          (m) => m.kind !== "steps_10k" && m.kind !== "steps_15k"
        );
        const nextBestCardioXp =
          remainingCardio.length === 0
            ? 0
            : remainingCardio.reduce((best, m) => {
                const candidate = applyMonarchXpBonus(
                  MOVEMENT_PRESETS[m.kind]?.xp ?? 0,
                  state
                );
                return Math.max(best, Math.min(prevBestCardioXp, candidate), m.xpAwarded ?? 0);
              }, 0);

        let xpDeduct = 0;
        if (target.kind === "steps_10k" || target.kind === "steps_15k") {
          xpDeduct = Math.max(0, prev10Xp - next10Xp + (prev15Xp - next15Xp));
        } else {
          xpDeduct = Math.max(0, prevBestCardioXp - nextBestCardioXp);
        }

        const swimMinutes = nextMovements.reduce((sum, mv) => {
          if (mv.kind === "cg_swim") return sum + (mv.durationMin ?? 45);
          return sum;
        }, 0);
        const swimViolation = nextMovements.some((m) => m.swimBeforeLiftViolation);

        const nextDays = {
          ...state.days,
          [dateKey]: {
            ...day,
            activeFlexKcal: nextFlex,
            samsungSteps: nextSteps,
            pendingStepReset: stepsDropped ? true : day.pendingStepReset,
            steps10kAwarded: next10k,
            steps15kAwarded: next15k,
            swimSportMin: swimMinutes > 0 ? swimMinutes : undefined,
            swimBeforeLiftViolation: swimViolation ? true : undefined,
            movements: nextMovements,
            xpLedger: {
              ...(day.xpLedger ?? {}),
              steps10kXp: next10Xp,
              steps15kXp: next15Xp,
              bestCardioXp: nextBestCardioXp,
            },
          },
        };
        const rawDeductedXp = Math.max(0, state.earnedXp - xpDeduct);
        const reconciled = reconcileDailySweepAndStreaks(
          nextDays,
          state,
          dateKey,
          rawDeductedXp
        );

        set({
          earnedXp: reconciled.earnedXp,
          goldDebt: reconciled.goldDebt,
          bestActiveStreak: reconciled.bestActiveStreak,
          bestFastingStreak: reconciled.bestFastingStreak,
          bestCombo: reconciled.bestCombo,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: reconciled.days,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      logFoodPreset: (presetId, multiplier = 1, slot, targetDateKey) => {
        const state = get();
        const resolvedId = presetId === "am_eggs_whey" ? "eggs_4_whole" : presetId;
        const preset = FOOD_PRESETS.find((f) => f.id === resolvedId);
        const saved = !preset ? (state.savedFoods ?? []).find((f) => f.id === resolvedId) : undefined;
        if (!preset && !saved) {
          return { xpAwarded: 0, isAbsRaid: false, label: "Unknown" };
        }
        const key = resolveTargetDateKey(targetDateKey);
        const existing = state.days[key] ?? createEmptyDay(key);

        const baseLabel = preset ? preset.shortLabel : saved!.label;
        const baseKcal = preset ? preset.kcal : saved!.kcal;
        const baseProtein = preset ? preset.proteinG : saved!.proteinG;
        const baseCarbs = preset ? preset.carbsG : saved?.carbsG;
        const baseFat = preset ? preset.fatG : saved?.fatG;
        const baseFiber = preset ? preset.fiberG : saved?.fiberG;
        const spot = preset ? preset.spot : saved!.spot;
        const isAbsRaid = preset ? preset.tags.includes("abs_raid") : false;
        const isSeal = preset ? preset.tags.includes("seal") : slot === "seal";

        const prevSlotXp =
          existing.xpLedger?.foodSlotXp ?? countNonAbsFoodSlotXp(existing.foods);
        const alreadyGluttony =
          Boolean(existing.gluttonyRaidAwarded) ||
          existing.foods.some((f) => Boolean(f.isAbsRaid));
        const xpAwarded = isAbsRaid
          ? alreadyGluttony
            ? 0
            : 50
          : Math.max(0, Math.min(20, 60 - prevSlotXp));
        const nextFoodSlotXp = isAbsRaid ? prevSlotXp : prevSlotXp + xpAwarded;
        const nextGluttonyRaidXp =
          isAbsRaid && !alreadyGluttony
            ? 50
            : existing.xpLedger?.gluttonyRaidXp ??
              (existing.gluttonyRaidAwarded ? 50 : 0);

        const entry: FoodLogEntry = {
          id: makeId("fd"),
          presetId: preset ? preset.id : saved!.id,
          timeIso: makeTimeIsoForDate(key),
          label: multiplier === 1 ? baseLabel : `${baseLabel} (${multiplier}x)`,
          kcal: Math.round(baseKcal * multiplier),
          proteinG: Math.round(baseProtein * multiplier),
          ...(baseCarbs !== undefined ? { carbsG: Math.round(baseCarbs * multiplier) } : {}),
          ...(baseFat !== undefined ? { fatG: Math.round(baseFat * multiplier) } : {}),
          ...(baseFiber !== undefined ? { fiberG: Math.round(baseFiber * multiplier) } : {}),
          multiplier,
          slot: slot ?? saved?.defaultSlot,
          isAbsRaid,
          isSeal,
          spot,
          xpAwarded,
        };

        const nextFoods = [...existing.foods, entry];
        const nextKcal = nextFoods.reduce((s, f) => s + (f.kcal || 0), 0);
        const nextFat = nextFoods.reduce((s, f) => s + (f.fatG ?? 0), 0);
        const floor = effectiveCrashFloor(existing);
        let dinnerSkipped = existing.dinnerSkipped;
        let omadSealedAtIso = existing.omadSealedAtIso;
        let dinnerOutMode = existing.dinnerOutMode ?? false;
        let lateNightsSaved = state.lateNightsSaved;

        if (isAbsRaid && !dinnerSkipped && nextKcal >= floor && nextFat >= FAT_FLOOR_G) {
          dinnerSkipped = true;
          omadSealedAtIso = omadSealedAtIso ?? new Date().toISOString();
          dinnerOutMode = false;
          lateNightsSaved += 1;
        }

        const updatedDay = bumpDayRevision({
          ...existing,
          dinnerSkipped,
          omadSealedAtIso,
          dinnerOutMode,
          gluttonyRaidAwarded: Boolean(existing.gluttonyRaidAwarded || isAbsRaid),
          foods: nextFoods,
          xpLedger: {
            ...(existing.xpLedger ?? {}),
            foodSlotXp: nextFoodSlotXp,
            gluttonyRaidXp: nextGluttonyRaidXp,
          },
        });
        const updatedDays = {
          ...state.days,
          [key]: updatedDay,
        };
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });

        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          lateNightsSaved,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestFastingStreak: Math.max(
            state.bestFastingStreak ?? 0,
            streak.fastingStreak,
            bestHist.bestFastingStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return { xpAwarded, isAbsRaid, label: entry.label };
      },

      logCustomFood: (label, kcal, proteinG, slot, targetDateKey, macros) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const prevSlotXp =
          existing.xpLedger?.foodSlotXp ?? countNonAbsFoodSlotXp(existing.foods);
        const xpAwarded = Math.max(0, Math.min(20, 60 - prevSlotXp));
        const entry: FoodLogEntry = {
          id: makeId("fd"),
          timeIso: makeTimeIsoForDate(key),
          label: label.trim() || "Custom Meal",
          kcal: Math.max(0, Math.round(kcal)),
          proteinG: Math.max(0, Math.round(proteinG)),
          ...(macros?.carbsG !== undefined
            ? { carbsG: Math.max(0, Math.round(macros.carbsG)) }
            : {}),
          ...(macros?.fatG !== undefined
            ? { fatG: Math.max(0, Math.round(macros.fatG)) }
            : {}),
          ...(macros?.fiberG !== undefined
            ? { fiberG: Math.max(0, Math.round(macros.fiberG)) }
            : {}),
          multiplier: 1,
          slot,
          xpAwarded,
        };
        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            foods: [...existing.foods, entry],
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              foodSlotXp: prevSlotXp + xpAwarded,
            },
          }),
        };
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
          bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, bestHist.bestFastingStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded };
      },

      logFoodBatch: (items, slot, targetDateKey) => {
        if (!items.length) {
          return { xpAwarded: 0, count: 0, totalKcal: 0, totalProteinG: 0, hasAbsRaid: false };
        }
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const entryTimeIso = makeTimeIsoForDate(key);
        const batchId = makeId("batch");

        const hasAbsRaid = items.some((i) => Boolean(i.isAbsRaid));
        const alreadyGluttony =
          Boolean(existing.gluttonyRaidAwarded) ||
          existing.foods.some((f) => Boolean(f.isAbsRaid));
        const absBaseXp = hasAbsRaid && !alreadyGluttony ? 50 : 0;

        const prevSlotXp =
          existing.xpLedger?.foodSlotXp ?? countNonAbsFoodSlotXp(existing.foods);
        let remainingSlotCap = Math.max(0, 60 - prevSlotXp);
        let allocatedAbs = false;
        let slotDelta = 0;

        const entries: FoodLogEntry[] = items.map((item) => {
          const mult = Math.max(0.25, item.multiplier || 1);
          const cleanLabel = mult === 1 ? item.label : `${item.label} (${mult}x)`;
          const itemIsAbs = Boolean(item.isAbsRaid);
          let itemXp = 0;
          if (itemIsAbs) {
            if (!allocatedAbs && absBaseXp > 0) {
              itemXp = absBaseXp;
              allocatedAbs = true;
            }
          } else if (remainingSlotCap > 0) {
            itemXp = Math.min(20, remainingSlotCap);
            remainingSlotCap -= itemXp;
            slotDelta += itemXp;
          }
          return {
            id: makeId("fd"),
            presetId: item.presetId ?? item.savedFoodId,
            batchId,
            timeIso: entryTimeIso,
            label: cleanLabel,
            kcal: Math.max(0, Math.round(item.kcal * mult)),
            proteinG: Math.max(0, Math.round(item.proteinG * mult)),
            ...(item.carbsG !== undefined
              ? { carbsG: Math.max(0, Math.round(item.carbsG * mult)) }
              : {}),
            ...(item.fatG !== undefined
              ? { fatG: Math.max(0, Math.round(item.fatG * mult)) }
              : {}),
            ...(item.fiberG !== undefined
              ? { fiberG: Math.max(0, Math.round(item.fiberG * mult)) }
              : {}),
            multiplier: mult,
            slot: item.slot ?? slot,
            isAbsRaid: itemIsAbs,
            isSeal: Boolean(item.isSeal) || (item.slot ?? slot) === "seal",
            spot: item.spot,
            xpAwarded: itemXp,
          };
        });

        const xpAwarded = slotDelta + absBaseXp;
        const totalKcal = entries.reduce((acc, e) => acc + e.kcal, 0);
        const totalProteinG = entries.reduce((acc, e) => acc + e.proteinG, 0);
        const nextFoods = [...existing.foods, ...entries];
        const nextDayKcal = nextFoods.reduce((s, f) => s + (f.kcal || 0), 0);
        const nextDayFat = nextFoods.reduce((s, f) => s + (f.fatG ?? 0), 0);
        const floor = effectiveCrashFloor(existing);

        let dinnerSkipped = existing.dinnerSkipped;
        let omadSealedAtIso = existing.omadSealedAtIso;
        let dinnerOutMode = existing.dinnerOutMode ?? false;
        let lateNightsSaved = state.lateNightsSaved;

        if (hasAbsRaid && !dinnerSkipped && nextDayKcal >= floor && nextDayFat >= FAT_FLOOR_G) {
          dinnerSkipped = true;
          omadSealedAtIso = omadSealedAtIso ?? new Date().toISOString();
          dinnerOutMode = false;
          lateNightsSaved += 1;
        }

        const nextGluttonyRaidXp =
          absBaseXp > 0
            ? (existing.xpLedger?.gluttonyRaidXp ?? 0) + absBaseXp
            : existing.xpLedger?.gluttonyRaidXp ??
              (existing.gluttonyRaidAwarded ? 50 : 0);

        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            dinnerSkipped,
            omadSealedAtIso,
            dinnerOutMode,
            gluttonyRaidAwarded: Boolean(existing.gluttonyRaidAwarded || hasAbsRaid),
            foods: nextFoods,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              foodSlotXp: prevSlotXp + slotDelta,
              gluttonyRaidXp: nextGluttonyRaidXp,
            },
          }),
        };
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });

        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          lateNightsSaved,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestFastingStreak: Math.max(
            state.bestFastingStreak ?? 0,
            streak.fastingStreak,
            bestHist.bestFastingStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return {
          xpAwarded,
          count: entries.length,
          totalKcal,
          totalProteinG,
          hasAbsRaid,
        };
      },

      repeatYesterdayMeals: (targetDateKey) => {
        const resolvedTarget = resolveTargetDateKey(targetDateKey);
        const yesterdayKey = shiftDateKey(resolvedTarget, -1);
        const yFoods = (get().days[yesterdayKey]?.foods ?? []).filter((f) => !f.isAbsRaid);
        if (yFoods.length === 0) {
          return { xpAwarded: 0, count: 0, totalKcal: 0, totalProteinG: 0 };
        }
        const batchItems = yFoods.map((f) => {
          const mult = f.multiplier && f.multiplier > 0 ? f.multiplier : 1;
          const baseLabel = f.label.replace(/\s*\(\d+(?:\.\d+)?x\)$/, "").trim();
          return {
            presetId: f.presetId,
            label: baseLabel,
            kcal: f.kcal / mult,
            proteinG: f.proteinG / mult,
            carbsG: f.carbsG !== undefined ? f.carbsG / mult : undefined,
            fatG: f.fatG !== undefined ? f.fatG / mult : undefined,
            fiberG: f.fiberG !== undefined ? f.fiberG / mult : undefined,
            multiplier: mult,
            slot: f.slot,
            spot: f.spot,
            isSeal: f.isSeal,
          };
        });
        const res = get().logFoodBatch(batchItems, undefined, resolvedTarget);
        return {
          xpAwarded: res.xpAwarded,
          count: res.count,
          totalKcal: res.totalKcal,
          totalProteinG: res.totalProteinG,
        };
      },

      updateFoodEntryMultiplier: (dateKey, entryId, nextMultiplier) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day) return;
        const cleanMult = Math.max(0.25, Math.round(nextMultiplier * 100) / 100);
        const idx = day.foods.findIndex((f) => f.id === entryId);
        if (idx === -1) return;

        const entry = day.foods[idx];
        const oldMult = entry.multiplier && entry.multiplier > 0 ? entry.multiplier : 1;
        const baseLabel = entry.label.replace(/\s*\(\d+(?:\.\d+)?x\)$/, "").trim();
        const nextLabel = cleanMult === 1 ? baseLabel : `${baseLabel} (${cleanMult}x)`;
        const updatedEntry: FoodLogEntry = {
          ...entry,
          label: nextLabel,
          kcal: Math.max(0, Math.round((entry.kcal / oldMult) * cleanMult)),
          proteinG: Math.max(0, Math.round((entry.proteinG / oldMult) * cleanMult)),
          ...(entry.carbsG !== undefined
            ? { carbsG: Math.max(0, Math.round((entry.carbsG / oldMult) * cleanMult)) }
            : {}),
          ...(entry.fatG !== undefined
            ? { fatG: Math.max(0, Math.round((entry.fatG / oldMult) * cleanMult)) }
            : {}),
          ...(entry.fiberG !== undefined
            ? { fiberG: Math.max(0, Math.round((entry.fiberG / oldMult) * cleanMult)) }
            : {}),
          multiplier: cleanMult,
        };
        const nextFoods = [...day.foods];
        nextFoods[idx] = updatedEntry;

        const draftDays: Record<string, DayRecord> = {
          ...state.days,
          [dateKey]: {
            ...day,
            foods: nextFoods,
          },
        };
        const reconciled = reconcileDailySweepAndStreaks(
          draftDays,
          state,
          dateKey,
          state.earnedXp
        );

        set({
          earnedXp: reconciled.earnedXp,
          goldDebt: reconciled.goldDebt,
          bestActiveStreak: reconciled.bestActiveStreak,
          bestFastingStreak: reconciled.bestFastingStreak,
          bestCombo: reconciled.bestCombo,
          lateNightsSaved: reconciled.lateNightsSaved,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: reconciled.days,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      saveCustomFood: (item) => {
        const state = get();
        const saved: SavedFoodItem = {
          id: makeId("sf"),
          label: item.label.trim() || "Saved Dish",
          spot: item.spot?.trim() || "My Saved Foods",
          kcal: Math.max(0, Math.round(item.kcal)),
          proteinG: Math.max(0, Math.round(item.proteinG)),
          ...(item.carbsG !== undefined ? { carbsG: Math.max(0, Math.round(item.carbsG)) } : {}),
          ...(item.fatG !== undefined ? { fatG: Math.max(0, Math.round(item.fatG)) } : {}),
          ...(item.fiberG !== undefined ? { fiberG: Math.max(0, Math.round(item.fiberG)) } : {}),
          defaultSlot: item.defaultSlot,
          createdAtIso: new Date().toISOString(),
        };
        set({
          savedFoods: [saved, ...(state.savedFoods ?? [])],
        });
        return saved;
      },

      deleteSavedFood: (id) => {
        const state = get();
        set({
          savedFoods: (state.savedFoods ?? []).filter((f) => f.id !== id),
        });
      },

      saveMealCombo: (label, entries) => {
        const cleanLabel = label.trim();
        const valid = (entries ?? []).filter((e) => !e.isAbsRaid && (e.kcal > 0 || e.proteinG > 0));
        if (!cleanLabel || valid.length === 0) return null;
        const state = get();
        const items = valid.map((e) => {
          const mult = e.multiplier && e.multiplier > 0 ? e.multiplier : 1;
          const baseName = e.label.replace(/\s*\(\d+(?:\.\d+)?x\)$/, "").trim();
          return {
            presetId: e.presetId,
            label: baseName,
            spot: e.spot,
            kcal: Math.round(e.kcal / mult),
            proteinG: Math.round(e.proteinG / mult),
            ...(e.fatG !== undefined ? { fatG: Math.round(e.fatG / mult) } : {}),
            ...(e.fiberG !== undefined ? { fiberG: Math.round(e.fiberG / mult) } : {}),
            multiplier: mult,
          };
        });
        const totalKcal = valid.reduce((s, e) => s + (e.kcal || 0), 0);
        const totalProteinG = valid.reduce((s, e) => s + (e.proteinG || 0), 0);
        const totalFatG = valid.reduce((s, e) => s + (e.fatG ?? 0), 0);
        const combo: SavedMealCombo = {
          id: makeId("cmb"),
          label: cleanLabel,
          items,
          totalKcal,
          totalProteinG,
          totalFatG,
          createdAtIso: new Date().toISOString(),
        };
        const deduped = (state.savedCombos ?? []).filter(
          (c) => c.label.toLowerCase() !== cleanLabel.toLowerCase()
        );
        set({
          savedCombos: [combo, ...deduped].slice(0, 12),
        });
        flushPendingStorageWrites();
        return combo;
      },

      deleteMealCombo: (comboId) => {
        set((s) => ({
          savedCombos: (s.savedCombos ?? []).filter((c) => c.id !== comboId),
        }));
      },

      logMealCombo: (comboId, slot = "lunch", targetDateKey) => {
        const combo = (get().savedCombos ?? []).find((c) => c.id === comboId);
        if (!combo || combo.items.length === 0) {
          return { count: 0, xpAwarded: 0 };
        }
        const res = get().logFoodBatch(
          combo.items.map((it) => ({
            presetId: it.presetId,
            label: it.label,
            spot: it.spot,
            kcal: it.kcal,
            proteinG: it.proteinG,
            fatG: it.fatG,
            fiberG: it.fiberG,
            multiplier: it.multiplier,
            slot,
          })),
          slot,
          targetDateKey
        );
        return { count: res.count, xpAwarded: res.xpAwarded };
      },

      setDayIntakeConfidence: (dateKey, status: IntakeConfidence) => {
        const key = resolveTargetDateKey(dateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const nextDay = bumpDayRevision({
          ...existing,
          intakeConfidence: status,
        });
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: nextDay,
          },
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      setLastHebeOrder: (prefs: HebeOrderPrefs) => {
        set({ lastHebeOrder: prefs });
        flushPendingStorageWrites();
      },

      setTodayDinnerOutMode: (enabled, targetDateKey) => {
        const key = targetDateKey ? resolveTargetDateKey(targetDateKey) : getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (enabled && existing.dinnerSkipped) {
          const patch = buildUnsealOmadPatch(
            {
              ...state,
              days: { ...state.days, [key]: existing },
            },
            key,
            { dinnerOutMode: true }
          );
          if (patch) {
            set(patch);
            flushPendingStorageWrites();
            fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
            return;
          }
        }
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: bumpDayRevision({
              ...existing,
              dinnerOutMode: enabled,
              dinnerSkipped: enabled ? false : existing.dinnerSkipped,
              flexWindowSealed: enabled ? existing.flexWindowSealed : false,
              flexSealedAtIso: enabled ? existing.flexSealedAtIso : undefined,
            }),
          },
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      updateWeeklyPlanDay: (day, patch) => {
        const state = get();
        const basePlan = state.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN;
        const currentDay = basePlan[day] ?? DEFAULT_WEEKLY_MEAL_PLAN[day];
        set({
          mealPlanVersion: 4,
          weeklyMealPlanCustomized: true,
          weeklyMealPlan: {
            ...DEFAULT_WEEKLY_MEAL_PLAN,
            ...basePlan,
            [day]: {
              ...currentDay,
              ...patch,
            },
          },
        });
      },

      resetWeeklyMealPlan: () => {
        set({
          weeklyMealPlan: DEFAULT_WEEKLY_MEAL_PLAN,
          weeklyMealPlanCustomized: false,
          mealPlanVersion: 4,
        });
      },

      addBook: (input) => {
        const state = get();
        const startPage = Math.max(0, Math.round(input.currentPage ?? 0));
        const totalPages =
          input.totalPages && input.totalPages > 0
            ? Math.round(input.totalPages)
            : undefined;
        const item: BookItem = {
          id: makeId("bk"),
          title: input.title.trim() || "Untitled Book",
          author: input.author?.trim() || undefined,
          currentPage: startPage,
          totalPages,
          status:
            totalPages && startPage >= totalPages ? "finished" : "reading",
          startedAtIso: new Date().toISOString(),
          finishedAtIso:
            totalPages && startPage >= totalPages
              ? new Date().toISOString()
              : undefined,
        };
        set({
          books: [item, ...(state.books ?? [])],
          activeBookId: item.id,
        });
        return item;
      },

      setActiveBook: (bookId) => {
        const state = get();
        const books = state.books ?? [];
        if (!books.some((b) => b.id === bookId)) return;
        set({
          activeBookId: bookId,
          books: books.map((b) =>
            b.id === bookId && b.status === "paused"
              ? { ...b, status: "reading" }
              : b
          ),
        });
      },

      updateBookMeta: (bookId, patch) => {
        const state = get();
        const books = state.books ?? [];
        set({
          books: books.map((b) => {
            if (b.id !== bookId) return b;
            const nextStatus = patch.status ?? b.status;
            const nextTotal =
              patch.totalPages !== undefined
                ? patch.totalPages > 0
                  ? Math.round(patch.totalPages)
                  : undefined
                : b.totalPages;
            return {
              ...b,
              title: patch.title !== undefined ? patch.title.trim() || b.title : b.title,
              author:
                patch.author !== undefined
                  ? patch.author.trim() || undefined
                  : b.author,
              totalPages: nextTotal,
              status: nextStatus,
              finishedAtIso:
                nextStatus === "finished"
                  ? b.finishedAtIso ?? new Date().toISOString()
                  : undefined,
            };
          }),
        });
      },

      deleteBook: (bookId) => {
        const state = get();
        const remaining = (state.books ?? []).filter((b) => b.id !== bookId);
        const nextActive =
          state.activeBookId === bookId
            ? remaining.find((b) => b.status === "reading")?.id ??
              remaining[0]?.id ??
              null
            : state.activeBookId;
        set({
          books: remaining,
          activeBookId: nextActive,
        });
      },

      logBookPage: (bookId, newPage, targetDateKey, opts) => {
        const state = get();
        const books = state.books ?? [];
        const book = books.find((b) => b.id === bookId);
        const key = resolveTargetDateKey(targetDateKey);
        const existing = state.days[key] ?? createEmptyDay(key);
        const minPages = state.readingMinPages || 5;
        const preserveCurrentPage = Boolean(opts?.preserveCurrentPage);

        if (!book) {
          return {
            pagesDelta: 0,
            todayPages: getDailyReadingPages(existing),
            floorJustCleared: false,
            xpAwarded: 0,
            finishedBook: false,
          };
        }

        const cleanPage = Math.max(0, Math.round(newPage));
        const pagesDelta = cleanPage - book.currentPage;
        if (pagesDelta === 0) {
          return {
            pagesDelta: 0,
            todayPages: getDailyReadingPages(existing),
            floorJustCleared: false,
            xpAwarded: 0,
            finishedBook: false,
          };
        }

        const entry: ReadingLogEntry = {
          id: makeId("rd"),
          timeIso: makeTimeIsoForDate(key),
          bookId: book.id,
          bookTitle: book.title,
          fromPage: book.currentPage,
          toPage: cleanPage,
          pagesDelta,
          ...(preserveCurrentPage ? { preserveCurrentPage: true } : {}),
        };

        const finishedBook =
          !preserveCurrentPage && Boolean(book.totalPages && cleanPage >= book.totalPages);
        const nextReadingLogs = [...(existing.readingLogs ?? []), entry];
        const nextDay: DayRecord = {
          ...existing,
          readingLogs: nextReadingLogs,
        };
        const todayPages = getDailyReadingPages(nextDay);

        let xpAwarded = 0;
        let floorJustCleared = false;
        let readingFloorXpAwarded = Boolean(existing.readingFloorXpAwarded);
        let readingFloorXp = existing.xpLedger?.readingFloorXp ?? (readingFloorXpAwarded ? 25 : 0);
        if (todayPages >= minPages && !readingFloorXpAwarded) {
          xpAwarded = 25;
          floorJustCleared = true;
          readingFloorXpAwarded = true;
          readingFloorXp = xpAwarded;
        }
        nextDay.readingFloorXpAwarded = readingFloorXpAwarded;
        nextDay.readingFocusPrimed =
          Boolean(existing.readingFocusPrimed) || todayPages >= minPages;
        nextDay.xpLedger = {
          ...(existing.xpLedger ?? {}),
          readingFloorXp,
        };

        const nowIso = new Date().toISOString();
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextDays = {
          ...state.days,
          [key]: bumpDayRevision(nextDay),
        };
        const bestHist = computeBestHistoricalStreaks(nextDays);
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: nextDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          books: preserveCurrentPage
            ? books
            : books.map((b) => {
                if (b.id !== book.id) return b;
                const nextStatus: BookStatus = finishedBook
                  ? "finished"
                  : b.status === "finished" && b.totalPages && cleanPage < b.totalPages
                    ? "reading"
                    : b.status === "paused"
                      ? "reading"
                      : b.status;
                return {
                  ...b,
                  currentPage: cleanPage,
                  status: nextStatus,
                  finishedAtIso: nextStatus === "finished" ? b.finishedAtIso ?? nowIso : undefined,
                };
              }),
          days: nextDays,
        });
        flushPendingStorageWrites();

        return {
          pagesDelta,
          todayPages,
          floorJustCleared,
          xpAwarded,
          finishedBook,
        };
      },

      logBookPagesDelta: (bookId, deltaPages, targetDateKey, opts) => {
        const state = get();
        const book = (state.books ?? []).find((b) => b.id === bookId);
        const key = resolveTargetDateKey(targetDateKey);
        if (!book) {
          const existing = state.days[key];
          return {
            pagesDelta: 0,
            todayPages: getDailyReadingPages(existing),
            floorJustCleared: false,
            xpAwarded: 0,
            finishedBook: false,
          };
        }
        return get().logBookPage(bookId, book.currentPage + deltaPages, key, opts);
      },

      removeReadingEntry: (dateKey, entryId) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day || !day.readingLogs?.length) return;
        const target = day.readingLogs.find((r) => r.id === entryId);
        if (!target) return;

        const nextLogs = day.readingLogs.filter((r) => r.id !== entryId);
        const books = state.books ?? [];
        const updatedBooks = target.preserveCurrentPage
          ? books
          : books.map((b) => {
              if (b.id !== target.bookId) return b;
              const revertedPage =
                b.currentPage === target.toPage
                  ? Math.max(0, target.fromPage)
                  : Math.max(0, b.currentPage - target.pagesDelta);
              const nextStatus: BookStatus =
                b.status === "finished" && b.totalPages && revertedPage < b.totalPages
                  ? "reading"
                  : b.status;
              return {
                ...b,
                currentPage: revertedPage,
                status: nextStatus,
                finishedAtIso: nextStatus === "finished" ? b.finishedAtIso : undefined,
              };
            });

        const minPages = state.readingMinPages || 5;
        const remainingPages = nextLogs.reduce((s, r) => s + r.pagesDelta, 0);
        let readingFloorXpAwarded = Boolean(day.readingFloorXpAwarded);
        let readingFloorXp = day.xpLedger?.readingFloorXp ?? (readingFloorXpAwarded ? 25 : 0);
        let xpDeduct = 0;
        if (remainingPages < minPages && readingFloorXpAwarded) {
          xpDeduct = readingFloorXp > 0 ? readingFloorXp : 25;
          readingFloorXpAwarded = false;
          readingFloorXp = 0;
        }

        const draftDays: Record<string, DayRecord> = {
          ...state.days,
          [dateKey]: {
            ...day,
            readingFloorXpAwarded,
            readingFocusPrimed: remainingPages >= minPages,
            readingLogs: nextLogs,
            xpLedger: {
              ...(day.xpLedger ?? {}),
              readingFloorXp,
            },
          },
        };
        const reconciled = reconcileDailySweepAndStreaks(
          draftDays,
          state,
          dateKey,
          Math.max(0, state.earnedXp - xpDeduct)
        );

        set({
          books: updatedBooks,
          earnedXp: reconciled.earnedXp,
          goldDebt: reconciled.goldDebt,
          bestActiveStreak: reconciled.bestActiveStreak,
          bestFastingStreak: reconciled.bestFastingStreak,
          bestCombo: reconciled.bestCombo,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: reconciled.days,
        });
        flushPendingStorageWrites();
      },

      removeFoodEntry: (dateKey, entryId) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day) return;
        const target = day.foods.find((f) => f.id === entryId);
        if (!target) return;

        const nextFoods = day.foods.filter((f) => f.id !== entryId);
        const hasAbsLeft = nextFoods.some((f) => Boolean(f.isAbsRaid));
        const prevSlotXp =
          day.xpLedger?.foodSlotXp ?? countNonAbsFoodSlotXp(day.foods);
        const nextSlotXp = countNonAbsFoodSlotXp(nextFoods);
        const slotDeduct = Math.max(0, prevSlotXp - nextSlotXp);

        let raidDeduct = 0;
        let gluttonyRaidAwarded = day.gluttonyRaidAwarded;
        let gluttonyRaidXp =
          day.xpLedger?.gluttonyRaidXp ?? (day.gluttonyRaidAwarded ? 50 : 0);
        if (day.gluttonyRaidAwarded && !hasAbsLeft) {
          gluttonyRaidAwarded = false;
          raidDeduct = gluttonyRaidXp > 0 ? gluttonyRaidXp : 50;
          gluttonyRaidXp = 0;
        }
        let dinnerSkipped = day.dinnerSkipped;
        let omadSealedAtIso = day.omadSealedAtIso;
        if (target.isAbsRaid && !hasAbsLeft && !day.earlySealXpAwarded && dinnerSkipped) {
          dinnerSkipped = false;
          omadSealedAtIso = undefined;
        }
        const xpDeduct = slotDeduct + raidDeduct;

        const draftDays: Record<string, DayRecord> = {
          ...state.days,
          [dateKey]: {
            ...day,
            dinnerSkipped,
            omadSealedAtIso,
            gluttonyRaidAwarded,
            foods: nextFoods,
            xpLedger: {
              ...(day.xpLedger ?? {}),
              foodSlotXp: nextSlotXp,
              gluttonyRaidXp,
            },
          },
        };
        const reconciled = reconcileDailySweepAndStreaks(
          draftDays,
          state,
          dateKey,
          Math.max(0, state.earnedXp - xpDeduct)
        );

        set({
          earnedXp: reconciled.earnedXp,
          goldDebt: reconciled.goldDebt,
          lateNightsSaved: reconciled.lateNightsSaved,
          bestActiveStreak: reconciled.bestActiveStreak,
          bestFastingStreak: reconciled.bestFastingStreak,
          bestCombo: reconciled.bestCombo,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: reconciled.days,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      lockDinnerSkip: () => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.dinnerSkipped && !existing.dinnerOutMode) {
          return { xpAwarded: 0, alreadyLocked: true };
        }
        const totals = getDailyTotals(existing, state.kcalTarget, state.proteinTargetG);
        const floor = effectiveCrashFloor(existing);
        // OMAD Seal locked below effectiveCrashFloor (1500/1650 debloat) or 50g fat
        if (totals.kcal < floor || totals.fatG < FAT_FLOOR_G) {
          return { xpAwarded: 0, alreadyLocked: false };
        }

        const xpAwarded = existing.earlySealXpAwarded ? 0 : applyMonarchXpBonus(30, state);
        const nextOmadEarlySealXp = existing.earlySealXpAwarded
          ? existing.xpLedger?.omadEarlySealXp ?? 30
          : xpAwarded;
        const lateNightsDelta = existing.dinnerSkipped ? 0 : 1;
        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            dinnerSkipped: true,
            omadSealedAtIso: existing.omadSealedAtIso ?? new Date().toISOString(),
            dinnerOutMode: false,
            earlySealXpAwarded: true,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              omadEarlySealXp: nextOmadEarlySealXp,
            },
          }),
        };
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          lateNightsSaved: state.lateNightsSaved + lateNightsDelta,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          lateNightsSaved: state.lateNightsSaved + lateNightsDelta,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestFastingStreak: Math.max(
            state.bestFastingStreak ?? 0,
            streak.fastingStreak,
            bestHist.bestFastingStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        flushPendingStorageWrites();
        playOmadSeal();
        emitVfx({ kind: "omad_seal", tone: "cyan" });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyLocked: false };
      },

      lockFuelWindow: (targetDateKey) => {
        const key = targetDateKey ? resolveTargetDateKey(targetDateKey) : getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const mode: "omad" | "flex" = existing.dinnerOutMode ? "flex" : "omad";
        const alreadyLocked =
          mode === "flex"
            ? Boolean(existing.flexWindowSealed)
            : Boolean(existing.dinnerSkipped && !existing.dinnerOutMode);
        if (alreadyLocked) {
          return { xpAwarded: 0, alreadyLocked: true, mode };
        }
        const totals = getDailyTotals(existing, state.kcalTarget, state.proteinTargetG);
        const floor = effectiveCrashFloor(existing);
        if (totals.kcal < floor || totals.fatG < FAT_FLOOR_G) {
          return { xpAwarded: 0, alreadyLocked: false, mode };
        }

        const xpAwarded = existing.earlySealXpAwarded ? 0 : applyMonarchXpBonus(30, state);
        const nextOmadEarlySealXp = existing.earlySealXpAwarded
          ? existing.xpLedger?.omadEarlySealXp ?? 30
          : xpAwarded;
        const wasCounted = Boolean(existing.dinnerSkipped || existing.flexWindowSealed);
        const lateNightsDelta = wasCounted ? 0 : 1;
        const nowIso = new Date().toISOString();

        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            dinnerSkipped: mode === "omad",
            omadSealedAtIso: mode === "omad" ? existing.omadSealedAtIso ?? nowIso : existing.omadSealedAtIso,
            dinnerOutMode: mode === "flex",
            flexWindowSealed: mode === "flex",
            flexSealedAtIso: mode === "flex" ? existing.flexSealedAtIso ?? nowIso : existing.flexSealedAtIso,
            earlySealXpAwarded: true,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              omadEarlySealXp: nextOmadEarlySealXp,
            },
          }),
        };
        const streak = computeStreakAndCombo(updatedDays);
        const bestHist = computeBestHistoricalStreaks(updatedDays);
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          lateNightsSaved: state.lateNightsSaved + lateNightsDelta,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          lateNightsSaved: state.lateNightsSaved + lateNightsDelta,
          bestActiveStreak: Math.max(
            state.bestActiveStreak ?? 0,
            streak.activeStreak,
            bestHist.bestActiveStreak
          ),
          bestFastingStreak: Math.max(
            state.bestFastingStreak ?? 0,
            streak.fastingStreak,
            bestHist.bestFastingStreak
          ),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay, bestHist.bestCombo),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        flushPendingStorageWrites();
        playOmadSeal();
        emitVfx({ kind: "omad_seal", tone: mode === "flex" ? "violet" : "cyan" });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyLocked: false, mode };
      },

      unlockDinnerSkip: (targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key];
        if (!existing || (!existing.dinnerSkipped && !existing.flexWindowSealed)) return;
        const patch = buildUnsealOmadPatch(state, key);
        if (!patch) return;
        set(patch);
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      unsealOmad: (targetDateKey) => {
        get().unlockDinnerSkip(targetDateKey);
      },

      claimDailyQuestSweep: () => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.dailyQuestSweepXpAwarded) {
          return { xpAwarded: 0, alreadyClaimed: true };
        }
        const totals = getDailyTotals(existing, state.kcalTarget, state.proteinTargetG);
        const questStatus = computeDailyQuestStatus(
          existing,
          totals,
          state.readingMinPages || 5,
          state.stepTarget || 12000
        );
        if (!questStatus.allDone) {
          return { xpAwarded: 0, alreadyClaimed: false };
        }
        const xpAwarded = applyMonarchXpBonus(50, state);
        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            dailyQuestSweepXpAwarded: true,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              dailyQuestSweepXp: xpAwarded,
            },
          }),
        };
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        flushPendingStorageWrites();
        emitVfx({ kind: "set_lock_spark", tone: "gold", label: `+${xpAwarded} XP` });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyClaimed: false };
      },

      logScaleWeight: (kg, bodyFatPct = null, bodyWaterPct = null, targetDateKey, opts) => {
        const clamped = Math.round(Math.max(40, Math.min(220, kg)) * 10) / 10;
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);

        const cleanBf =
          bodyFatPct !== null && bodyFatPct !== undefined && bodyFatPct > 0
            ? Math.round(bodyFatPct * 10) / 10
            : existing.bodyFatPct ?? state.bodyFatPct;
        const cleanBw =
          bodyWaterPct !== null && bodyWaterPct !== undefined && bodyWaterPct > 0
            ? Math.round(bodyWaterPct * 10) / 10
            : existing.bodyWaterPct ?? state.bodyWaterPct;

        const alreadyAwarded =
          Boolean(existing.scaleWeightXpAwarded) || existing.scaleWeightKg !== null;
        const xpAwarded = alreadyAwarded ? 0 : 15;

        const resolvedManualOverride =
          opts?.manualOverride === false
            ? existing.manualWeightOverride
            : typeof opts?.manualOverride === "number"
              ? opts.manualOverride
              : clamped;

        const nextDays: Record<string, DayRecord> = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            scaleWeightKg: clamped,
            bodyFatPct: cleanBf,
            bodyWaterPct: cleanBw,
            manualWeightOverride: resolvedManualOverride,
            impedanceOhm:
              opts?.impedanceOhm !== undefined ? opts.impedanceOhm : existing.impedanceOhm,
            scaleWeightXpAwarded: existing.scaleWeightXpAwarded || xpAwarded > 0,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              scaleWeightXp:
                (existing.xpLedger?.scaleWeightXp ?? 0) + xpAwarded,
            },
          }),
        };

        const reconciled = reconcileWeightAndRecords({
          ...state,
          days: nextDays,
          rawWeight: clamped,
        });

        set({
          ...reconciled,
          bodyFatPct: cleanBf,
          bodyWaterPct: cleanBw,
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });

        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return { ema: reconciled.weightEma, raw: clamped, xpAwarded };
      },

      removeScaleWeight: (targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key];
        if (!existing || existing.scaleWeightKg === null) return;

        const xpToDeduct =
          existing.xpLedger?.scaleWeightXp ??
          (existing.scaleWeightXpAwarded ? 15 : 0);

        const nextDays: Record<string, DayRecord> = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            scaleWeightKg: null,
            manualWeightOverride: undefined,
            scaleWeightXpAwarded: false,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              scaleWeightXp: 0,
            },
          }),
        };
        const reconciled = reconcileWeightAndRecords({
          ...state,
          days: nextDays,
        });
        const minXp = computeMinimumEarnedXpFromDays(nextDays);

        set({
          ...reconciled,
          earnedXp: Math.max(minXp, Math.max(0, state.earnedXp - xpToDeduct)),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        flushPendingStorageWrites();
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      logWaistCm: (cm, targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        if (cm !== null && (!Number.isFinite(cm) || cm < 50 || cm > 180)) {
          return {
            ok: false,
            waistCm: state.days[key]?.waistCm ?? null,
            latestWaistCm: state.latestWaistCm ?? null,
          };
        }
        const cleanCm = cm === null ? null : Math.round(cm * 10) / 10;
        const existing = state.days[key] ?? createEmptyDay(key);
        const nextDays: Record<string, DayRecord> = {
          ...state.days,
          [key]: {
            ...existing,
            waistCm: cleanCm,
          },
        };
        const waistTrend = computeWaistTrend(nextDays);
        set({
          latestWaistCm: waistTrend.latestCm,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return {
          ok: true,
          waistCm: cleanCm,
          latestWaistCm: waistTrend.latestCm,
        };
      },

      setSamsungSteps: (steps, allowLower = false) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const nextSteps = allowLower
          ? Math.max(0, Math.round(steps))
          : Math.max(existing.samsungSteps ?? 0, Math.round(steps));

        let xpAwarded = 0;
        let steps10kAwarded = existing.steps10kAwarded ?? false;
        let steps15kAwarded = existing.steps15kAwarded ?? false;
        let nextSteps10kXp = existing.xpLedger?.steps10kXp ?? (steps10kAwarded ? 30 : 0);
        let nextSteps15kXp = existing.xpLedger?.steps15kXp ?? (steps15kAwarded ? 15 : 0);

        if (nextSteps >= 10000 && !steps10kAwarded) {
          steps10kAwarded = true;
          xpAwarded += 30;
          nextSteps10kXp = 30;
        }
        if (nextSteps >= 15000 && !steps15kAwarded) {
          steps15kAwarded = true;
          xpAwarded += 15;
          nextSteps15kXp = 15;
        }

        const updatedDays = {
          ...state.days,
          [key]: bumpDayRevision({
            ...existing,
            samsungSteps: nextSteps,
            pendingStepReset: allowLower ? true : existing.pendingStepReset,
            steps10kAwarded,
            steps15kAwarded,
            xpLedger: {
              ...(existing.xpLedger ?? {}),
              steps10kXp: nextSteps10kXp,
              steps15kXp: nextSteps15kXp,
            },
          }),
        };
        const nextEarnedXp = state.earnedXp + xpAwarded;
        const nextGoldDebt = computeSyncedGoldDebt({
          ...state,
          earnedXp: nextEarnedXp,
          days: updatedDays,
        });
        set({
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return { xpAwarded };
      },

      setWebhookUrl: (webhookUrl) => set({ webhookUrl }),

      setLedgerSheetId: (ledgerSheetId) => set({ ledgerSheetId }),

      setSyncToken: (syncToken) => set({ syncToken }),

      setTargets: (patch) =>
        set((s) => ({
          kcalTarget:
            patch.kcalTarget !== undefined
              ? Math.max(MIN_TARGET_KCAL, Math.min(3500, Math.round(patch.kcalTarget)))
              : s.kcalTarget,
          proteinTargetG:
            patch.proteinTargetG !== undefined
              ? Math.max(100, Math.min(260, Math.round(patch.proteinTargetG)))
              : s.proteinTargetG,
          stepTarget:
            patch.stepTarget !== undefined
              ? Math.max(4000, Math.min(30000, Math.round(patch.stepTarget)))
              : s.stepTarget,
          readingMinPages:
            patch.readingMinPages !== undefined
              ? Math.max(1, Math.min(100, Math.round(patch.readingMinPages)))
              : s.readingMinPages,
        })),

      syncWithLedger: async () => {
        if (inFlightSync) return inFlightSync;

        const runSync = async (): Promise<{ ok: boolean; message: string }> => {
          const state = get();
          const url = state.webhookUrl.trim();
          if (!url) {
            return { ok: false, message: "Paste your MONARCH_LEDGER Apps Script Web App URL in Profile first." };
          }
          if (typeof window === "undefined") {
            return { ok: false, message: "Sync runs in browser only." };
          }

          const todayKey = getTodayKey();
          const datesToPush = selectDatesToPush(state, todayKey);
          const pushedRevisions: Record<string, number> = {};
          for (const dt of datesToPush) {
            pushedRevisions[dt] = state.days[dt]?.dayRevision ?? 0;
          }
          const pushDays = datesToPush.map((dt) => {
            const day = state.days[dt] ?? createEmptyDay(dt);
            const totals = getDailyTotals(day, state.kcalTarget, state.proteinTargetG);
            return {
              date: dt,
              rawWeightKg: day.scaleWeightKg,
              weightEmaKg: state.weightEma,
              bodyFatPct: day.bodyFatPct,
              bodyWaterPct: day.bodyWaterPct,
              samsungSteps: day.samsungSteps ?? 0,
              resetSteps: Boolean(day.pendingStepReset),
              kcalTotal: totals.kcal,
              proteinG: totals.proteinG,
              dinnerSkipped: day.dinnerSkipped,
              workoutsCount:
                day.workouts.length +
                (day.workouts.length === 0 && day.survivalFloorCleared ? 1 : 0),
              benchBestE1rmKg: state.benchBest.e1rm,
              readingPages: getDailyReadingPages(day),
            };
          });

          const workoutEvents: Array<{
            date: string;
            workoutId: string;
            timeIso: string;
            split: string;
            arena: string;
            gateRank: string;
            effort: string;
            exerciseKey: string;
            exerciseName: string;
            muscleGroup: string;
            setNumber: number;
            weightKg: number;
            reps: number;
            restAfterSec: number | "";
            bestE1rm: number;
            tonnageKg: number;
          }> = [];
          const mealEvents: Array<{
            date: string;
            mealId: string;
            timeIso: string;
            slot: string;
            label: string;
            spot: string;
            kcal: number;
            proteinG: number;
            multiplier: number;
          }> = [];

          for (const dt of datesToPush) {
            const day = state.days[dt];
            if (!day) continue;
            for (const wo of day.workouts ?? []) {
              for (const ex of wo.exercises ?? []) {
                for (const st of ex.sets ?? []) {
                  workoutEvents.push({
                    date: dt,
                    workoutId: wo.id,
                    timeIso: wo.timeIso,
                    split: wo.split,
                    arena: wo.arena,
                    gateRank: wo.gateRank,
                    effort: wo.effort ?? "",
                    exerciseKey: ex.key,
                    exerciseName: ex.name,
                    muscleGroup: ex.muscleGroup,
                    setNumber: st.setNumber,
                    weightKg: st.weightKg,
                    reps: st.reps,
                    restAfterSec: st.restAfterSec ?? "",
                    bestE1rm: ex.bestE1rm,
                    tonnageKg: ex.tonnageKg,
                  });
                }
              }
            }
            for (const fd of day.foods ?? []) {
              mealEvents.push({
                date: dt,
                mealId: fd.id,
                timeIso: fd.timeIso,
                slot: fd.slot ?? "",
                label: fd.label,
                spot: fd.spot ?? "",
                kcal: fd.kcal,
                proteinG: fd.proteinG,
                multiplier: fd.multiplier ?? 1,
              });
            }
          }

          try {
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                source: "monarch_pwa",
                reason: "two_way_sync",
                token: state.syncToken?.trim() || undefined,
                days: pushDays,
                workoutEvents,
                mealEvents,
              }),
              redirect: "follow",
            });
            if (!res.ok) {
              const errMsg = `HTTP ${res.status} from Apps Script.`;
              set({ lastSyncError: errMsg });
              return { ok: false, message: errMsg };
            }
            const json = (await res.json()) as {
              ok?: boolean;
              error?: string;
              syncedAt?: string;
              todayMetrics?: {
                date: string;
                rawWeightKg?: number | null;
                weightEmaKg?: number | null;
                bodyFatPct?: number | null;
                bodyWaterPct?: number | null;
                samsungSteps?: number;
                hcStepsLive?: boolean;
                swimSportMin?: number;
                sleepHours?: number | null;
              } | null;
              recentMetrics?: Array<{
                date: string;
                rawWeightKg?: number | null;
                weightEmaKg?: number | null;
                bodyFatPct?: number | null;
                bodyWaterPct?: number | null;
                samsungSteps?: number;
                hcStepsLive?: boolean;
                swimSportMin?: number;
                sleepHours?: number | null;
              }>;
              coachOverrides?: {
                coach_banner?: string;
                step_target?: number;
                protein_floor_g?: number;
                kcal_target?: number;
              };
            };

            if (!json?.ok) {
              const errMsg = json?.error || "Apps Script returned error response.";
              set({ lastSyncError: errMsg });
              return { ok: false, message: errMsg };
            }

            const latest = get();
            const mergedDays = { ...latest.days };
            let bonusXp = 0;
            let nextBf = latest.bodyFatPct;
            let nextBw = latest.bodyWaterPct;
            const nativeMode = isNativeApk();

            const incoming = [
              ...(json.recentMetrics ?? []),
              ...(json.todayMetrics ? [json.todayMetrics] : []),
            ];

            for (const m of incoming) {
              if (!m || !m.date || m.date < EPOCH_START_DATE) continue;
              const cur = mergedDays[m.date] ?? createEmptyDay(m.date);
              const isLive = Boolean(m.hcStepsLive);
              const steps = nativeMode
                ? cur.pendingStepReset
                  ? Math.max(0, m.samsungSteps ?? 0)
                  : Math.max(cur.samsungSteps ?? 0, m.samsungSteps ?? 0)
                : isLive || cur.pendingStepReset
                  ? Math.max(0, m.samsungSteps ?? 0)
                  : Math.max(cur.samsungSteps ?? 0, m.samsungSteps ?? 0);
              let s10 = cur.steps10kAwarded ?? false;
              let s15 = cur.steps15kAwarded ?? false;
              if (steps >= 10000 && !s10) {
                s10 = true;
                bonusXp += 30;
              }
              if (steps >= 15000 && !s15) {
                s15 = true;
                bonusXp += 15;
              }

              const validIncomingKg =
                typeof m.rawWeightKg === "number" && m.rawWeightKg >= 40
                  ? m.rawWeightKg
                  : null;
              const localValidKg =
                typeof cur.scaleWeightKg === "number" && cur.scaleWeightKg >= 40
                  ? cur.scaleWeightKg
                  : null;
              const rawKg =
                cur.manualWeightOverride && localValidKg !== null
                  ? localValidKg
                  : nativeMode
                    ? localValidKg ?? validIncomingKg
                    : validIncomingKg ?? cur.scaleWeightKg ?? null;
              const bf = m.bodyFatPct ?? cur.bodyFatPct ?? null;
              const bw = m.bodyWaterPct ?? cur.bodyWaterPct ?? null;
              const sleepHrs = m.sleepHours ?? cur.sleepHours ?? null;

              mergedDays[m.date] = {
                ...cur,
                samsungSteps: steps,
                hcStepsLive: isLive,
                pendingStepReset: false,
                steps10kAwarded: s10,
                steps15kAwarded: s15,
                scaleWeightKg: rawKg,
                bodyFatPct: bf,
                bodyWaterPct: bw,
                swimSportMin: m.swimSportMin ?? cur.swimSportMin,
                sleepHours: sleepHrs,
              };

              if (m.date === todayKey || (rawKg !== null && m.date >= (json.todayMetrics?.date || todayKey))) {
                if (bf !== null) nextBf = bf;
                if (bw !== null) nextBw = bw;
              }
            }

            const reconciled = reconcileWeightAndRecords({
              ...latest,
              days: mergedDays,
            });

            const rawBanner = String(json.coachOverrides?.coach_banner || "").trim();
            const coachBanner =
              rawBanner && rawBanner === (latest.dismissedBannerText || "")
                ? ""
                : rawBanner;
            const stepTarget =
              Number(json.coachOverrides?.step_target) > 0
                ? Number(json.coachOverrides?.step_target)
                : latest.stepTarget;
            const proteinTargetG =
              Number(json.coachOverrides?.protein_floor_g) >= 100
                ? Math.round(Number(json.coachOverrides?.protein_floor_g))
                : latest.proteinTargetG;
            const kcalTarget =
              Number(json.coachOverrides?.kcal_target) >= MIN_TARGET_KCAL
                ? Math.round(Number(json.coachOverrides?.kcal_target))
                : Math.max(MIN_TARGET_KCAL, latest.kcalTarget);

            const nextEarnedXp = Math.max(
              latest.earnedXp + bonusXp,
              computeMinimumEarnedXpFromDays(mergedDays)
            );

            set({
              days: mergedDays,
              ...reconciled,
              earnedXp: nextEarnedXp,
              bodyFatPct: nextBf,
              bodyWaterPct: nextBw,
              coachBanner,
              stepTarget,
              proteinTargetG,
              kcalTarget,
              pendingSyncDates: latest.pendingSyncDates.filter(
                (d) => !datesToPush.includes(d)
              ),
              syncedDateKeys: Array.from(
                new Set([...(latest.syncedDateKeys ?? []), ...datesToPush])
              ),
              pushedRevisionByDate: {
                ...(latest.pushedRevisionByDate ?? {}),
                ...pushedRevisions,
              },
              lastSyncedAt: json.syncedAt || new Date().toISOString(),
              lastSyncError: null,
            });

            return { ok: true, message: "2-Way Sync complete." };
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : "Network sync failed (queued offline).";
            set({ lastSyncError: errMsg });
            return {
              ok: false,
              message: errMsg,
            };
          }
        };

        inFlightSync = runSync().finally(() => {
          inFlightSync = null;
        });
        return inFlightSync;
      },

      applyHealthConnectSync: (payload) => {
        if (!payload || !payload.ok) {
          const msg = payload?.error || "Health Connect sync failed.";
          set({ lastHcSyncSummary: msg });
          return { ok: false, daysUpdated: 0, sportsAdded: 0, message: msg };
        }

        const latest = get();
        const todayKey = getTodayKey();
        const merged = mergeHealthConnectPayload(latest, payload, { todayKey });
        const reconciled = reconcileWeightAndRecords({
          ...latest,
          days: merged.nextDays,
        });
        const nextEarnedXp = Math.max(
          latest.earnedXp + merged.addedXp,
          computeMinimumEarnedXpFromDays(merged.nextDays)
        );
        const syncedAt = payload.syncedAt || new Date().toISOString();
        const nextGoldDebt = computeSyncedGoldDebt({
          ...latest,
          ...reconciled,
          days: merged.nextDays,
          earnedXp: nextEarnedXp,
          bodyFatPct: merged.nextBodyFatPct,
          breathGuard: merged.nextBreathGuard,
        });

        set({
          days: merged.nextDays,
          ...reconciled,
          earnedXp: nextEarnedXp,
          goldDebt: nextGoldDebt,
          bodyFatPct: merged.nextBodyFatPct,
          breathGuard: merged.nextBreathGuard,
          pendingSyncDates: Array.from(
            new Set([...(latest.pendingSyncDates ?? []), ...merged.updatedDates])
          ),
          lastHcSyncAt: syncedAt,
          lastHcSyncSummary: merged.message,
        });
        flushPendingStorageWrites();

        const nowMs = Date.now();
        const elapsedSinceBackupMs = nowMs - lastAutoBackupMs;
        const hasMeaningfulChange = merged.sportsAdded > 0 || merged.weightAddedOrUpdated;
        const shouldBackup = hasMeaningfulChange
          ? elapsedSinceBackupMs > 60_000
          : merged.daysUpdated > 0 && elapsedSinceBackupMs > 15 * 60 * 1000;

        if (
          shouldBackup &&
          typeof window !== "undefined" &&
          latest.webhookUrl.trim() &&
          (typeof navigator === "undefined" || navigator.onLine)
        ) {
          lastAutoBackupMs = nowMs;
          fireBackupIfConfigured(latest.webhookUrl, get().backupSnapshotToLedger);
        }

        return {
          ok: true,
          daysUpdated: merged.daysUpdated,
          sportsAdded: merged.sportsAdded,
          message: merged.message,
        };
      },

      backupSnapshotToLedger: async () => {
        if (inFlightSync) {
          await inFlightSync.catch(() => {});
        }
        const state = get();
        const url = state.webhookUrl.trim();
        if (!url) {
          return { ok: false, message: "Configure Apps Script Web App URL first." };
        }
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "backup_snapshot",
              token: state.syncToken?.trim() || undefined,
              snapshotJson: serializePersistedState(state, { includeSecrets: false }),
            }),
            redirect: "follow",
          });
          if (!res.ok) {
            const errMsg = `HTTP ${res.status}`;
            set({ lastSyncError: errMsg });
            return { ok: false, message: errMsg };
          }
          const json = (await res.json()) as { ok?: boolean; error?: string; chunks?: number };
          if (!json.ok) {
            const errMsg = json.error || "Cloud backup failed.";
            set({ lastSyncError: errMsg });
            return { ok: false, message: errMsg };
          }
          lastAutoBackupMs = Date.now();
          set({ lastCloudBackupAt: new Date().toISOString(), lastSyncError: null });
          return {
            ok: true,
            message: `Full state backed up to MONARCH_LEDGER (${json.chunks || 1} chunk).`,
          };
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "Cloud backup failed.";
          set({ lastSyncError: errMsg });
          return {
            ok: false,
            message: errMsg,
          };
        }
      },

      restoreSnapshotFromLedger: async () => {
        const localBefore = get();
        const url = localBefore.webhookUrl.trim();
        if (!url) {
          return { ok: false, message: "Configure Apps Script Web App URL first." };
        }
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "restore_snapshot",
              token: localBefore.syncToken?.trim() || undefined,
            }),
            redirect: "follow",
          });
          if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
          const json = (await res.json()) as {
            ok?: boolean;
            error?: string;
            snapshotJson?: string;
            backedUpAt?: string;
          };
          if (!json.ok || !json.snapshotJson) {
            return { ok: false, message: json.error || "No cloud backup found." };
          }
          const imported = get().importJson(json.snapshotJson);
          if (!imported.ok) {
            return { ok: false, message: imported.error || "Invalid cloud snapshot." };
          }

          const restoredState = get();
          const merged = mergeRestoredSnapshotWithLocal(restoredState, localBefore);
          if (merged.changed || (localBefore.lastHcSyncAt && !restoredState.lastHcSyncAt)) {
            const withMigration = migrateV364ToV40({
              ...restoredState,
              days: merged.mergedDays,
              exerciseLogs: merged.mergedExerciseLogs,
              benchBest: merged.mergedBenchBest,
            });
            const reconciled = reconcileWeightAndRecords(withMigration);
            const minXp = computeMinimumEarnedXpFromDays(withMigration.days);
            set({
              ...withMigration,
              ...reconciled,
              earnedXp: Math.max(withMigration.earnedXp, minXp),
              lastHcSyncAt: restoredState.lastHcSyncAt ?? localBefore.lastHcSyncAt,
              lastHcSyncSummary:
                restoredState.lastHcSyncSummary ?? localBefore.lastHcSyncSummary,
            });
            flushPendingStorageWrites();
          }

          return {
            ok: true,
            message: `Restored full state from ${json.backedUpAt?.slice(0, 16) || "MONARCH_LEDGER"}.`,
          };
        } catch (err) {
          return {
            ok: false,
            message: err instanceof Error ? err.message : "Cloud restore failed.",
          };
        }
      },

      exportJson: () => serializePersistedState(get(), { includeSecrets: true, pretty: true }),

      importJson: (raw) => {
        try {
          const parsed = JSON.parse(raw) as Partial<MonarchPersistedState>;
          if (!parsed || typeof parsed !== "object" || !parsed.days) {
            return { ok: false, error: "Invalid Monarch JSON payload." };
          }
          const filteredDays: Record<string, DayRecord> = {};
          for (const [dt, rec] of Object.entries(parsed.days ?? {})) {
            if (dt >= EPOCH_START_DATE && rec) {
              filteredDays[dt] = rec;
            }
          }
          const currentStore = get();
          const combined: MonarchPersistedState = {
            ...INITIAL_PERSISTED_STATE,
            ...parsed,
            days: filteredDays,
            webhookUrl:
              parsed.webhookUrl?.trim() ||
              currentStore.webhookUrl?.trim() ||
              DEFAULT_WEBHOOK_URL.trim(),
            ledgerSheetId:
              parsed.ledgerSheetId?.trim() ||
              currentStore.ledgerSheetId?.trim() ||
              DEFAULT_LEDGER_SHEET_ID.trim(),
            syncToken:
              parsed.syncToken?.trim() ||
              currentStore.syncToken?.trim() ||
              DEFAULT_SYNC_TOKEN.trim(),
            split: normalizeSplitId(parsed.split as unknown as string),
            gateRank: normalizeGateRankId(parsed.gateRank as unknown as string),
            mesocycleBlock: parsed.mesocycleBlock === "block_2" ? "block_2" : "block_1",
            exerciseLogs: parsed.exerciseLogs ?? INITIAL_PERSISTED_STATE.exerciseLogs,
            exerciseNotes:
              parsed.exerciseNotes && typeof parsed.exerciseNotes === "object"
                ? parsed.exerciseNotes
                : {},
            latestWaistCm:
              typeof parsed.latestWaistCm === "number" &&
              parsed.latestWaistCm >= 50 &&
              parsed.latestWaistCm <= 180
                ? parsed.latestWaistCm
                : computeWaistTrend(parsed.days).latestCm,
            savedFoods: Array.isArray(parsed.savedFoods)
              ? parsed.savedFoods
              : INITIAL_PERSISTED_STATE.savedFoods,
            savedCombos: Array.isArray(parsed.savedCombos)
              ? parsed.savedCombos
              : INITIAL_PERSISTED_STATE.savedCombos,
            lastSplitResetWeekKey:
              typeof parsed.lastSplitResetWeekKey === "string"
                ? parsed.lastSplitResetWeekKey
                : null,
            weeklyMealPlan: parsed.weeklyMealPlan
              ? { ...DEFAULT_WEEKLY_MEAL_PLAN, ...parsed.weeklyMealPlan }
              : INITIAL_PERSISTED_STATE.weeklyMealPlan,
            weeklyMealPlanCustomized: Boolean(parsed.weeklyMealPlanCustomized),
            mealPlanVersion:
              typeof parsed.mealPlanVersion === "number" ? parsed.mealPlanVersion : 4,
            books: Array.isArray(parsed.books)
              ? parsed.books
              : INITIAL_PERSISTED_STATE.books,
            activeBookId:
              typeof parsed.activeBookId === "string" || parsed.activeBookId === null
                ? parsed.activeBookId
                : null,
            readingMinPages:
              typeof parsed.readingMinPages === "number" && parsed.readingMinPages > 0
                ? parsed.readingMinPages
                : 5,
            statAllocations:
              parsed.statAllocations && typeof parsed.statAllocations === "object"
                ? parsed.statAllocations
                : {},
            extractedShadowIds: Array.isArray(parsed.extractedShadowIds)
              ? parsed.extractedShadowIds
              : ["igris"],
            ariseQueue: dedupeAriseQueue(parsed.ariseQueue),
            lastDebriefWeekKey:
              typeof parsed.lastDebriefWeekKey === "string"
                ? parsed.lastDebriefWeekKey
                : undefined,
            equippedTitleId:
              typeof parsed.equippedTitleId === "string"
                ? parsed.equippedTitleId
                : "awakened_hunter",
            activeThemeId:
              parsed.activeThemeId === "blood_igris" ||
              parsed.activeThemeId === "shadow_violet" ||
              parsed.activeThemeId === "white_flame" ||
              parsed.activeThemeId === "monarch_cyan"
                ? parsed.activeThemeId
                : "monarch_cyan",
            unlockedThemeIds:
              Array.isArray(parsed.unlockedThemeIds) && parsed.unlockedThemeIds.length > 0
                ? Array.from(new Set<SystemThemeId>(["monarch_cyan", ...parsed.unlockedThemeIds]))
                : ["monarch_cyan"],
            goldSpent:
              typeof parsed.goldSpent === "number" && Number.isFinite(parsed.goldSpent) && parsed.goldSpent >= 0
                ? Math.round(parsed.goldSpent)
                : 0,
            storePurchases: Array.isArray(parsed.storePurchases)
              ? parsed.storePurchases
              : [],
            kcalTarget:
              typeof parsed.kcalTarget === "number" && parsed.kcalTarget >= MIN_TARGET_KCAL
                ? parsed.kcalTarget
                : Math.max(MIN_TARGET_KCAL, parsed.kcalTarget ?? 1800),
            proteinTargetG:
              typeof parsed.proteinTargetG === "number" && parsed.proteinTargetG >= 100
                ? parsed.proteinTargetG
                : 165,
            xpCurveMigratedV4: parsed.xpCurveMigratedV4 === true,
          };
          const cleaned = migrateV364ToV40(
            applyShadowStateReset(
              applyNov30Dec2HistoryBackfill(
                applyDec2BadmintonBackfill(applyDec1BbqBackfill(applyNov30CleanStart(combined)))
              )
            )
          );
          const minXp = computeMinimumEarnedXpFromDays(cleaned.days);
          const safeCleaned =
            cleaned.earnedXp < minXp ? { ...cleaned, earnedXp: minXp } : cleaned;
          const reconciled = reconcileWeightAndRecords(safeCleaned);
          set({
            ...safeCleaned,
            ...reconciled,
          });
          flushPendingStorageWrites();
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to parse JSON.",
          };
        }
      },
    }),
    {
      name: "monarch-v2-state",
      storage: createJSONStorage(() => monarchIdbStorage),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<MonarchPersistedState> | undefined) ?? {};
        return {
          ...currentState,
          ...persisted,
          ariseQueue: dedupeAriseQueue(persisted.ariseQueue),
          v4LedgerMigrated: persisted.v4LedgerMigrated === true,
          xpCurveMigratedV4: persisted.xpCurveMigratedV4 === true,
        };
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.applyMigrationsIfNeeded();
          setAudioMuted(Boolean(state.audioMuted));
          setHapticMode(state.hapticMode ?? "full");
          setMasterVolume(state.masterVolume ?? 0.85);
          // Never wipe an existing user-configured webhookUrl, sheetId, or syncToken
          if (!state.webhookUrl?.trim() && DEFAULT_WEBHOOK_URL.trim()) {
            state.setWebhookUrl(DEFAULT_WEBHOOK_URL.trim());
          }
          if (!state.ledgerSheetId?.trim() && DEFAULT_LEDGER_SHEET_ID.trim()) {
            state.setLedgerSheetId(DEFAULT_LEDGER_SHEET_ID.trim());
          }
          if (!state.syncToken?.trim() && DEFAULT_SYNC_TOKEN.trim()) {
            state.setSyncToken(DEFAULT_SYNC_TOKEN.trim());
          }
          // Only upgrade default weekly meal plan if user has NOT customized it
          if (
            !state.weeklyMealPlan ||
            !state.weeklyMealPlan.mon ||
            (!state.weeklyMealPlanCustomized && (state.mealPlanVersion ?? 1) < 4)
          ) {
            state.resetWeeklyMealPlan();
          }
          const cleanSplit = normalizeSplitId(state.split as unknown as string);
          const cleanRank = normalizeGateRankId(state.gateRank as unknown as string);
          if (cleanSplit !== state.split) state.setSplit(cleanSplit);
          if (cleanRank !== state.gateRank) state.setGateRank(cleanRank);
          if (state.activeSession) {
            const normSessSplit = normalizeSplitId(
              state.activeSession.split as unknown as string
            );
            const normSessRank = normalizeGateRankId(
              state.activeSession.gateRank as unknown as string
            );
            if (
              normSessSplit !== state.activeSession.split ||
              normSessRank !== state.activeSession.gateRank
            ) {
              state.discardActiveSession();
            }
          }
        }
        state?.setHasHydrated(true);
      },
      partialize: (state): MonarchPersistedState => ({
        epochResetVersion: state.epochResetVersion ?? EPOCH_RESET_VERSION,
        backfilledDec1BbqNation: Boolean(state.backfilledDec1BbqNation),
        backfilledDec2Badminton: Boolean(state.backfilledDec2Badminton),
        backfilledNov30Dec2History: Boolean(state.backfilledNov30Dec2History),
        shadowStateResetV1: Boolean(state.shadowStateResetV1),
        v4LedgerMigrated: Boolean(state.v4LedgerMigrated),
        xpCurveMigratedV4: Boolean(state.xpCurveMigratedV4),
        context: state.context,
        split: state.split,
        arena: state.arena,
        gateRank: state.gateRank,
        mesocycleBlock: state.mesocycleBlock ?? "block_1",
        lowMana: state.lowMana,
        debloatMode: state.debloatMode,
        legacyXp: state.legacyXp,
        legacyWorkouts: state.legacyWorkouts,
        earnedXp: state.earnedXp,
        totalPrs: state.totalPrs,
        weightEma: state.weightEma,
        rawWeight: state.rawWeight,
        bestWeightEma: state.bestWeightEma,
        slainBossIds: state.slainBossIds ?? [],
        bodyFatPct: state.bodyFatPct,
        bodyWaterPct: state.bodyWaterPct,
        latestWaistCm: state.latestWaistCm ?? null,
        kcalTarget: Math.max(MIN_TARGET_KCAL, state.kcalTarget || 1800),
        proteinTargetG: state.proteinTargetG || 165,
        stepTarget: state.stepTarget || 12000,
        coachBanner: state.coachBanner,
        dismissedBannerText: state.dismissedBannerText ?? "",
        ledgerSheetId: state.ledgerSheetId,
        syncToken: state.syncToken ?? "",
        lastSyncedAt: state.lastSyncedAt,
        lastHcSyncAt: state.lastHcSyncAt ?? null,
        lastHcSyncSummary: state.lastHcSyncSummary ?? null,
        lastCloudBackupAt: state.lastCloudBackupAt ?? null,
        lastAutoContextDate: state.lastAutoContextDate ?? null,
        pendingSyncDates: state.pendingSyncDates,
        syncedDateKeys: state.syncedDateKeys ?? [],
        pushedRevisionByDate: state.pushedRevisionByDate ?? {},
        benchBest: state.benchBest,
        exerciseLogs: state.exerciseLogs,
        exerciseNotes: state.exerciseNotes ?? {},
        lastDeloadDate: state.lastDeloadDate ?? null,
        lateNightsSaved: state.lateNightsSaved,
        bestActiveStreak: state.bestActiveStreak ?? 0,
        bestFastingStreak: state.bestFastingStreak ?? 0,
        bestCombo: state.bestCombo ?? 0,
        webhookUrl: state.webhookUrl,
        swappedExercises: state.swappedExercises,
        activeSession: state.activeSession,
        savedFoods: state.savedFoods ?? [],
        weeklyMealPlan: state.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN,
        weeklyMealPlanCustomized: Boolean(state.weeklyMealPlanCustomized),
        mealPlanVersion: state.mealPlanVersion ?? 4,
        books: state.books ?? [],
        activeBookId: state.activeBookId ?? null,
        readingMinPages: state.readingMinPages || 5,
        statAllocations: state.statAllocations ?? {},
        extractedShadowIds: state.extractedShadowIds ?? ["igris"],
        shadowGrades: state.shadowGrades ?? { igris: 1 },
        lastDebriefWeekKey: state.lastDebriefWeekKey,
        equippedTitleId: state.equippedTitleId ?? "awakened_hunter",
        activeThemeId: state.activeThemeId ?? "monarch_cyan",
        unlockedThemeIds:
          Array.isArray(state.unlockedThemeIds) && state.unlockedThemeIds.length > 0
            ? Array.from(new Set<SystemThemeId>(["monarch_cyan", ...state.unlockedThemeIds]))
            : ["monarch_cyan"],
        goldSpent: Math.max(0, Math.round(state.goldSpent ?? 0)),
        goldDebt: Math.max(0, Math.round(state.goldDebt ?? 0)),
        storePurchases: Array.isArray(state.storePurchases) ? state.storePurchases : [],
        lastTdeeCheckinDate: state.lastTdeeCheckinDate ?? null,
        redGateByWeek: state.redGateByWeek ?? {},
        amnestyBlocks: state.amnestyBlocks ?? 2,
        lastAmnestyDate: state.lastAmnestyDate ?? null,
        lastAcknowledgedLevel: state.lastAcknowledgedLevel,
        lastAcknowledgedJob: state.lastAcknowledgedJob,
        hasUnseenStatusUnlock: Boolean(state.hasUnseenStatusUnlock),
        breathGuard: state.breathGuard ?? { active: false },
        audioMuted: Boolean(state.audioMuted),
        hapticMode: state.hapticMode ?? "full",
        masterVolume: state.masterVolume ?? 0.85,
        consumableWhetstoneCount: Math.max(0, state.consumableWhetstoneCount ?? 0),
        consumableShadowBannerCount: Math.max(0, state.consumableShadowBannerCount ?? 0),
        consumableRedGateKeyCount: Math.max(0, state.consumableRedGateKeyCount ?? 0),
        activeRedGateKeyChallenge: state.activeRedGateKeyChallenge ?? null,
        abyssalCycle: Math.max(0, state.abyssalCycle ?? 0),
        lastStorageError: state.lastStorageError ?? null,
        days: state.days,
      }),
    }
  )
);

if (typeof window !== "undefined") {
  setStorageErrorCallback((err) => {
    useMonarchStore.setState({ lastStorageError: err });
  });
}
