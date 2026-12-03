"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  SYSTEM_STORE_ITEMS,
  computeMovementBossDamage,
  computePlayerIdentity,
  computeWorkoutBossDamage,
  type SystemThemeId,
} from "./boss-engine";
import {
  autoDetectContext,
  CONTEXTS,
  DEFAULT_WEEKLY_MEAL_PLAN,
  FOOD_PRESETS,
  GATE_RANKS,
} from "./monarch-catalog";
import {
  DEFAULT_EMA_ALPHA,
  recomputeWeightTrend,
  shiftDateKey,
} from "./weight-engine";
import { isNativeApk } from "./native-bridge";
import type {
  ActiveSetDraft,
  ActiveWorkoutSession,
  BonusExerciseDraft,
  BookItem,
  BookStatus,
  DayRecord,
  ExerciseProgress,
  FoodLogEntry,
  LoggedExerciseDetail,
  LoggedSetDetail,
  MonarchPersistedState,
  MonarchStore,
  MovementLogEntry,
  ReadingLogEntry,
  SavedFoodItem,
  StorePurchaseEntry,
  WorkoutLogSummary,
} from "./store/types";
import {
  EPOCH_BASELINE_KG,
  EPOCH_RESET_VERSION,
  EPOCH_START_DATE,
  MOVEMENT_PRESETS,
  applyMonarchXpBonus,
  computeStreakAndCombo,
  computeWaistTrend,
  computeWeeklyTraining,
  computeWorkoutClock,
  createEmptyDay,
  epley1Rm,
  evaluateShadowExtractions,
  getAvailableStatPoints,
  getDailyReadingPages,
  getDailyTotals,
  getTodayKey,
  isReliableBenchPrSet,
  makeTimeIsoForDate,
  normalizeGateRankId,
  normalizeSplitId,
  resolveTargetDateKey,
  syncBossSlainIds,
} from "./store/selectors";

export * from "./store/types";
export * from "./store/selectors";
export * from "./boss-engine";

// ============================================================
// IndexedDB Storage with Graceful localStorage Fallback
// ============================================================

const DB_NAME = "monarch-system-v2";
const STORE_NAME = "kv";
const STORAGE_WRITE_DEBOUNCE_MS = 250;

const pendingWrites = new Map<string, string>();
const writeTimers = new Map<string, ReturnType<typeof setTimeout>>();
let flushListenersRegistered = false;
let idbPromise: Promise<IDBDatabase> | null = null;

interface MonarchStorageEnvelope {
  __monarchEnvelope: 1;
  savedAtMs: number;
  raw: string;
}

export function encodeStorageEnvelope(raw: string, savedAtMs: number = Date.now()): string {
  const env: MonarchStorageEnvelope = {
    __monarchEnvelope: 1,
    savedAtMs,
    raw,
  };
  return JSON.stringify(env);
}

export function decodeStorageEnvelope(
  stored: string | null | undefined
): { savedAtMs: number; raw: string } | null {
  if (typeof stored !== "string" || !stored) return null;
  try {
    const parsed = JSON.parse(stored) as Partial<MonarchStorageEnvelope>;
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.__monarchEnvelope === 1 &&
      typeof parsed.raw === "string"
    ) {
      return {
        savedAtMs:
          typeof parsed.savedAtMs === "number" && Number.isFinite(parsed.savedAtMs)
            ? parsed.savedAtMs
            : 0,
        raw: parsed.raw,
      };
    }
  } catch {
    // Legacy plain JSON string fallback
  }
  return { savedAtMs: 0, raw: stored };
}

function openIdb(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        idbPromise = null;
      };
      db.onerror = () => {
        idbPromise = null;
      };
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        idbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      idbPromise = null;
      reject(req.error);
    };
  });

  return idbPromise;
}

async function persistIdbNow(name: string, enveloped: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).put(enveloped, name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // localStorage fallback already persisted synchronously
  }
}

export function flushPendingStorageWrites(): void {
  if (typeof window === "undefined") return;
  for (const timer of writeTimers.values()) {
    clearTimeout(timer);
  }
  writeTimers.clear();
  if (pendingWrites.size === 0) return;
  const snapshot = Array.from(pendingWrites.entries());
  pendingWrites.clear();
  for (const [name, enveloped] of snapshot) {
    try {
      window.localStorage.setItem(name, enveloped);
    } catch {
      // ignore quota/private mode error
    }
    void persistIdbNow(name, enveloped);
  }
}

function ensureFlushListeners(): void {
  if (typeof window === "undefined" || flushListenersRegistered) return;
  flushListenersRegistered = true;
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        flushPendingStorageWrites();
      }
    });
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", flushPendingStorageWrites);
    window.addEventListener("beforeunload", flushPendingStorageWrites);
  }
}

const monarchIdbStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof window === "undefined") return null;
    if (pendingWrites.has(name)) {
      return decodeStorageEnvelope(pendingWrites.get(name))?.raw ?? null;
    }

    let idbRaw: string | null = null;
    try {
      const db = await openIdb();
      idbRaw = await new Promise<string | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(name);
        req.onsuccess = () => resolve((req.result as string) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      idbRaw = null;
    }

    let lsRaw: string | null = null;
    try {
      lsRaw = window.localStorage.getItem(name);
    } catch {
      lsRaw = null;
    }

    const idbDecoded = decodeStorageEnvelope(idbRaw);
    const lsDecoded = decodeStorageEnvelope(lsRaw);
    if (idbDecoded && lsDecoded) {
      return idbDecoded.savedAtMs >= lsDecoded.savedAtMs
        ? idbDecoded.raw
        : lsDecoded.raw;
    }
    if (idbDecoded) return idbDecoded.raw;
    if (lsDecoded) return lsDecoded.raw;
    return null;
  },
  setItem: async (name: string, value: string): Promise<void> => {
    if (typeof window === "undefined") return;
    ensureFlushListeners();
    const enveloped = encodeStorageEnvelope(value);
    try {
      window.localStorage.setItem(name, enveloped);
    } catch {
      // ignore quota/private mode error
    }
    pendingWrites.set(name, enveloped);
    const existing = writeTimers.get(name);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      writeTimers.delete(name);
      const latest = pendingWrites.get(name);
      if (latest !== undefined) {
        pendingWrites.delete(name);
        void persistIdbNow(name, latest);
      }
    }, STORAGE_WRITE_DEBOUNCE_MS);
    writeTimers.set(name, timer);
  },
  removeItem: async (name: string): Promise<void> => {
    if (typeof window === "undefined") return;
    const existing = writeTimers.get(name);
    if (existing) {
      clearTimeout(existing);
      writeTimers.delete(name);
    }
    pendingWrites.delete(name);
    try {
      window.localStorage.removeItem(name);
    } catch {
      // ignore
    }
    try {
      const db = await openIdb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const req = tx.objectStore(STORE_NAME).delete(name);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // ignore
    }
  },
};

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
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
  storePurchases: [],
  days: {},
};

export function computeMinimumEarnedXpFromDays(days: Record<string, DayRecord>): number {
  let earnedXp = 0;
  for (const dt of Object.keys(days ?? {}).sort()) {
    const d = days[dt];
    if (!d) continue;
    for (const wo of d.workouts ?? []) {
      earnedXp += wo.xpAwarded ?? 0;
    }
    if ((d.workouts?.length ?? 0) === 0 && d.survivalFloorCleared) {
      earnedXp += 35;
    }
    for (const mv of d.movements ?? []) {
      earnedXp += mv.xpAwarded ?? 0;
    }
    const hasMv10 = (d.movements ?? []).some((m) => m.kind === "steps_10k");
    const hasMv15 = (d.movements ?? []).some((m) => m.kind === "steps_15k");
    if ((d.steps10kAwarded || (d.samsungSteps ?? 0) >= 10000) && !hasMv10) {
      earnedXp += 30;
    }
    if ((d.steps15kAwarded || (d.samsungSteps ?? 0) >= 15000) && !hasMv15) {
      earnedXp += 15;
    }
    if ((d.foods?.length ?? 0) > 0) {
      earnedXp += d.foods.length * 20 + (d.gluttonyRaidAwarded ? 75 : 0);
    }
    if (d.earlySealXpAwarded) earnedXp += 30;
    if (d.readingFloorXpAwarded) earnedXp += 20;
    const rit = d.ritualXpAwarded;
    if (rit?.water) earnedXp += 5;
    if (rit?.electrolytes) earnedXp += 5;
    if (rit?.creatine) earnedXp += 5;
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
    if (d.dinnerSkipped) lateNightsSaved += 1;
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
  const streak = computeStreakAndCombo(keptDays);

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
    bestActiveStreak: streak.activeStreak,
    bestFastingStreak: streak.fastingStreak,
    bestCombo: streak.comboDay,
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
  const streak = computeStreakAndCombo(updatedDays);

  return {
    ...state,
    backfilledDec1BbqNation: true,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
    bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, streak.fastingStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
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
  const streak = computeStreakAndCombo(updatedDays, today);

  return {
    ...state,
    backfilledDec2Badminton: true,
    earnedXp: (state.earnedXp ?? 0) + spec.xp,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
    pendingSyncDates: enqueuePending(state.pendingSyncDates ?? [], DEC2_BADMINTON_DATE),
    days: updatedDays,
  };
}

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
      xpAwarded: 175,
    });
  } else {
    nov30Workouts = nov30Workouts.map((w) =>
      w.id === "wo_94290b99" && (w.tonnageKg === undefined || w.tonnageKg === null)
        ? { ...w, tonnageKg: 10500 }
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
      xpAwarded: 120,
    });
  } else {
    dec2Workouts = dec2Workouts.map((w) =>
      w.id === "wo_937884ab" && (w.tonnageKg === undefined || w.tonnageKg === null)
        ? { ...w, tonnageKg: 11500 }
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
    earnedXp: Math.max(state.earnedXp ?? 0, minXp),
    days: updatedDays,
  };
}

export function applyShadowStateReset(state: MonarchPersistedState): MonarchPersistedState {
  if (state.shadowStateResetV1) {
    return state;
  }

  const streak = computeStreakAndCombo(state.days ?? {});
  return {
    ...state,
    shadowStateResetV1: true,
    lowMana: false,
    gateRank: state.gateRank === "low_mana_rir2" ? "regular" : state.gateRank,
    debloatMode: false,
    swappedExercises: {},
    lastDeloadDate: null,
    bestActiveStreak: streak.activeStreak,
    bestFastingStreak: streak.fastingStreak,
    bestCombo: streak.comboDay,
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
  const streak = computeStreakAndCombo(state.days);

  return {
    weightEma,
    rawWeight,
    bestWeightEma,
    slainBossIds,
    bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
    bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, streak.fastingStreak),
    bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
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
          const migrated = applyShadowStateReset(
            applyNov30Dec2HistoryBackfill(
              applyDec2BadmintonBackfill(applyDec1BbqBackfill(applyNov30CleanStart(s)))
            )
          );
          const minXp = computeMinimumEarnedXpFromDays(migrated.days);
          return migrated.earnedXp < minXp
            ? { ...migrated, earnedXp: minXp }
            : migrated;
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
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: { ...existing, restDay: nextRest },
          },
        });
        return { isRest: nextRest };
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
        const nextDone = !Boolean(existing[field]);
        const prevRitualXp = existing.ritualXpAwarded ?? {};
        const alreadyXp = Boolean(prevRitualXp[kind]);
        const xpAwarded = nextDone && !alreadyXp ? 5 : 0;

        set({
          earnedXp: state.earnedXp + xpAwarded,
          days: {
            ...state.days,
            [key]: {
              ...existing,
              [field]: nextDone,
              ...(kind === "water" ? { waterLiters: nextDone ? 4 : 0 } : {}),
              ritualXpAwarded: {
                ...prevRitualXp,
                [kind]: alreadyXp || nextDone,
              },
            },
          },
        });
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
        const alreadyXp = Boolean(prevRitualXp.water);
        const xpAwarded = waterDone && !alreadyXp ? applyMonarchXpBonus(15, state) : 0;

        set({
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: {
              ...existing,
              waterLiters: next,
              waterDone,
              ritualXpAwarded: {
                ...prevRitualXp,
                water: alreadyXp || waterDone,
              },
            },
          },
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
        const nextPurchases = [...(state.storePurchases ?? []), purchase];

        if (item.category === "theme" && item.themeId) {
          existingThemes.add(item.themeId);
          set({
            goldSpent: nextGoldSpent,
            storePurchases: nextPurchases,
            unlockedThemeIds: Array.from(existingThemes),
            activeThemeId: item.themeId,
          });
        } else if (item.id === "pass_guilt_free_feast") {
          const key = getTodayKey();
          const existing = state.days[key] ?? createEmptyDay(key);
          set({
            goldSpent: nextGoldSpent,
            storePurchases: nextPurchases,
            pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
            days: {
              ...state.days,
              [key]: {
                ...existing,
                dinnerOutMode: true,
                dinnerSkipped: false,
              },
            },
          });
        } else if (item.id === "pass_recovery_spa") {
          const key = getTodayKey();
          const existing = state.days[key] ?? createEmptyDay(key);
          set({
            goldSpent: nextGoldSpent,
            storePurchases: nextPurchases,
            pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
            days: {
              ...state.days,
              [key]: {
                ...existing,
                restDay: true,
              },
            },
          });
        } else {
          set({
            goldSpent: nextGoldSpent,
            storePurchases: nextPurchases,
          });
        }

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

      clearSurvivalFloor: () => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.survivalFloorCleared || existing.workouts.length > 0) {
          return { xpAwarded: 0, alreadyCleared: true };
        }
        const xpAwarded = applyMonarchXpBonus(35, state);
        const updatedDays = {
          ...state.days,
          [key]: { ...existing, survivalFloorCleared: true, restDay: false },
        };
        const streak = computeStreakAndCombo(updatedDays);
        set({
          earnedXp: state.earnedXp + xpAwarded,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        fireWebhookIfConfigured(get().webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyCleared: false };
      },

      clearPenaltyQuest: (choice) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.penaltyQuestCleared) {
          return { xpAwarded: 0, alreadyCleared: true };
        }

        const xpAwarded = applyMonarchXpBonus(40, state);
        const nextDay: DayRecord = {
          ...existing,
          penaltyQuestCleared: true,
          penaltyQuestChoice: choice,
          restDay: false,
        };

        if (choice === "walk_10m") {
          const entry: MovementLogEntry = {
            id: makeId("mv"),
            timeIso: makeTimeIsoForDate(key),
            kind: "brisk_walk",
            label: "Penalty Quest: 10m+ Walk",
            grantsFlex: false,
            xpAwarded: 0,
          };
          nextDay.movements = [...(existing.movements ?? []), entry];
        } else if (choice === "pushups_20") {
          nextDay.survivalFloorCleared = true;
        } else if (choice === "hydration_4l") {
          nextDay.waterLiters = 4;
          nextDay.waterDone = true;
        }

        const updatedDays = {
          ...state.days,
          [key]: nextDay,
        };
        const streak = computeStreakAndCombo(updatedDays);
        set({
          earnedXp: state.earnedXp + xpAwarded,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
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
        set({ extractedShadowIds: merged });
        fireBackupIfConfigured(state.webhookUrl, get().backupSnapshotToLedger);
        return evaluation.newlyUnlocked;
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
        const isCombo = split === "ul_combo_a" || split === "ul_combo_b";
        let rawXp = isCombo ? Math.round(rankDef.baseXp * 1.5) : rankDef.baseXp;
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

        for (const item of entries) {
          if (!item.key || item.weightKg < 0 || item.reps <= 0) continue;
          const prev = nextExerciseLogs[item.key];
          const itemE1rm =
            item.weightKg > 0 ? epley1Rm(item.weightKg, item.reps) : item.reps;
          const isHeavyBenchItem =
            item.key === "cg_bench_heavy" || (Boolean(item.isBench) && item.key !== "cg_bench_vol");

          if (isHeavyBenchItem && item.weightKg > 0) {
            effBenchWeight = item.weightKg;
            effBenchReps = item.reps;
            newE1rm = itemE1rm;
            if (isReliableBenchPrSet(item.reps) && itemE1rm > nextBench.e1rm) {
              isPr = true;
              prsHit += 1;
              rawXp += 75;
              nextTotalPrs += 1;
              nextBench = {
                weightKg: item.weightKg,
                reps: item.reps,
                e1rm: itemE1rm,
                updatedAt: key,
              };
            }
          } else if (prev && itemE1rm > prev.bestE1rm) {
            prsHit += 1;
            rawXp += 25;
            if (item.weightKg > 0) {
              nextTotalPrs += 1;
            }
          }

          const beatBest = !prev || itemE1rm >= prev.bestE1rm;
          nextExerciseLogs[item.key] = {
            exerciseId: item.key,
            lastWeightKg: item.weightKg,
            lastReps: item.reps,
            allSetsAtCap: item.allSetsAtCap,
            bestWeightKg: beatBest ? item.weightKg : prev.bestWeightKg,
            bestReps: beatBest ? item.reps : prev.bestReps,
            bestE1rm: prev ? Math.max(prev.bestE1rm, itemE1rm) : itemE1rm,
            lastDate: key,
            sessionsCount: (prev?.sessionsCount ?? 0) + 1,
          };
        }

        const xpAwarded = applyMonarchXpBonus(rawXp, state, { isPr: isPr || prsHit > 0 });

        const clock =
          state.activeSession && isActiveSessionAliveForDate(state.activeSession, key)
            ? computeWorkoutClock(state.activeSession, Date.now())
            : null;
        const resolvedDurationMin =
          durationMin ?? (clock ? Math.max(1, Math.round(clock.elapsedWorkoutSec / 60)) : 0);
        const resolvedTotalRestSec = totalRestSec ?? (clock?.totalRestSec ?? 0);
        const resolvedAvgRestSec = avgRestSec !== undefined ? avgRestSec : (clock?.avgRestSec ?? null);

        const summary: WorkoutLogSummary = {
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
        };

        const dayProtein = (existing.foods ?? []).reduce(
          (sum, f) => sum + (f.proteinG || 0),
          0
        );
        const armorBroken = Boolean(existing.dinnerSkipped || dayProtein >= 140);
        const bossDamageDealt = computeWorkoutBossDamage(summary, armorBroken).damage;

        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            survivalFloorCleared: true,
            restDay: false,
            workouts: [...existing.workouts, summary],
          },
        };
        const weeklyAfter = computeWeeklyTraining(updatedDays);
        const nextSplit = weeklyAfter.nextCoreSplit;
        const streak = computeStreakAndCombo(updatedDays);

        set({
          split: nextSplit,
          earnedXp: state.earnedXp + xpAwarded,
          totalPrs: nextTotalPrs,
          benchBest: nextBench,
          exerciseLogs: nextExerciseLogs,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
          activeSession: null,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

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
        const nextDays: Record<string, DayRecord> = {
          ...state.days,
          [dateKey]: {
            ...day,
            survivalFloorCleared: nextWorkouts.length > 0 ? day.survivalFloorCleared : false,
            workouts: nextWorkouts,
          },
        };
        const minXp = computeMinimumEarnedXpFromDays(nextDays);
        const nextEarnedXp = Math.max(
          minXp,
          Math.max(0, state.earnedXp - (target.xpAwarded ?? 0))
        );
        const nextTotalPrs = Math.max(0, (state.totalPrs ?? 0) - (target.prsHit ?? 0));
        const streak = computeStreakAndCombo(nextDays);

        set({
          earnedXp: nextEarnedXp,
          totalPrs: nextTotalPrs,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: nextDays,
        });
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
            [dateKey]: {
              ...existing,
              workouts: nextWorkouts,
            },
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

        let rawXp = spec.xp;
        let bossDamageDealt = computeMovementBossDamage(kind);

        if (kind === "steps_10k") {
          nextSteps = Math.max(curSteps, 10000);
          if (steps10kAwarded) {
            rawXp = 0;
            bossDamageDealt = 0;
          } else {
            steps10kAwarded = true;
          }
        } else if (kind === "steps_15k") {
          nextSteps = Math.max(curSteps, 15000);
          if (steps15kAwarded) {
            rawXp = 0;
            bossDamageDealt = 0;
          } else if (steps10kAwarded) {
            rawXp = 15;
            bossDamageDealt =
              computeMovementBossDamage("steps_15k") -
              computeMovementBossDamage("steps_10k");
            steps15kAwarded = true;
          } else {
            steps10kAwarded = true;
            steps15kAwarded = true;
          }
        }

        const xpAwarded = rawXp > 0 ? applyMonarchXpBonus(rawXp, state) : 0;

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

        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            activeFlexKcal: nextFlex,
            samsungSteps: nextSteps,
            steps10kAwarded,
            steps15kAwarded,
            movements: [...existing.movements, entry],
          },
        };
        const streak = computeStreakAndCombo(updatedDays);

        set({
          earnedXp: state.earnedXp + xpAwarded,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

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

        set({
          earnedXp: Math.max(0, state.earnedXp - (target.xpAwarded ?? 0)),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: {
            ...state.days,
            [dateKey]: {
              ...day,
              activeFlexKcal: nextFlex,
              movements: nextMovements,
            },
          },
        });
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
        const spot = preset ? preset.spot : saved!.spot;
        const isAbsRaid = preset ? preset.tags.includes("abs_raid") : false;
        const isSeal = preset ? preset.tags.includes("seal") : slot === "seal";

        const entry: FoodLogEntry = {
          id: makeId("fd"),
          presetId: preset ? preset.id : saved!.id,
          timeIso: makeTimeIsoForDate(key),
          label: multiplier === 1 ? baseLabel : `${baseLabel} (${multiplier}x)`,
          kcal: Math.round(baseKcal * multiplier),
          proteinG: Math.round(baseProtein * multiplier),
          ...(baseCarbs !== undefined ? { carbsG: Math.round(baseCarbs * multiplier) } : {}),
          ...(baseFat !== undefined ? { fatG: Math.round(baseFat * multiplier) } : {}),
          multiplier,
          slot: slot ?? saved?.defaultSlot,
          isAbsRaid,
          isSeal,
          spot,
        };

        let rawXp = 20;
        let dinnerSkipped = existing.dinnerSkipped;
        let omadSealedAtIso = existing.omadSealedAtIso;
        let dinnerOutMode = existing.dinnerOutMode ?? false;
        let gluttonyRaidAwarded = existing.gluttonyRaidAwarded;
        let lateNightsSaved = state.lateNightsSaved;

        if (isAbsRaid) {
          if (!dinnerSkipped) {
            dinnerSkipped = true;
            omadSealedAtIso = omadSealedAtIso ?? new Date().toISOString();
            dinnerOutMode = false;
            lateNightsSaved += 1;
          }
          if (!gluttonyRaidAwarded) {
            gluttonyRaidAwarded = true;
            rawXp += 75;
          }
        }

        const xpAwarded = applyMonarchXpBonus(rawXp, state);
        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            dinnerSkipped,
            omadSealedAtIso,
            dinnerOutMode,
            gluttonyRaidAwarded,
            foods: [...existing.foods, entry],
          },
        };
        const streak = computeStreakAndCombo(updatedDays);

        set({
          earnedXp: state.earnedXp + xpAwarded,
          lateNightsSaved,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, streak.fastingStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return { xpAwarded, isAbsRaid, label: entry.label };
      },

      logCustomFood: (label, kcal, proteinG, slot, targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        const xpAwarded = applyMonarchXpBonus(15, state);
        const entry: FoodLogEntry = {
          id: makeId("fd"),
          timeIso: makeTimeIsoForDate(key),
          label: label.trim() || "Custom Meal",
          kcal: Math.max(0, Math.round(kcal)),
          proteinG: Math.max(0, Math.round(proteinG)),
          multiplier: 1,
          slot,
        };
        set({
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: {
              ...existing,
              foods: [...existing.foods, entry],
            },
          },
        });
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

        const entries: FoodLogEntry[] = items.map((item) => {
          const mult = Math.max(0.25, item.multiplier || 1);
          const cleanLabel = mult === 1 ? item.label : `${item.label} (${mult}x)`;
          return {
            id: makeId("fd"),
            presetId: item.presetId ?? item.savedFoodId,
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
            multiplier: mult,
            slot: item.slot ?? slot,
            isAbsRaid: Boolean(item.isAbsRaid),
            isSeal: Boolean(item.isSeal) || (item.slot ?? slot) === "seal",
            spot: item.spot,
          };
        });

        const totalKcal = entries.reduce((acc, e) => acc + e.kcal, 0);
        const totalProteinG = entries.reduce((acc, e) => acc + e.proteinG, 0);
        const hasAbsRaid = entries.some((e) => e.isAbsRaid);

        let rawXp = items.length >= 2 ? 25 : 20;
        let dinnerSkipped = existing.dinnerSkipped;
        let omadSealedAtIso = existing.omadSealedAtIso;
        let dinnerOutMode = existing.dinnerOutMode ?? false;
        let gluttonyRaidAwarded = existing.gluttonyRaidAwarded;
        let lateNightsSaved = state.lateNightsSaved;

        if (hasAbsRaid) {
          if (!dinnerSkipped) {
            dinnerSkipped = true;
            omadSealedAtIso = omadSealedAtIso ?? new Date().toISOString();
            dinnerOutMode = false;
            lateNightsSaved += 1;
          }
          if (!gluttonyRaidAwarded) {
            gluttonyRaidAwarded = true;
            rawXp += 75;
          }
        }

        const xpAwarded = applyMonarchXpBonus(rawXp, state);
        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            dinnerSkipped,
            omadSealedAtIso,
            dinnerOutMode,
            gluttonyRaidAwarded,
            foods: [...existing.foods, ...entries],
          },
        };
        const streak = computeStreakAndCombo(updatedDays);

        set({
          earnedXp: state.earnedXp + xpAwarded,
          lateNightsSaved,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, streak.fastingStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });

        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return {
          xpAwarded,
          count: entries.length,
          totalKcal,
          totalProteinG,
          hasAbsRaid,
        };
      },

      repeatYesterdayMeals: () => {
        const todayKey = getTodayKey();
        const yesterdayKey = shiftDateKey(todayKey, -1);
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
            multiplier: mult,
            slot: f.slot,
            spot: f.spot,
            isSeal: f.isSeal,
          };
        });
        const res = get().logFoodBatch(batchItems, undefined, todayKey);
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
          multiplier: cleanMult,
        };
        const nextFoods = [...day.foods];
        nextFoods[idx] = updatedEntry;

        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: {
            ...state.days,
            [dateKey]: {
              ...day,
              foods: nextFoods,
            },
          },
        });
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

      setTodayDinnerOutMode: (enabled) => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: {
              ...existing,
              dinnerOutMode: enabled,
              dinnerSkipped: enabled ? false : existing.dinnerSkipped,
            },
          },
        });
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

      logBookPage: (bookId, newPage) => {
        const state = get();
        const books = state.books ?? [];
        const book = books.find((b) => b.id === bookId);
        const key = getTodayKey();
        const existing = state.days[key] ?? createEmptyDay(key);
        const minPages = state.readingMinPages || 5;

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
          timeIso: new Date().toISOString(),
          bookId: book.id,
          bookTitle: book.title,
          fromPage: book.currentPage,
          toPage: cleanPage,
          pagesDelta,
        };

        const finishedBook = Boolean(book.totalPages && cleanPage >= book.totalPages);
        const nextReadingLogs = [...(existing.readingLogs ?? []), entry];
        const nextDay: DayRecord = {
          ...existing,
          readingLogs: nextReadingLogs,
        };
        const todayPages = getDailyReadingPages(nextDay);

        let xpAwarded = 0;
        let floorJustCleared = false;
        let readingFloorXpAwarded = Boolean(existing.readingFloorXpAwarded);
        if (todayPages >= minPages && !readingFloorXpAwarded) {
          xpAwarded = applyMonarchXpBonus(25, state);
          floorJustCleared = true;
          readingFloorXpAwarded = true;
        }
        nextDay.readingFloorXpAwarded = readingFloorXpAwarded;

        const nowIso = new Date().toISOString();
        set({
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          books: books.map((b) => {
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
          days: {
            ...state.days,
            [key]: nextDay,
          },
        });

        return {
          pagesDelta,
          todayPages,
          floorJustCleared,
          xpAwarded,
          finishedBook,
        };
      },

      logBookPagesDelta: (bookId, deltaPages) => {
        const state = get();
        const book = (state.books ?? []).find((b) => b.id === bookId);
        if (!book) {
          const existing = state.days[getTodayKey()];
          return {
            pagesDelta: 0,
            todayPages: getDailyReadingPages(existing),
            floorJustCleared: false,
            xpAwarded: 0,
            finishedBook: false,
          };
        }
        return get().logBookPage(bookId, book.currentPage + deltaPages);
      },

      removeReadingEntry: (dateKey, entryId) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day || !day.readingLogs?.length) return;
        const target = day.readingLogs.find((r) => r.id === entryId);
        if (!target) return;

        const nextLogs = day.readingLogs.filter((r) => r.id !== entryId);
        const books = state.books ?? [];
        const updatedBooks = books.map((b) => {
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

        set({
          books: updatedBooks,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: {
            ...state.days,
            [dateKey]: {
              ...day,
              readingLogs: nextLogs,
            },
          },
        });
      },

      removeFoodEntry: (dateKey, entryId) => {
        const state = get();
        const day = state.days[dateKey];
        if (!day) return;
        set({
          pendingSyncDates: enqueuePending(state.pendingSyncDates, dateKey),
          days: {
            ...state.days,
            [dateKey]: {
              ...day,
              foods: day.foods.filter((f) => f.id !== entryId),
            },
          },
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      lockDinnerSkip: () => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.dinnerSkipped && !existing.dinnerOutMode) {
          return { xpAwarded: 0, alreadyLocked: true };
        }
        const xpAwarded = existing.earlySealXpAwarded ? 0 : applyMonarchXpBonus(30, state);
        const lateNightsDelta = existing.earlySealXpAwarded ? 0 : 1;
        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            dinnerSkipped: true,
            omadSealedAtIso: existing.omadSealedAtIso ?? new Date().toISOString(),
            dinnerOutMode: false,
            earlySealXpAwarded: true,
          },
        };
        const streak = computeStreakAndCombo(updatedDays);
        set({
          earnedXp: state.earnedXp + xpAwarded,
          lateNightsSaved: state.lateNightsSaved + lateNightsDelta,
          bestActiveStreak: Math.max(state.bestActiveStreak ?? 0, streak.activeStreak),
          bestFastingStreak: Math.max(state.bestFastingStreak ?? 0, streak.fastingStreak),
          bestCombo: Math.max(state.bestCombo ?? 0, streak.comboDay),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyLocked: false };
      },

      unlockDinnerSkip: (targetDateKey) => {
        const key = resolveTargetDateKey(targetDateKey);
        const state = get();
        const existing = state.days[key];
        if (!existing || !existing.dinnerSkipped) return;

        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            dinnerSkipped: false,
            omadSealedAtIso: undefined,
          },
        };
        set({
          lateNightsSaved: Math.max(0, state.lateNightsSaved - 1),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
      },

      claimDailyQuestSweep: () => {
        const key = getTodayKey();
        const state = get();
        const existing = state.days[key] ?? createEmptyDay(key);
        if (existing.dailyQuestSweepXpAwarded) {
          return { xpAwarded: 0, alreadyClaimed: true };
        }
        const xpAwarded = applyMonarchXpBonus(50, state);
        const updatedDays = {
          ...state.days,
          [key]: {
            ...existing,
            dailyQuestSweepXpAwarded: true,
          },
        };
        set({
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: updatedDays,
        });
        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);
        return { xpAwarded, alreadyClaimed: false };
      },

      logScaleWeight: (kg, bodyFatPct = null, bodyWaterPct = null, targetDateKey) => {
        const clamped = Math.round(Math.max(45, Math.min(200, kg)) * 10) / 10;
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

        const nextDays: Record<string, DayRecord> = {
          ...state.days,
          [key]: {
            ...existing,
            scaleWeightKg: clamped,
            bodyFatPct: cleanBf,
            bodyWaterPct: cleanBw,
          },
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
          earnedXp: state.earnedXp + (existing.scaleWeightKg === null ? 15 : 0),
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: nextDays,
        });

        fireWebhookIfConfigured(state.webhookUrl, get().syncWithLedger);

        return { ema: reconciled.weightEma, raw: clamped };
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

        let rawXp = 0;
        let steps10kAwarded = existing.steps10kAwarded ?? false;
        let steps15kAwarded = existing.steps15kAwarded ?? false;

        if (nextSteps >= 10000 && !steps10kAwarded) {
          steps10kAwarded = true;
          rawXp += 30;
        }
        if (nextSteps >= 15000 && !steps15kAwarded) {
          steps15kAwarded = true;
          rawXp += 15;
        }

        const xpAwarded = rawXp > 0 ? applyMonarchXpBonus(rawXp, state) : 0;
        set({
          earnedXp: state.earnedXp + xpAwarded,
          pendingSyncDates: enqueuePending(state.pendingSyncDates, key),
          days: {
            ...state.days,
            [key]: {
              ...existing,
              samsungSteps: nextSteps,
              pendingStepReset: allowLower ? true : existing.pendingStepReset,
              steps10kAwarded,
              steps15kAwarded,
            },
          },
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
              ? Math.max(1450, Math.min(3500, Math.round(patch.kcalTarget)))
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
          const minAutoSyncDateKey = shiftDateKey(todayKey, -14);
          const recentLoggedDays = Object.keys(state.days ?? {}).filter((dt) => {
            if (dt < EPOCH_START_DATE || dt < minAutoSyncDateKey || dt > todayKey) {
              return false;
            }
            const d = state.days[dt];
            if (!d) return false;
            return (
              (d.workouts?.length ?? 0) > 0 ||
              (d.foods?.length ?? 0) > 0 ||
              (d.movements?.length ?? 0) > 0 ||
              (d.readingLogs?.length ?? 0) > 0 ||
              Boolean(d.survivalFloorCleared)
            );
          });
          const datesToPush = Array.from(
            new Set([...state.pendingSyncDates, ...recentLoggedDays, todayKey])
          ).sort();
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
              const rawKg = nativeMode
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
              Number(json.coachOverrides?.kcal_target) >= 1450
                ? Math.round(Number(json.coachOverrides?.kcal_target))
                : latest.kcalTarget;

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
        const mergedDays: Record<string, DayRecord> = { ...latest.days };
        let daysUpdated = 0;
        let sportsAdded = 0;
        let addedXp = 0;
        let weightAddedOrUpdated = false;
        let nextBodyFatPct = latest.bodyFatPct;
        let latestBfDate = "";

        for (const [dt, rec] of Object.entries(mergedDays)) {
          if (
            rec?.bodyFatPct !== null &&
            rec?.bodyFatPct !== undefined &&
            dt >= latestBfDate
          ) {
            latestBfDate = dt;
          }
        }

        const incomingDays = [...(payload.days ?? [])].sort((a, b) =>
          String(a?.date ?? "").localeCompare(String(b?.date ?? ""))
        );

        for (const dayData of incomingDays) {
          if (!dayData || !dayData.date || dayData.date < EPOCH_START_DATE) {
            continue;
          }

          const cur = mergedDays[dayData.date];
          const hasValidSteps =
            typeof dayData.steps === "number" &&
            Number.isFinite(dayData.steps) &&
            dayData.steps >= 0;
          const incomingSteps = hasValidSteps
            ? Math.round(dayData.steps as number)
            : null;
          const validWeightKg =
            typeof dayData.weightKg === "number" &&
            Number.isFinite(dayData.weightKg) &&
            dayData.weightKg >= 40 &&
            dayData.weightKg <= 250
              ? Math.round(dayData.weightKg * 10) / 10
              : null;
          const validBodyFat =
            typeof dayData.bodyFatPct === "number" &&
            Number.isFinite(dayData.bodyFatPct) &&
            dayData.bodyFatPct > 0 &&
            dayData.bodyFatPct <= 100
              ? Math.round(dayData.bodyFatPct * 10) / 10
              : null;
          const validSleepHours =
            typeof dayData.sleepHours === "number" &&
            Number.isFinite(dayData.sleepHours) &&
            dayData.sleepHours > 0 &&
            dayData.sleepHours <= 24
              ? Math.round(dayData.sleepHours * 10) / 10
              : null;
          const validSwimMin =
            typeof dayData.swimSportMin === "number" &&
            Number.isFinite(dayData.swimSportMin) &&
            dayData.swimSportMin > 0
              ? Math.round(dayData.swimSportMin)
              : 0;
          const incomingSports = Array.isArray(dayData.sports)
            ? dayData.sports
            : [];

          const hasUsefulData =
            (incomingSteps !== null && incomingSteps > 0) ||
            validWeightKg !== null ||
            validBodyFat !== null ||
            validSleepHours !== null ||
            validSwimMin > 0 ||
            incomingSports.length > 0;

          if (!cur && !hasUsefulData) continue;

          const base = cur ?? createEmptyDay(dayData.date);
          let changed = false;

          let nextSteps = base.samsungSteps ?? 0;
          let nextHcStepsLive = base.hcStepsLive;
          let nextPendingStepReset = base.pendingStepReset;
          let s10 = base.steps10kAwarded ?? false;
          let s15 = base.steps15kAwarded ?? false;

          if (incomingSteps !== null) {
            const computedSteps = base.pendingStepReset
              ? incomingSteps
              : Math.max(base.samsungSteps ?? 0, incomingSteps);
            if (computedSteps !== nextSteps) {
              nextSteps = computedSteps;
              changed = true;
            }
            if (!base.hcStepsLive && incomingSteps > 0) {
              nextHcStepsLive = true;
              changed = true;
            }
            if (base.pendingStepReset) {
              nextPendingStepReset = false;
              changed = true;
            }

            let stepRawXp = 0;
            if (nextSteps >= 10000 && !s10) {
              s10 = true;
              stepRawXp += 30;
            }
            if (nextSteps >= 15000 && !s15) {
              s15 = true;
              stepRawXp += 15;
            }
            if (stepRawXp > 0) {
              addedXp += applyMonarchXpBonus(stepRawXp, {
                ...latest,
                days: mergedDays,
                earnedXp: latest.earnedXp + addedXp,
              });
              changed = true;
            }
          }

          let nextWeightKg = base.scaleWeightKg;
          if (validWeightKg !== null && base.scaleWeightKg === null) {
            nextWeightKg = validWeightKg;
            addedXp += 15;
            weightAddedOrUpdated = true;
            changed = true;
          }

          let nextBf = base.bodyFatPct;
          if (validBodyFat !== null && base.bodyFatPct !== validBodyFat) {
            nextBf = validBodyFat;
            changed = true;
          }
          if (
            nextBf !== null &&
            (dayData.date === todayKey || dayData.date >= latestBfDate)
          ) {
            latestBfDate = dayData.date;
            nextBodyFatPct = nextBf;
          }

          let nextSleep = base.sleepHours ?? null;
          if (validSleepHours !== null && base.sleepHours !== validSleepHours) {
            nextSleep = validSleepHours;
            changed = true;
          }

          let nextSwimMin = base.swimSportMin;
          if (validSwimMin > 0 && validSwimMin > (base.swimSportMin ?? 0)) {
            nextSwimMin = validSwimMin;
            changed = true;
          }

          const existingMovements = [...(base.movements ?? [])];
          const existingIds = new Set(existingMovements.map((m) => m.id));
          let nextFlex = base.activeFlexKcal;
          let daySportsAdded = 0;

          for (const sp of incomingSports) {
            if (!sp || typeof sp.id !== "string" || !sp.id.trim()) continue;
            if (existingIds.has(sp.id)) continue;
            if (!(sp.kind in MOVEMENT_PRESETS)) continue;
            existingIds.add(sp.id);

            const spec = MOVEMENT_PRESETS[sp.kind];
            const sportXp =
              spec.xp > 0
                ? applyMonarchXpBonus(spec.xp, {
                    ...latest,
                    days: mergedDays,
                    earnedXp: latest.earnedXp + addedXp,
                  })
                : 0;
            const entry: MovementLogEntry = {
              id: sp.id,
              timeIso:
                typeof sp.startIso === "string" && sp.startIso.trim()
                  ? sp.startIso
                  : makeTimeIsoForDate(dayData.date),
              kind: sp.kind,
              label:
                typeof sp.label === "string" && sp.label.trim()
                  ? sp.label.trim()
                  : spec.label,
              grantsFlex: spec.grantsFlex,
              xpAwarded: sportXp,
            };
            existingMovements.push(entry);
            addedXp += sportXp;
            if (spec.grantsFlex) {
              nextFlex = Math.max(nextFlex, 220);
            }
            sportsAdded += 1;
            daySportsAdded += 1;
            changed = true;
          }

          if (changed) {
            daysUpdated += 1;
            mergedDays[dayData.date] = {
              ...base,
              samsungSteps: nextSteps,
              hcStepsLive: nextHcStepsLive,
              pendingStepReset: nextPendingStepReset,
              steps10kAwarded: s10,
              steps15kAwarded: s15,
              scaleWeightKg: nextWeightKg,
              bodyFatPct: nextBf,
              sleepHours: nextSleep,
              swimSportMin: nextSwimMin,
              activeFlexKcal: nextFlex,
              movements: daySportsAdded > 0 ? existingMovements : base.movements,
            };
          }
        }

        const reconciled = reconcileWeightAndRecords({
          ...latest,
          days: mergedDays,
        });
        const nextEarnedXp = Math.max(
          latest.earnedXp + addedXp,
          computeMinimumEarnedXpFromDays(mergedDays)
        );
        const syncedAt = payload.syncedAt || new Date().toISOString();
        const message =
          daysUpdated > 0 || sportsAdded > 0
            ? `Synced ${daysUpdated} day(s)${
                sportsAdded > 0
                  ? `, +${sportsAdded} sport${sportsAdded === 1 ? "" : "s"}`
                  : ""
              }.`
            : "Health Connect up to date.";

        set({
          days: mergedDays,
          ...reconciled,
          earnedXp: nextEarnedXp,
          bodyFatPct: nextBodyFatPct,
          lastHcSyncAt: syncedAt,
          lastHcSyncSummary: message,
          lastSyncedAt: syncedAt,
        });

        const nowMs = Date.now();
        const elapsedSinceBackupMs = nowMs - lastAutoBackupMs;
        const hasMeaningfulChange = sportsAdded > 0 || weightAddedOrUpdated;
        const shouldBackup = hasMeaningfulChange
          ? elapsedSinceBackupMs > 60_000
          : daysUpdated > 0 && elapsedSinceBackupMs > 15 * 60 * 1000;

        if (
          shouldBackup &&
          typeof window !== "undefined" &&
          latest.webhookUrl.trim() &&
          (typeof navigator === "undefined" || navigator.onLine)
        ) {
          lastAutoBackupMs = nowMs;
          fireBackupIfConfigured(latest.webhookUrl, get().backupSnapshotToLedger);
        }

        return { ok: true, daysUpdated, sportsAdded, message };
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
              snapshotJson: state.exportJson(),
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

          // Merge any fresher local entries since EPOCH_START_DATE (including past unsynced days like Dec 3 + today's Health Connect data)
          const restoredState = get();
          const mergedDays: Record<string, DayRecord> = { ...restoredState.days };
          let mergedFreshLocal = false;

          for (const [dt, localDay] of Object.entries(localBefore.days ?? {})) {
            if (!localDay || dt < EPOCH_START_DATE) continue;
            const restoredDay = mergedDays[dt] ?? createEmptyDay(dt);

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

            const foods = mergeById(restoredDay.foods ?? [], localDay.foods ?? []);
            const workouts = mergeById(restoredDay.workouts ?? [], localDay.workouts ?? []);
            const movements = mergeById(
              restoredDay.movements ?? [],
              localDay.movements ?? []
            );
            const readingLogs = mergeById(
              restoredDay.readingLogs ?? [],
              localDay.readingLogs ?? []
            );
            const nextSteps = Math.max(
              restoredDay.samsungSteps ?? 0,
              localDay.samsungSteps ?? 0
            );
            const nextWeight =
              restoredDay.scaleWeightKg ??
              (typeof localDay.scaleWeightKg === "number" && localDay.scaleWeightKg >= 40
                ? localDay.scaleWeightKg
                : null);
            const nextBf = restoredDay.bodyFatPct ?? localDay.bodyFatPct ?? null;
            const nextSleep = restoredDay.sleepHours ?? localDay.sleepHours ?? null;
            const nextSwim = Math.max(
              restoredDay.swimSportMin ?? 0,
              localDay.swimSportMin ?? 0
            );
            const nextFlex = Math.max(
              restoredDay.activeFlexKcal ?? 0,
              localDay.activeFlexKcal ?? 0
            );

            const hadDiff =
              foods.length !== (restoredDay.foods ?? []).length ||
              workouts.length !== (restoredDay.workouts ?? []).length ||
              movements.length !== (restoredDay.movements ?? []).length ||
              readingLogs.length !== (restoredDay.readingLogs ?? []).length ||
              nextSteps !== (restoredDay.samsungSteps ?? 0) ||
              nextWeight !== restoredDay.scaleWeightKg ||
              nextBf !== restoredDay.bodyFatPct ||
              nextSleep !== (restoredDay.sleepHours ?? null) ||
              nextSwim !== (restoredDay.swimSportMin ?? 0) ||
              (localDay.survivalFloorCleared && !restoredDay.survivalFloorCleared) ||
              (localDay.dinnerSkipped && !restoredDay.dinnerSkipped) ||
              (localDay.waterDone && !restoredDay.waterDone) ||
              (localDay.electrolytesDone && !restoredDay.electrolytesDone) ||
              (localDay.creatineDone && !restoredDay.creatineDone);

            if (hadDiff) {
              mergedFreshLocal = true;
              mergedDays[dt] = {
                ...restoredDay,
                samsungSteps: nextSteps,
                hcStepsLive: Boolean(restoredDay.hcStepsLive || localDay.hcStepsLive),
                steps10kAwarded: Boolean(
                  restoredDay.steps10kAwarded ||
                    localDay.steps10kAwarded ||
                    nextSteps >= 10000
                ),
                steps15kAwarded: Boolean(
                  restoredDay.steps15kAwarded ||
                    localDay.steps15kAwarded ||
                    nextSteps >= 15000
                ),
                scaleWeightKg: nextWeight,
                bodyFatPct: nextBf,
                sleepHours: nextSleep,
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
                waterLiters: Math.max(
                  restoredDay.waterLiters ?? 0,
                  localDay.waterLiters ?? 0
                ),
              };
            }
          }

          const mergedExerciseLogs: Record<string, ExerciseProgress> = {
            ...(restoredState.exerciseLogs ?? {}),
          };
          let mergedExerciseLogDiff = false;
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
              mergedExerciseLogDiff = true;
            }
          }

          const mergedBenchBest =
            localBefore.benchBest &&
            localBefore.benchBest.e1rm > (restoredState.benchBest?.e1rm ?? 0)
              ? localBefore.benchBest
              : restoredState.benchBest;

          if (
            mergedFreshLocal ||
            mergedExerciseLogDiff ||
            (localBefore.lastHcSyncAt && !restoredState.lastHcSyncAt)
          ) {
            const reconciled = reconcileWeightAndRecords({
              ...restoredState,
              days: mergedDays,
            });
            const minXp = computeMinimumEarnedXpFromDays(mergedDays);
            set({
              days: mergedDays,
              ...reconciled,
              exerciseLogs: mergedExerciseLogs,
              benchBest: mergedBenchBest,
              earnedXp: Math.max(restoredState.earnedXp, minXp),
              lastHcSyncAt: restoredState.lastHcSyncAt ?? localBefore.lastHcSyncAt,
              lastHcSyncSummary:
                restoredState.lastHcSyncSummary ?? localBefore.lastHcSyncSummary,
            });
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

      exportJson: () => {
        const s = get();
        const snapshot: MonarchPersistedState = {
          epochResetVersion: s.epochResetVersion ?? EPOCH_RESET_VERSION,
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
          slainBossIds: s.slainBossIds,
          bodyFatPct: s.bodyFatPct,
          bodyWaterPct: s.bodyWaterPct,
          latestWaistCm: s.latestWaistCm ?? null,
          kcalTarget: s.kcalTarget,
          proteinTargetG: s.proteinTargetG,
          stepTarget: s.stepTarget,
          coachBanner: s.coachBanner,
          dismissedBannerText: s.dismissedBannerText ?? "",
          ledgerSheetId: s.ledgerSheetId,
          syncToken: s.syncToken,
          lastSyncedAt: s.lastSyncedAt,
          lastHcSyncAt: s.lastHcSyncAt ?? null,
          lastHcSyncSummary: s.lastHcSyncSummary ?? null,
          lastCloudBackupAt: s.lastCloudBackupAt ?? null,
          lastAutoContextDate: s.lastAutoContextDate,
          pendingSyncDates: s.pendingSyncDates,
          benchBest: s.benchBest,
          exerciseLogs: s.exerciseLogs,
          exerciseNotes: s.exerciseNotes ?? {},
          lastDeloadDate: s.lastDeloadDate ?? null,
          lateNightsSaved: s.lateNightsSaved,
          bestActiveStreak: s.bestActiveStreak,
          bestFastingStreak: s.bestFastingStreak,
          bestCombo: s.bestCombo,
          webhookUrl: s.webhookUrl,
          swappedExercises: s.swappedExercises,
          activeSession: s.activeSession,
          savedFoods: s.savedFoods ?? [],
          weeklyMealPlan: s.weeklyMealPlan ?? DEFAULT_WEEKLY_MEAL_PLAN,
          weeklyMealPlanCustomized: Boolean(s.weeklyMealPlanCustomized),
          mealPlanVersion: s.mealPlanVersion ?? 4,
          books: s.books ?? [],
          activeBookId: s.activeBookId ?? null,
          readingMinPages: s.readingMinPages || 5,
          statAllocations: s.statAllocations ?? {},
          extractedShadowIds: s.extractedShadowIds ?? ["igris"],
          lastDebriefWeekKey: s.lastDebriefWeekKey,
          equippedTitleId: s.equippedTitleId ?? "awakened_hunter",
          activeThemeId: s.activeThemeId ?? "monarch_cyan",
          unlockedThemeIds:
            Array.isArray(s.unlockedThemeIds) && s.unlockedThemeIds.length > 0
              ? Array.from(new Set<SystemThemeId>(["monarch_cyan", ...s.unlockedThemeIds]))
              : ["monarch_cyan"],
          goldSpent: Math.max(0, Math.round(s.goldSpent ?? 0)),
          storePurchases: Array.isArray(s.storePurchases) ? s.storePurchases : [],
          days: s.days,
        };
        return JSON.stringify(snapshot, null, 2);
      },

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
              typeof parsed.kcalTarget === "number" && parsed.kcalTarget >= 1450
                ? parsed.kcalTarget
                : 1800,
            proteinTargetG:
              typeof parsed.proteinTargetG === "number" && parsed.proteinTargetG >= 100
                ? parsed.proteinTargetG
                : 165,
          };
          const cleaned = applyShadowStateReset(
            applyNov30Dec2HistoryBackfill(
              applyDec2BadmintonBackfill(applyDec1BbqBackfill(applyNov30CleanStart(combined)))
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
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.applyMigrationsIfNeeded();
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
        kcalTarget: state.kcalTarget || 1800,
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
        lastDebriefWeekKey: state.lastDebriefWeekKey,
        equippedTitleId: state.equippedTitleId ?? "awakened_hunter",
        activeThemeId: state.activeThemeId ?? "monarch_cyan",
        unlockedThemeIds:
          Array.isArray(state.unlockedThemeIds) && state.unlockedThemeIds.length > 0
            ? Array.from(new Set<SystemThemeId>(["monarch_cyan", ...state.unlockedThemeIds]))
            : ["monarch_cyan"],
        goldSpent: Math.max(0, Math.round(state.goldSpent ?? 0)),
        storePurchases: Array.isArray(state.storePurchases) ? state.storePurchases : [],
        days: state.days,
      }),
    }
  )
);
