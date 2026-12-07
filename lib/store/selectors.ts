import {
  CORE_SPLIT_ORDER,
  inferExerciseMetadata,
  normalizeGateRankInput,
  VESSEL_BOSSES,
  type GateRankId,
  type SplitId,
} from "../monarch-catalog";
import { getHunterRank, type HunterRank } from "../ranks";
import {
  DEFAULT_EMA_ALPHA,
  diffCalendarDays,
  localDateKey,
  MIN_TARGET_KCAL,
  recomputeWeightTrend,
  shiftDateKey,
} from "../weight-engine";
import type {
  ActiveWorkoutSession,
  AmbientShadowDirective,
  BenchBest,
  DailyQuestItem,
  DailyQuestStatus,
  DayRecord,
  ExerciseProgress,
  FrequentFoodItem,
  MonarchPersistedState,
  MonarchStatBreakdown,
  MovementKind,
  PenaltyQuestStatus,
  PlayerStats,
  SessionEffort,
  ShadowExtractionItem,
  ShadowExtractionRule,
  ShadowExtractionStatus,
  StatSourceBreakdown,
  StatSourceItem,
  StreakSummary,
  WeeklyDebriefSummary,
  WeeklyTrainingSummary,
  WorkoutLogSummary,
} from "./types";

// ============================================================
// Pure Helpers, Economy & Selectors (Monarch v4.0)
// ============================================================

export const EPOCH_START_DATE = "2026-11-30";
export const EPOCH_BASELINE_KG = 114.8;
export const EPOCH_RESET_VERSION = "2026-11-30-v1";

export const FAT_FLOOR_G = 50;
export const FIBER_FLOOR_G = 25;
export const BASE_CRASH_FLOOR_KCAL = 1500;

export const STAT_COLORS: Record<keyof PlayerStats, string> = {
  STR: "#F87171",
  AGI: "#06B6D4",
  VIT: "#22C55E",
  INT: "#60A5FA",
  DSC: "#C084FC",
};

export function getDistributablePoints(
  level: number,
  allocatedPoints: number
): number {
  return Math.max(level * 3 - allocatedPoints, 0);
}

export const MOVEMENT_PRESETS: Record<
  MovementKind,
  {
    label: string;
    grantsFlex: boolean;
    xp: number;
    zone2Min: number;
    stepEquiv: number;
  }
> = {
  steps_10k: { label: "10k Steps Walk", grantsFlex: false, xp: 30, zone2Min: 0, stepEquiv: 0 },
  steps_15k: { label: "15k Zone-2 Reset", grantsFlex: false, xp: 45, zone2Min: 30, stepEquiv: 0 },
  zone2_jog: { label: "20-30m Zone-2 Jog", grantsFlex: true, xp: 45, zone2Min: 25, stepEquiv: 4500 },
  brisk_walk: { label: "20-30m Brisk Walk", grantsFlex: false, xp: 25, zone2Min: 25, stepEquiv: 3000 },
  pack_incline: { label: "45m Loaded Pack Incline", grantsFlex: true, xp: 55, zone2Min: 45, stepEquiv: 6500 },
  cg_swim: { label: "30m CG Pool (Post-Lift)", grantsFlex: true, xp: 45, zone2Min: 30, stepEquiv: 0 },
  badminton_1h: { label: "1h Badminton", grantsFlex: true, xp: 45, zone2Min: 45, stepEquiv: 6000 },
  badminton_2h: { label: "Sun 2h Badminton", grantsFlex: true, xp: 60, zone2Min: 90, stepEquiv: 12000 },
  sunrise_trek: { label: "Sunrise Hill Trek", grantsFlex: true, xp: 75, zone2Min: 90, stepEquiv: 12000 },
};

export function formatRestDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function computeWorkoutClock(
  session: ActiveWorkoutSession,
  nowMs: number = Date.now()
): {
  elapsedWorkoutSec: number;
  elapsedRestSec: number | null;
  totalRestSec: number;
  avgRestSec: number | null;
  isPaused: boolean;
} {
  const isPaused = Boolean(session.pausedAtMs);
  const effectiveNow = session.pausedAtMs ?? nowMs;
  const totalPausedMs = session.totalPausedMs ?? 0;
  const elapsedWorkoutSec = session.startedAtMs
    ? Math.max(0, Math.floor((effectiveNow - session.startedAtMs - totalPausedMs) / 1000))
    : 0;
  const elapsedRestSec =
    session.lastSetAtMs !== null
      ? Math.max(0, Math.floor((effectiveNow - session.lastSetAtMs) / 1000))
      : null;
  const completedRests = session.restDurationsSec ?? [];
  const completedTotalRestSec = completedRests.reduce((a, b) => a + b, 0);
  const totalRestSec = completedTotalRestSec + (elapsedRestSec ?? 0);
  const avgRestSec =
    completedRests.length > 0
      ? Math.round(completedTotalRestSec / completedRests.length)
      : null;

  return {
    elapsedWorkoutSec,
    elapsedRestSec,
    totalRestSec,
    avgRestSec,
    isPaused,
  };
}

export function getTodayKey(date: Date = new Date()): string {
  return localDateKey(date);
}

export function getMondayKey(date: Date = new Date()): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dow = local.getDay();
  const offsetFromMon = dow === 0 ? 6 : dow - 1;
  local.setDate(local.getDate() - offsetFromMon);
  return getTodayKey(local);
}

export function resolvePriorNightDateKey(now: Date = new Date()): string {
  const todayKey = getTodayKey(now);
  if (now.getHours() >= 0 && now.getHours() < 4) {
    const yesterday = shiftDateKey(todayKey, -1);
    return yesterday < EPOCH_START_DATE ? EPOCH_START_DATE : yesterday;
  }
  return todayKey;
}

export function resolveTargetDateKey(targetDateKey?: string, today: Date = new Date()): string {
  const todayKey = getTodayKey(today);
  if (
    targetDateKey &&
    /^\d{4}-\d{2}-\d{2}$/.test(targetDateKey) &&
    targetDateKey >= EPOCH_START_DATE &&
    targetDateKey <= todayKey
  ) {
    return targetDateKey;
  }
  return todayKey;
}

export function makeTimeIsoForDate(dateKey: string, today: Date = new Date()): string {
  if (dateKey === getTodayKey(today)) {
    return new Date().toISOString();
  }
  return `${dateKey}T20:30:00+05:30`;
}

export function createEmptyDay(date: string): DayRecord {
  return {
    date,
    foods: [],
    workouts: [],
    movements: [],
    readingLogs: [],
    readingFloorXpAwarded: false,
    dinnerSkipped: false,
    dinnerOutMode: false,
    restDay: false,
    earlySealXpAwarded: false,
    survivalFloorCleared: false,
    gluttonyRaidAwarded: false,
    activeFlexKcal: 0,
    scaleWeightKg: null,
    bodyFatPct: null,
    bodyWaterPct: null,
    sleepHours: null,
    waterLiters: 0,
    waterDone: false,
    electrolytesDone: false,
    creatineDone: false,
    ritualXpAwarded: {},
    xpLedger: {},
    samsungSteps: 0,
    steps10kAwarded: false,
    steps15kAwarded: false,
  };
}

export function calibratedE1rm(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return 0;
  const r = Math.max(1, Math.min(18, Math.round(reps || 1)));
  if (r <= 1) return Math.round(weightKg * 10) / 10;
  if (r <= 10) return Math.round(weightKg * (1 + r / 30) * 10) / 10;
  return Math.round(weightKg * (1 + 10 / 30 + (r - 10) * 0.022) * 10) / 10;
}

export function epley1Rm(weightKg: number, reps: number): number {
  return calibratedE1rm(weightKg, reps);
}

export function isReliableBenchPrSet(reps: number): boolean {
  return reps >= 1 && reps <= 12;
}

export function normalizeSplitId(raw: string | undefined): SplitId {
  if (
    raw === "upper_a" ||
    raw === "lower_a" ||
    raw === "upper_b" ||
    raw === "lower_b" ||
    raw === "ul_combo_a" ||
    raw === "ul_combo_b" ||
    raw === "full_body_plus" ||
    raw === "cardio_pool"
  ) {
    return raw;
  }
  if (raw === "push") return "upper_a";
  if (raw === "pull") return "upper_b";
  if (raw === "legs") return "lower_a";
  if (raw === "pool_steps") return "cardio_pool";
  return "upper_a";
}

export function normalizeGateRankId(raw: string | undefined): GateRankId {
  return normalizeGateRankInput(raw);
}

export function syncBossSlainIds(existingIds: string[], weightEma: number): string[] {
  const set = new Set(existingIds);
  for (const boss of VESSEL_BOSSES) {
    if (weightEma <= boss.targetKg) {
      set.add(boss.id);
    }
  }
  return Array.from(set);
}

export function getFloorRankBadge(
  floor: number,
  abyssalCycle = 0
): { label: string; toneClass: string } {
  if (floor >= 100) {
    return {
      label: abyssalCycle > 0 ? `ARCHITECT · CYCLE ${abyssalCycle}` : "ARCHITECT",
      toneClass: "bg-[#f59e0b]/18 border-[#f59e0b]/55 text-[#fcd34d]",
    };
  }
  if (floor >= 85) {
    return {
      label: "MONARCH",
      toneClass: "bg-[#a855f7]/20 border-[#a855f7]/55 text-[#d8b4fe]",
    };
  }
  if (floor >= 70) {
    return {
      label: "S-RANK",
      toneClass: "bg-[#ef4444]/18 border-[#ef4444]/55 text-[#fca5a5]",
    };
  }
  if (floor >= 55) {
    return {
      label: "A-RANK",
      toneClass: "bg-[#f97316]/18 border-[#f97316]/50 text-[#fdba74]",
    };
  }
  if (floor >= 40) {
    return {
      label: "B-RANK",
      toneClass: "bg-[#3b82f6]/20 border-[#3b82f6]/50 text-[#93c5fd]",
    };
  }
  if (floor >= 25) {
    return {
      label: "C-RANK",
      toneClass: "bg-[#06b6d4]/18 border-[#06b6d4]/50 text-[#67e8f9]",
    };
  }
  if (floor >= 15) {
    return {
      label: "D-RANK",
      toneClass: "bg-[#10b981]/18 border-[#10b981]/50 text-[#6ee7b7]",
    };
  }
  return {
    label: "E-RANK",
    toneClass: "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]",
  };
}

export function computeWeeklyTraining(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): WeeklyTrainingSummary {
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dayOfWeek = localToday.getDay();
  const offsetFromMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const monday = new Date(localToday);
  monday.setDate(localToday.getDate() - offsetFromMon);

  const completedThisWeek: Partial<Record<SplitId, number>> = {};
  let totalSessionsThisWeek = 0;

  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const rec = days[getTodayKey(d)];
    if (!rec) continue;
    for (const w of rec.workouts ?? []) {
      const sp = normalizeSplitId(w.split as unknown as string);
      if (sp === "ul_combo_a") {
        completedThisWeek.ul_combo_a = (completedThisWeek.ul_combo_a ?? 0) + 1;
        completedThisWeek.upper_a = (completedThisWeek.upper_a ?? 0) + 1;
        completedThisWeek.lower_a = (completedThisWeek.lower_a ?? 0) + 1;
      } else if (sp === "ul_combo_b") {
        completedThisWeek.ul_combo_b = (completedThisWeek.ul_combo_b ?? 0) + 1;
        completedThisWeek.upper_b = (completedThisWeek.upper_b ?? 0) + 1;
        completedThisWeek.lower_b = (completedThisWeek.lower_b ?? 0) + 1;
      } else {
        completedThisWeek[sp] = (completedThisWeek[sp] ?? 0) + 1;
      }
      totalSessionsThisWeek += 1;
    }
  }

  const coreDoneCount = CORE_SPLIT_ORDER.filter(
    (sp) => (completedThisWeek[sp] ?? 0) > 0
  ).length;
  const bonusDoneCount =
    (completedThisWeek.full_body_plus ?? 0) +
    (completedThisWeek.cardio_pool ?? 0);

  let lastCore: SplitId | null = null;
  for (let i = 0; i <= offsetFromMon && !lastCore; i++) {
    const d = new Date(localToday);
    d.setDate(localToday.getDate() - i);
    const rec = days[getTodayKey(d)];
    const workouts = rec?.workouts ?? [];
    for (let j = workouts.length - 1; j >= 0; j--) {
      const norm = normalizeSplitId(workouts[j].split as unknown as string);
      const effCore: SplitId | null =
        norm === "ul_combo_a"
          ? "lower_a"
          : norm === "ul_combo_b"
            ? "lower_b"
            : CORE_SPLIT_ORDER.includes(norm)
              ? norm
              : null;
      if (effCore) {
        lastCore = effCore;
        break;
      }
    }
  }

  let nextCoreSplit: SplitId = "upper_a";
  if (totalSessionsThisWeek > 0 && lastCore) {
    const idx = CORE_SPLIT_ORDER.indexOf(lastCore);
    const rotated = CORE_SPLIT_ORDER[(idx + 1) % CORE_SPLIT_ORDER.length];
    if ((completedThisWeek[rotated] ?? 0) > 0 && coreDoneCount < 4) {
      nextCoreSplit =
        CORE_SPLIT_ORDER.find((sp) => (completedThisWeek[sp] ?? 0) === 0) ??
        rotated;
    } else {
      nextCoreSplit = rotated;
    }
  }

  return {
    completedThisWeek,
    coreDoneCount,
    weeklyMinTarget: 3,
    bonusDoneCount,
    totalSessionsThisWeek,
    nextCoreSplit,
  };
}

// ============================================================
// 180-Day Monarch XP Curve + v3.6.4 -> v4.0 Migration Math
// ============================================================

export function xpForLevelStep(level: number): number {
  return 150 + Math.max(level - 1, 0) * 105;
}

export function xpForLevelStepV3(level: number): number {
  return 90 + Math.max(level - 1, 0) * 22;
}

export function cumulativeXpForLevel(level: number): number {
  let sum = 0;
  for (let l = 1; l < level; l++) {
    sum += xpForLevelStep(l);
  }
  return sum;
}

export function levelFromMonarchXpV3(totalXp: number): {
  level: number;
  currentLevelXp: number;
  xpIntoLevel: number;
} {
  let level = 1;
  let consumed = 0;
  while (true) {
    const step = xpForLevelStepV3(level);
    if (consumed + step > totalXp) {
      return {
        level,
        currentLevelXp: step,
        xpIntoLevel: Math.max(0, totalXp - consumed),
      };
    }
    consumed += step;
    level++;
  }
}

export function computeV4LevelMigrationDelta(oldTotalXp: number): number {
  const safeOld = Math.max(0, Math.round(oldTotalXp));
  const oldState = levelFromMonarchXpV3(safeOld);
  const ratio = oldState.currentLevelXp > 0 ? oldState.xpIntoLevel / oldState.currentLevelXp : 0;
  const targetV4Total =
    cumulativeXpForLevel(oldState.level) + Math.round(ratio * xpForLevelStep(oldState.level));
  return targetV4Total - safeOld;
}

export function levelFromMonarchXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  xpIntoLevel: number;
  xpNeeded: number;
  progress: number;
  rank: HunterRank;
} {
  let level = 1;
  let consumed = 0;
  while (true) {
    const step = xpForLevelStep(level);
    if (consumed + step > totalXp) {
      const xpIntoLevel = Math.max(totalXp - consumed, 0);
      return {
        level,
        currentLevelXp: step,
        xpIntoLevel,
        xpNeeded: step - xpIntoLevel,
        progress: Math.min((xpIntoLevel / step) * 100, 99.9),
        rank: getHunterRank(level),
      };
    }
    consumed += step;
    level++;
  }
}

// ============================================================
// Nutrition Floors, Dual-Mode OMAD Adherence & Intake Window
// ============================================================

export function effectiveCrashFloor(day?: Partial<DayRecord>): number {
  const cappedFlex = Math.min(600, Math.max(0, day?.activeFlexKcal ?? 0));
  return BASE_CRASH_FLOOR_KCAL + Math.round(0.6 * cappedFlex);
}

export function questFloorProteinG(targetProteinG = 165): number {
  return Math.max(120, Math.round((targetProteinG || 165) - 15));
}

export function isOmadWindowAdhered(
  day: DayRecord | undefined,
  kcalTarget = 1800
): boolean {
  if (!day) return false;
  const foods = day.foods ?? [];
  if (foods.length === 0) return false;
  if (!day.dinnerSkipped && !day.dinnerOutMode) return false;
  const dayKcal = foods.reduce((s, f) => s + (f.kcal || 0), 0);
  const dayFatG = foods.reduce((s, f) => s + (f.fatG ?? 0), 0);
  const crashFloor = effectiveCrashFloor(day);
  const dayBudget =
    Math.max(MIN_TARGET_KCAL, kcalTarget || 1800) +
    Math.min(600, Math.max(0, day.activeFlexKcal ?? 0));
  return (
    dayKcal >= crashFloor &&
    dayFatG >= FAT_FLOOR_G &&
    dayKcal <= dayBudget + 150
  );
}

export function getDailyReadingPages(day: DayRecord | undefined): number {
  return Math.max(
    0,
    (day?.readingLogs ?? []).reduce((sum, e) => sum + e.pagesDelta, 0)
  );
}

/**
 * Tier 1 Daily Floor (v4): Closes the kcal >= 400 bare-snack loophole.
 * Nutrition alone only activates a day when meaningful OMAD/protein floors are hit.
 */
export function isRealActivityDay(day: DayRecord | undefined, readingMin = 5): boolean {
  if (!day) return false;
  const foods = day.foods ?? [];
  const kcalLogged = foods.reduce((s, f) => s + (f.kcal || 0), 0);
  const proteinLogged = foods.reduce((s, f) => s + (f.proteinG || 0), 0);
  const meaningfulFuel =
    (kcalLogged >= effectiveCrashFloor(day) && proteinLogged >= 120) ||
    Boolean(day.dinnerSkipped && kcalLogged >= effectiveCrashFloor(day) && proteinLogged >= 120);
  const validMovement = (day.movements ?? []).some((m) => !m.swimBeforeLiftViolation);

  return (
    Boolean(day.penaltyQuestCleared) ||
    Boolean(day.amnestyTagged) ||
    Boolean(day.nightBridgeUsed) ||
    day.survivalFloorCleared ||
    day.workouts.length > 0 ||
    validMovement ||
    meaningfulFuel ||
    (day.samsungSteps ?? 0) >= 8000 ||
    getDailyReadingPages(day) >= readingMin
  );
}

export function isDayActive(day: DayRecord | undefined, readingMin = 5): boolean {
  if (!day) return false;
  return isRealActivityDay(day, readingMin) || Boolean(day.restDay);
}

export function getDailyTotals(
  day: DayRecord | undefined,
  kcalTarget = 1800,
  proteinTargetG = 165
) {
  const foods = day?.foods ?? [];
  const kcal = foods.reduce((acc, f) => acc + f.kcal, 0);
  const proteinG = foods.reduce((acc, f) => acc + f.proteinG, 0);
  const carbsG = foods.reduce((acc, f) => acc + (f.carbsG ?? 0), 0);
  const fatG = foods.reduce((acc, f) => acc + (f.fatG ?? 0), 0);
  const fiberG = foods.reduce((acc, f) => acc + (f.fiberG ?? 0), 0);
  const activeFlexKcal = Math.min(600, Math.max(0, day?.activeFlexKcal ?? 0));
  const targetKcal = Math.max(MIN_TARGET_KCAL, kcalTarget) + activeFlexKcal;
  const crashFloorKcal = effectiveCrashFloor(day);
  const targetProteinG = Math.max(100, proteinTargetG);
  const hasSealOrAbs = foods.some((f) => f.isAbsRaid || f.isSeal);
  const sealCutoff = questFloorProteinG(targetProteinG);
  const needsProteinSeal =
    proteinG >= 1 &&
    proteinG < sealCutoff &&
    !day?.dinnerSkipped &&
    !day?.flexWindowSealed &&
    !hasSealOrAbs;
  const omadAdhered = isOmadWindowAdhered(day, kcalTarget);
  const omadSealReady =
    foods.length > 0 &&
    kcal >= crashFloorKcal &&
    fatG >= FAT_FLOOR_G &&
    proteinG >= questFloorProteinG(targetProteinG);

  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    fiberG,
    activeFlexKcal,
    targetKcal,
    crashFloorKcal,
    targetProteinG,
    isActive: isDayActive(day),
    needsProteinSeal,
    omadAdhered,
    omadSealReady,
  };
}

/**
 * Canonical verified flat-bench e1RM shared by Trials, Identity Titles, Shadow Extractions, and Stat Radar.
 * Rejects synthetic 50x15=75 placeholder when 0 epoch bench sessions exist, AND rejects any >=80kg lift
 * missing explicit `spotterConfirmed === true` (including undefined or false).
 */
export function getVerifiedBenchE1rm(
  benchBest?: BenchBest | null,
  benchLog?: ExerciseProgress | null
): number {
  const sessions = benchLog?.sessionsCount ?? 0;
  const isSynthetic75 =
    benchBest?.weightKg === 50 &&
    benchBest?.reps === 15 &&
    benchBest?.e1rm === 75 &&
    sessions === 0;
  if (isSynthetic75) return 0;

  const bestWeight = benchBest?.weightKg ?? 0;
  const logWeight = benchLog?.bestWeightKg ?? 0;
  const bestOk =
    bestWeight > 0 &&
    (bestWeight < 80
      ? benchBest?.spotterConfirmed !== false
      : benchBest?.spotterConfirmed === true);
  const logOk =
    logWeight > 0 &&
    (logWeight < 80
      ? benchLog?.spotterConfirmed !== false
      : benchLog?.spotterConfirmed === true);

  return Math.max(
    bestOk ? (benchBest?.e1rm ?? 0) : 0,
    logOk ? (benchLog?.bestE1rm ?? 0) : 0
  );
}

const CLASS_A_AMBULATORY = new Set<MovementKind>([
  "brisk_walk",
  "zone2_jog",
  "pack_incline",
  "sunrise_trek",
]);

export function computeMovementStepEquiv(day: DayRecord | undefined): {
  rawSteps: number;
  sportStepEquiv: number;
  effectiveSteps: number;
} {
  const rawSteps = day?.samsungSteps ?? 0;
  let rawSportSum = 0;
  for (const mv of day?.movements ?? []) {
    if (mv.kind === "cg_swim" || mv.swimBeforeLiftViolation) continue;
    // Class A ambulatory movements (walk/jog/ruck/trek) yield 0 stepEquiv when pedometer steps are active
    if (
      CLASS_A_AMBULATORY.has(mv.kind) &&
      (mv.isSamsungOrigin || day?.hcStepsLive || rawSteps >= 2500)
    ) {
      continue;
    }
    const base = MOVEMENT_PRESETS[mv.kind]?.stepEquiv ?? 0;
    if (mv.kind === "badminton_1h" || mv.kind === "badminton_2h") {
      if (typeof mv.durationMin === "number" && mv.durationMin > 0) {
        const cappedMin = Math.min(90, mv.durationMin);
        rawSportSum += Math.min(12000, Math.round((cappedMin / 60) * 6000));
      } else {
        rawSportSum += base;
      }
    } else if (base > 0) {
      rawSportSum += base;
    }
  }
  const sportStepEquiv = Math.min(12000, Math.max(0, rawSportSum));
  return {
    rawSteps,
    sportStepEquiv,
    effectiveSteps: rawSteps + sportStepEquiv,
  };
}

export function computeDailyQuestStatus(
  day: DayRecord | undefined,
  totals: {
    kcal: number;
    proteinG: number;
    fatG?: number;
    targetKcal: number;
    targetProteinG: number;
  },
  readingMin = 5,
  stepTarget = 12000
): DailyQuestStatus {
  const safeDay = day;
  const { rawSteps, sportStepEquiv, effectiveSteps } = computeMovementStepEquiv(safeDay);
  const pages = getDailyReadingPages(safeDay);
  const validMove = (safeDay?.movements ?? []).some((m) => !m.swimBeforeLiftViolation);
  const isPlannedRest = Boolean(safeDay?.restDay && safeDay.workouts.length === 0);
  const gateDone = Boolean(
    safeDay &&
      (safeDay.survivalFloorCleared ||
        safeDay.workouts.length > 0 ||
        safeDay.restDay ||
        validMove ||
        effectiveSteps >= 8000)
  );
  const proteinFloor = questFloorProteinG(totals.targetProteinG);
  const proteinDone = totals.proteinG >= proteinFloor;
  const omadAdhered = isOmadWindowAdhered(safeDay, totals.targetKcal - (safeDay?.activeFlexKcal ?? 0));
  const omadDone = omadAdhered;
  const omadSubFloor = Boolean(safeDay?.dinnerSkipped && !omadAdhered);
  const readingDone = pages >= Math.max(1, readingMin);
  const stepsDone = effectiveSteps >= Math.max(1000, stepTarget);
  const stepTargetK = Math.round(stepTarget / 1000);

  const items: DailyQuestItem[] = [
    {
      id: "gate",
      label: isPlannedRest ? "Planned Rest & Recovery" : "Gate / Movement",
      progress: isPlannedRest
        ? safeDay?.survivalFloorCleared
          ? "REST + 5m OK"
          : "REST OK"
        : gateDone
          ? "1/1"
          : "0/1",
      done: gateDone,
    },
    {
      id: "protein",
      label: "Protein Floor",
      progress: proteinDone
        ? `${totals.proteinG}/${totals.targetProteinG}g · Floor OK`
        : `${totals.proteinG}/${totals.targetProteinG}g`,
      done: proteinDone,
    },
    {
      id: "omad",
      label: "Seal Fuel Window",
      progress: safeDay?.flexWindowSealed
        ? "2-MEAL SEALED"
        : omadDone
          ? safeDay?.dinnerOutMode
            ? "FLEX OK"
            : "SEALED"
          : omadSubFloor
            ? "SUB-FLOOR"
            : "OPEN",
      done: omadDone,
    },
    {
      id: "reading",
      label: "Knowledge Tome",
      progress: `${pages}/${readingMin}p`,
      done: readingDone,
    },
    {
      id: "steps",
      label: "Movement March",
      progress:
        sportStepEquiv > 0
          ? `${(effectiveSteps / 1000).toFixed(1)}k/${stepTargetK}k (+sport)`
          : `${(rawSteps / 1000).toFixed(1)}k/${stepTargetK}k`,
      done: stepsDone,
    },
  ];
  const completedCount = items.filter((q) => q.done).length;
  return {
    items,
    completedCount,
    totalCount: items.length,
    allDone: completedCount === items.length,
  };
}

export function getLastWorkoutEffort(days: Record<string, DayRecord>): {
  effort: SessionEffort;
  date: string;
  consecutiveHard: number;
} | null {
  const datedWorkouts: Array<{ date: string; timeIso: string; effort: SessionEffort }> = [];
  for (const [dt, rec] of Object.entries(days)) {
    for (const wo of rec?.workouts ?? []) {
      if (wo.effort) {
        datedWorkouts.push({ date: dt, timeIso: wo.timeIso || dt, effort: wo.effort });
      }
    }
  }
  if (datedWorkouts.length === 0) return null;
  datedWorkouts.sort(
    (a, b) => b.date.localeCompare(a.date) || b.timeIso.localeCompare(a.timeIso)
  );
  let consecutiveHard = 0;
  for (const item of datedWorkouts) {
    if (item.effort === "grinder" || item.effort === "fatigued") {
      consecutiveHard++;
    } else {
      break;
    }
  }
  return {
    effort: datedWorkouts[0].effort,
    date: datedWorkouts[0].date,
    consecutiveHard,
  };
}

export function computeReadingStreak(
  days: Record<string, DayRecord>,
  readingMin = 5,
  today: Date = new Date()
): number {
  const todayKey = getTodayKey(today);
  const startOffset = getDailyReadingPages(days[todayKey]) >= readingMin ? 0 : 1;
  let streak = 0;
  for (let i = startOffset; i < 90; i++) {
    const key = shiftDateKey(todayKey, -i);
    if (todayKey >= EPOCH_START_DATE && key < EPOCH_START_DATE) break;
    if (getDailyReadingPages(days[key]) >= readingMin) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

/**
 * Streaks, Phoenix Guard (1/wk streak protection), Amnesty Pause & Scoped 1.5x Soft-Decay Combo.
 */
export function computeStreakAndCombo(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): StreakSummary {
  let activeStreak = 0;
  let shieldAvailable = true;
  let phoenixUsedThisWeek = false;
  let consecutiveRestOnly = 0;
  let softComboPenalty = 0;
  let recoveryBoost = 0;

  const todayKey = getTodayKey(today);
  const todayRec = days[todayKey];
  const todayDone = isDayActive(todayRec);
  const startOffset = todayDone ? 0 : 1;

  for (let i = startOffset; i < 90; i++) {
    const key = shiftDateKey(todayKey, -i);
    if (todayKey >= EPOCH_START_DATE && key < EPOCH_START_DATE) {
      break;
    }
    const rec = days[key];
    if (rec?.amnestyTagged) {
      // Planned Amnesty freezes streak & combo without burning Phoenix Guard.
      continue;
    }
    if (isRealActivityDay(rec)) {
      activeStreak++;
      consecutiveRestOnly = 0;
      if (rec.penaltyQuestCleared) {
        recoveryBoost = Math.min(0.2, recoveryBoost + 0.2);
      }
    } else if (rec?.restDay && consecutiveRestOnly < 3) {
      activeStreak++;
      consecutiveRestOnly++;
    } else if (rec?.restDay) {
      break;
    } else if (
      i >= 1 &&
      (() => {
        const nextDayKey = shiftDateKey(todayKey, -(i - 1));
        const nextDayClearedPenalty = Boolean(days[nextDayKey]?.penaltyQuestCleared);
        return (
          nextDayClearedPenalty &&
          (todayKey < EPOCH_START_DATE || nextDayKey >= EPOCH_START_DATE)
        );
      })()
    ) {
      consecutiveRestOnly = 0;
    } else if (i < 7 && shieldAvailable) {
      const nextBackKey = shiftDateKey(todayKey, -(i + 1));
      const nextBackRec = days[nextBackKey];
      const nextDayCounts =
        (todayKey < EPOCH_START_DATE || nextBackKey >= EPOCH_START_DATE) &&
        (isRealActivityDay(nextBackRec) ||
          Boolean(nextBackRec?.amnestyTagged) ||
          Boolean(nextBackRec?.restDay && consecutiveRestOnly < 3));
      if (nextDayCounts) {
        shieldAvailable = false;
        phoenixUsedThisWeek = true;
        softComboPenalty += 0.3;
        consecutiveRestOnly = 0;
      } else {
        break;
      }
    } else {
      break;
    }
  }

  let fastingStreak = 0;
  const fastStart =
    days[todayKey]?.dinnerSkipped || days[todayKey]?.dinnerOutMode ? 0 : 1;
  for (let i = fastStart; i < 90; i++) {
    const key = shiftDateKey(todayKey, -i);
    const r = days[key];
    if (r?.dinnerSkipped || (r?.dinnerOutMode && (r?.foods?.length ?? 0) > 0)) {
      fastingStreak++;
    } else if (r?.amnestyTagged) {
      continue;
    } else {
      break;
    }
  }

  const comboDay = Math.max(activeStreak, 1);
  const rawMult =
    1 + Math.max(0, comboDay - 1) * 0.05 - softComboPenalty + recoveryBoost;
  const comboMultiplier = Math.max(
    1,
    Math.min(1.5, Math.round(rawMult * 100) / 100)
  );

  return {
    activeStreak,
    fastingStreak,
    comboDay,
    comboMultiplier,
    phoenixUsedThisWeek,
    igrisShieldedThisWeek: phoenixUsedThisWeek,
  };
}

/**
 * Scans epoch calendar history [EPOCH_START_DATE .. todayKey] so historical streak
 * peaks are preserved across 2+ empty trailing days and recomputed cleanly on delete.
 */
export function computeBestHistoricalStreaks(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): {
  bestActiveStreak: number;
  bestFastingStreak: number;
  bestCombo: number;
} {
  const todayKey = getTodayKey(today);
  const validKeys = Object.keys(days ?? {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k <= todayKey);
  if (validKeys.length === 0) {
    const cur = computeStreakAndCombo(days ?? {}, today);
    return {
      bestActiveStreak: cur.activeStreak,
      bestFastingStreak: cur.fastingStreak,
      bestCombo: cur.comboDay,
    };
  }
  const earliestKey = validKeys.sort()[0];
  const startKey = earliestKey >= EPOCH_START_DATE ? earliestKey : EPOCH_START_DATE;
  if (startKey > todayKey) {
    const cur = computeStreakAndCombo(days ?? {}, today);
    return {
      bestActiveStreak: cur.activeStreak,
      bestFastingStreak: cur.fastingStreak,
      bestCombo: cur.comboDay,
    };
  }
  const spanDays = Math.min(730, Math.max(1, diffCalendarDays(startKey, todayKey) + 1));
  const scanStartKey = shiftDateKey(todayKey, -(spanDays - 1));
  let bestActiveStreak = 0;
  let bestFastingStreak = 0;
  let bestCombo = 1;

  for (let i = 0; i < spanDays; i++) {
    const dt = shiftDateKey(scanStartKey, i);
    const [y, m, d] = dt.split("-").map(Number);
    const s = computeStreakAndCombo(days, new Date(y, m - 1, d, 12, 0, 0));
    if (s.activeStreak > bestActiveStreak) bestActiveStreak = s.activeStreak;
    if (s.fastingStreak > bestFastingStreak) bestFastingStreak = s.fastingStreak;
    if (s.comboDay > bestCombo) bestCombo = s.comboDay;
  }

  return {
    bestActiveStreak,
    bestFastingStreak,
    bestCombo,
  };
}

export function computePenaltyQuestStatus(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): PenaltyQuestStatus {
  const todayKey = getTodayKey(today);
  const todayRec = days[todayKey];
  const clearedToday = Boolean(todayRec?.penaltyQuestCleared);
  const yesterdayKey = shiftDateKey(todayKey, -1);

  if (todayKey >= EPOCH_START_DATE && yesterdayKey < EPOCH_START_DATE) {
    return { active: false, clearedToday, missedDateKey: null };
  }

  const yesterdayRec = days[yesterdayKey];
  if (yesterdayRec?.amnestyTagged) {
    return {
      active: false,
      clearedToday,
      missedDateKey: null,
      amnestyPaused: true,
    };
  }

  const yesterdayMissed =
    !isRealActivityDay(yesterdayRec) && !yesterdayRec?.restDay;
  if (!yesterdayMissed) {
    return { active: false, clearedToday, missedDateKey: null };
  }

  let hasPriorActivity = false;
  for (let d = 2; d <= 14; d++) {
    const k = shiftDateKey(todayKey, -d);
    if (todayKey >= EPOCH_START_DATE && k < EPOCH_START_DATE) break;
    if (isDayActive(days[k])) {
      hasPriorActivity = true;
      break;
    }
  }
  if (!hasPriorActivity) {
    return { active: false, clearedToday, missedDateKey: null };
  }

  let earlierMissedBurnedPhoenix = false;
  for (let m = 2; m <= 6; m++) {
    const km = shiftDateKey(todayKey, -m);
    if (todayKey >= EPOCH_START_DATE && km < EPOCH_START_DATE) break;
    const recKm = days[km];
    if (!isDayActive(recKm) && !recKm?.amnestyTagged) {
      let hadActiveBeforeKm = false;
      for (let p = m + 1; p <= 14; p++) {
        const kp = shiftDateKey(todayKey, -p);
        if (todayKey >= EPOCH_START_DATE && kp < EPOCH_START_DATE) break;
        if (isDayActive(days[kp])) {
          hadActiveBeforeKm = true;
          break;
        }
      }
      if (hadActiveBeforeKm) {
        earlierMissedBurnedPhoenix = true;
        break;
      }
    }
  }

  if (!earlierMissedBurnedPhoenix) {
    return { active: false, clearedToday, missedDateKey: null };
  }

  return {
    active: !clearedToday,
    clearedToday,
    missedDateKey: yesterdayKey,
  };
}

export function isBellionUnlocked(
  state: Pick<MonarchPersistedState, "legacyXp" | "earnedXp" | "weightEma">
): boolean {
  const lvl = levelFromMonarchXp(state.legacyXp + state.earnedXp).level;
  return lvl >= 40 || state.weightEma < 100;
}

export function applyMonarchXpBonus(
  baseXp: number,
  state: Pick<MonarchPersistedState, "days" | "legacyXp" | "earnedXp" | "weightEma">,
  opts?: { isPr?: boolean; isPrSlice?: boolean }
): number {
  const streak = computeStreakAndCombo(state.days);
  const useBellionDouble =
    (opts?.isPr || opts?.isPrSlice) && isBellionUnlocked(state) ? 2 : 1;
  return Math.round(baseXp * streak.comboMultiplier * useBellionDouble);
}

export function computeConsecutiveGoodWeeks(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): number {
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = localToday.getDay();
  const offsetFromMon = dow === 0 ? 6 : dow - 1;
  const currentMonday = new Date(localToday);
  currentMonday.setDate(localToday.getDate() - offsetFromMon);

  const validKeys = Object.keys(days ?? {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
  const earliestKey = validKeys.length > 0 ? validKeys.sort()[0] : EPOCH_START_DATE;
  const minWeekBound = earliestKey < EPOCH_START_DATE ? earliestKey : EPOCH_START_DATE;

  let streakWeeks = 0;
  for (let w = 0; w < 260; w++) {
    const mon = new Date(currentMonday);
    mon.setDate(currentMonday.getDate() - w * 7);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    if (w > 0 && getTodayKey(sun) < minWeekBound) {
      break;
    }
    let scoreDays = 0;
    for (let d = 0; d < 7; d++) {
      const cur = new Date(mon);
      cur.setDate(mon.getDate() + d);
      const rec = days[getTodayKey(cur)];
      if (rec && (rec.workouts.length > 0 || rec.movements.length > 0 || rec.survivalFloorCleared)) {
        scoreDays++;
      }
    }
    if (scoreDays >= 3) {
      streakWeeks++;
    } else if (w > 0) {
      break;
    }
  }
  return streakWeeks;
}

export function summarizeIntakeWindow(
  days: Record<string, DayRecord>,
  refDateKey: string,
  windowDays = 7,
  dailyKcalTarget = 1800
): {
  daysLogged: number;
  unloggedPastDaysCount: number;
  weeklyTargetKcal: number;
  weeklyConsumedKcal: number;
  avgDailyKcal: number;
  bufferKcal: number;
  carryoverCreditKcal: number;
} {
  const safeTarget = Math.max(MIN_TARGET_KCAL, dailyKcalTarget);
  let daysLogged = 0;
  let unloggedPastDaysCount = 0;
  let weeklyTargetKcal = 0;
  let weeklyConsumedKcal = 0;
  let rawCarryover = 0;

  for (let i = 0; i < windowDays; i++) {
    const dt = shiftDateKey(refDateKey, -i);
    if (dt < EPOCH_START_DATE) continue;
    const rec = days[dt];
    const sum = (rec?.foods ?? []).reduce((a, f) => a + (f.kcal || 0), 0);
    const dayBudget = safeTarget + Math.min(600, Math.max(0, rec?.activeFlexKcal ?? 0));
    const isToday = dt === refDateKey;
    const isFinalized = isToday
      ? Boolean((rec?.dinnerSkipped || rec?.flexWindowSealed) && sum > 0)
      : sum >= 800 || (isOmadWindowAdhered(rec, safeTarget) && sum > 0);

    if (isFinalized) {
      daysLogged += 1;
      weeklyConsumedKcal += sum;
      weeklyTargetKcal += dayBudget;
      const daySurplus = dayBudget - sum;
      rawCarryover += daySurplus >= 0 ? Math.min(350, daySurplus) : daySurplus;
    } else if (!isToday) {
      unloggedPastDaysCount += 1;
    }
  }

  const avgDailyKcal = daysLogged > 0 ? Math.round(weeklyConsumedKcal / daysLogged) : 0;
  const bufferKcal = weeklyTargetKcal - weeklyConsumedKcal;
  const carryoverCreditKcal = Math.max(-2000, Math.min(1050, rawCarryover));

  return {
    daysLogged,
    unloggedPastDaysCount,
    weeklyTargetKcal,
    weeklyConsumedKcal,
    avgDailyKcal,
    bufferKcal,
    carryoverCreditKcal,
  };
}

export function computeWeeklyAvgKcal(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): number | null {
  const todayKey = getTodayKey(today);
  const summary = summarizeIntakeWindow(days, todayKey, 7, 1800);
  if (summary.daysLogged === 0) return null;
  return summary.avgDailyKcal;
}

export function computeWeeklyCalorieBank(
  days: Record<string, DayRecord>,
  dailyKcalTarget: number,
  today: Date = new Date()
): {
  daysLogged: number;
  unloggedPastDaysCount: number;
  weeklyTargetKcal: number;
  weeklyConsumedKcal: number;
  avgDailyKcal: number;
  bufferKcal: number;
} {
  const summary = summarizeIntakeWindow(days, getTodayKey(today), 7, dailyKcalTarget);
  return {
    daysLogged: summary.daysLogged,
    unloggedPastDaysCount: summary.unloggedPastDaysCount,
    weeklyTargetKcal: summary.weeklyTargetKcal,
    weeklyConsumedKcal: summary.weeklyConsumedKcal,
    avgDailyKcal: summary.avgDailyKcal,
    bufferKcal: summary.bufferKcal,
  };
}

export function getFrequentFoodKeys(
  days: Record<string, DayRecord>,
  limit = 6
): FrequentFoodItem[] {
  const map = new Map<string, FrequentFoodItem>();
  const sortedDates = Object.keys(days ?? {}).sort((a, b) => b.localeCompare(a));
  for (const dt of sortedDates) {
    const day = days[dt];
    for (const f of day?.foods ?? []) {
      if (f.isAbsRaid) continue;
      const baseLabel = f.label.replace(/\s*\(\d+(?:\.\d+)?x\)$/, "").trim();
      if (!baseLabel || f.kcal <= 0) continue;
      const key = f.presetId ? `preset:${f.presetId}` : `label:${baseLabel.toLowerCase()}`;
      const mult = f.multiplier && f.multiplier > 0 ? f.multiplier : 1;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          presetId: f.presetId,
          label: baseLabel,
          spot: f.spot,
          kcal: Math.round(f.kcal / mult),
          proteinG: Math.round(f.proteinG / mult),
          carbsG: f.carbsG !== undefined ? Math.round(f.carbsG / mult) : undefined,
          fatG: f.fatG !== undefined ? Math.round(f.fatG / mult) : undefined,
          count: 1,
        });
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function computeWeeklyZone2Stats(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): {
  zone2MinutesThisWeek: number;
  zone2TargetMin: number;
  packInclineCountThisWeek: number;
} {
  const mondayKey = getMondayKey(today);

  let zone2MinutesThisWeek = 0;
  let packInclineCountThisWeek = 0;

  for (let i = 0; i < 7; i++) {
    const dt = shiftDateKey(mondayKey, i);
    const rec = days[dt];
    if (!rec) continue;
    for (const mv of rec.movements ?? []) {
      const preset = MOVEMENT_PRESETS[mv.kind];
      const mins =
        typeof mv.durationMin === "number" && mv.durationMin > 0
          ? mv.durationMin
          : (preset?.zone2Min ?? 0);
      zone2MinutesThisWeek += mins;
      if (mv.kind === "pack_incline") {
        packInclineCountThisWeek += 1;
      }
    }
    for (const wo of rec.workouts ?? []) {
      if (wo.split === "cardio_pool") {
        zone2MinutesThisWeek += wo.durationMin ?? 30;
      }
    }
    if ((rec.swimSportMin ?? 0) > 0 && !(rec.movements ?? []).some((m) => m.kind === "cg_swim")) {
      zone2MinutesThisWeek += rec.swimSportMin ?? 0;
    }
  }

  return {
    zone2MinutesThisWeek,
    zone2TargetMin: 150,
    packInclineCountThisWeek,
  };
}

export function computeDeloadAdvisory(
  days: Record<string, DayRecord>,
  lastDeloadDate: string | null,
  today: Date = new Date()
): { recommended: boolean; sessionsSinceDeload: number; reason: string | null } {
  const todayKey = getTodayKey(today);
  const cutoff = lastDeloadDate || shiftDateKey(todayKey, -42);
  let sessionsSinceDeload = 0;

  for (const [dt, rec] of Object.entries(days)) {
    if (dt < cutoff || dt > todayKey || dt < EPOCH_START_DATE) continue;
    for (const wo of rec.workouts ?? []) {
      if (wo.split !== "cardio_pool") {
        sessionsSinceDeload += wo.split === "ul_combo_a" || wo.split === "ul_combo_b" ? 2 : 1;
      }
    }
  }

  if (sessionsSinceDeload >= 18) {
    return {
      recommended: true,
      sessionsSinceDeload,
      reason: `${sessionsSinceDeload} hard lift sessions since last deload - run 1 week at RIR 2-3 (Low Mana) to clear joint/CNS fatigue.`,
    };
  }
  return {
    recommended: false,
    sessionsSinceDeload,
    reason: null,
  };
}

export function getAllocatedStatPointsTotal(
  statAllocations?: Partial<Record<keyof PlayerStats, number>>
): number {
  if (!statAllocations) return 0;
  return (Object.values(statAllocations) as Array<number | undefined>).reduce<number>(
    (sum, v) => sum + Math.max(0, Math.floor(v ?? 0)),
    0
  );
}

export function getAvailableStatPoints(
  state: Pick<MonarchPersistedState, "legacyXp" | "earnedXp" | "statAllocations">
): number {
  const level = levelFromMonarchXp(state.legacyXp + state.earnedXp).level;
  const allocated = getAllocatedStatPointsTotal(state.statAllocations);
  return getDistributablePoints(level, allocated);
}

function buildStatBreakdownEntry(items: StatSourceItem[]): StatSourceBreakdown {
  const sources = items
    .map((it) => ({
      label: it.label,
      value: Math.max(0, Math.floor(it.value)),
    }))
    .filter((it) => it.value > 0);
  const total = sources.reduce((sum, it) => sum + it.value, 0);
  return { total, sources };
}

export function computeMonarchStatBreakdown(
  state: Pick<
    MonarchPersistedState,
    | "days"
    | "statAllocations"
    | "legacyWorkouts"
    | "benchBest"
    | "exerciseLogs"
    | "totalPrs"
    | "weightEma"
    | "lateNightsSaved"
    | "kcalTarget"
    | "books"
    | "bestActiveStreak"
  >
): MonarchStatBreakdown {
  const dayEntries = Object.entries(state.days ?? {})
    .filter(([dt]) => dt >= EPOCH_START_DATE);
  const epochDays = dayEntries.map(([, d]) => d).filter(Boolean);

  const alloc = {
    STR: Math.max(0, Math.floor(state.statAllocations?.STR ?? 0)),
    AGI: Math.max(0, Math.floor(state.statAllocations?.AGI ?? 0)),
    VIT: Math.max(0, Math.floor(state.statAllocations?.VIT ?? 0)),
    INT: Math.max(0, Math.floor(state.statAllocations?.INT ?? 0)),
    DSC: Math.max(0, Math.floor(state.statAllocations?.DSC ?? 0)),
  };

  // STR (~1.7-1.9 pts/day parity)
  const epochWorkoutsCount = epochDays.reduce(
    (s, d) =>
      s +
      (d.workouts?.length ?? 0) +
      ((d.workouts?.length ?? 0) === 0 && d.survivalFloorCleared ? 1 : 0),
    0
  );
  const totalWorkoutsPts = (state.legacyWorkouts ?? 0) * 2 + epochWorkoutsCount * 2;
  const totalTonnageKg = epochDays.reduce(
    (s, d) =>
      s +
      (d.workouts ?? []).reduce(
        (ws, wo) =>
          ws +
          (wo.combatMeta?.normalizedTonnageKg ??
            wo.tonnageKg ??
            (wo.setsCompleted ?? 0) * 350),
        0
      ),
    0
  );
  const benchHeavyE1rm = getVerifiedBenchE1rm(
    state.benchBest,
    state.exerciseLogs?.cg_bench_heavy
  );
  const epochPrs = epochDays.reduce(
    (s, d) =>
      s +
      (d.workouts ?? []).reduce(
        (ws, wo) => ws + Math.min(2, Math.max(0, wo.prsHit ?? 0)),
        0
      ),
    0
  );
  const verifiedPrimaryPrs =
    epochPrs > 0
      ? epochPrs
      : Math.min(state.totalPrs ?? 0, epochWorkoutsCount * 2);
  const prsAndBench =
    verifiedPrimaryPrs * 1 + Math.max(0, Math.floor((benchHeavyE1rm - 75) / 2.5));
  const trackedLiftsCount = Object.values(state.exerciseLogs ?? {}).filter(
    (log) =>
      log &&
      typeof log.lastDate === "string" &&
      log.lastDate >= EPOCH_START_DATE &&
      (log.sessionsCount ?? 0) >= 1
  ).length;
  const trackedLiftBonus = Math.floor(trackedLiftsCount / 3);

  const strBreakdown = buildStatBreakdownEntry([
    { label: "Lifts", value: totalWorkoutsPts },
    { label: "Tracked Lifts", value: trackedLiftBonus },
    { label: "Tonnage", value: Math.floor(totalTonnageKg / 20000) },
    { label: "PRs & Bench", value: prsAndBench },
    { label: "Allocated", value: alloc.STR },
  ]);

  // AGI (excludes steps_10k/steps_15k from sportSessions; max 1 qualifying cardio/sport day/day)
  const qualifyingCardioSportDays = epochDays.reduce((s, d) => {
    const hasQualifyingMovement = (d.movements ?? []).some(
      (m) =>
        m.kind !== "steps_10k" &&
        m.kind !== "steps_15k" &&
        !m.swimBeforeLiftViolation
    );
    const hasCardioWorkout = (d.workouts ?? []).some(
      (wo) => normalizeSplitId(wo.split as unknown as string) === "cardio_pool"
    );
    return s + (hasQualifyingMovement || hasCardioWorkout ? 1 : 0);
  }, 0);
  const totalEffectiveSteps = epochDays.reduce(
    (s, d) => s + computeMovementStepEquiv(d).effectiveSteps,
    0
  );
  const rawWeightEma = state.weightEma ?? EPOCH_BASELINE_KG;
  const validatedWeightEma =
    Number.isFinite(rawWeightEma) && rawWeightEma >= 40 && rawWeightEma <= 220
      ? rawWeightEma
      : EPOCH_BASELINE_KG;
  const weightLostPts = Math.max(
    0,
    Math.floor((EPOCH_BASELINE_KG - validatedWeightEma) * 1.5)
  );

  const agiBreakdown = buildStatBreakdownEntry([
    { label: "Badminton & Cardio", value: qualifyingCardioSportDays * 2 },
    { label: "Steps", value: Math.floor(totalEffectiveSteps / 20000) },
    { label: "Weight Lost", value: weightLostPts },
    { label: "Allocated", value: alloc.AGI },
  ]);

  // VIT
  const omadSeals = epochDays.filter((d) => isOmadWindowAdhered(d, state.kcalTarget || 1800)).length;
  const fallbackSeals = epochDays.length > 0 ? omadSeals : (state.lateNightsSaved ?? 0);
  let proteinDays = 0;
  let recoverySignals = 0;
  let macroPrecisionDays = 0;
  const kcalTarget = Math.max(MIN_TARGET_KCAL, state.kcalTarget || 1800);

  for (const d of epochDays) {
    const dailyProtein = (d.foods ?? []).reduce((sum, f) => sum + (f.proteinG || 0), 0);
    const dailyKcal = (d.foods ?? []).reduce((sum, f) => sum + (f.kcal || 0), 0);
    const dailyFat = (d.foods ?? []).reduce((sum, f) => sum + (f.fatG ?? 0), 0);
    const dayBudget = kcalTarget + Math.min(600, Math.max(0, d.activeFlexKcal ?? 0));
    if (dailyProtein >= 140) {
      proteinDays += 1;
    }
    if (
      dailyProtein >= 140 &&
      dailyKcal >= effectiveCrashFloor(d) &&
      dailyFat >= FAT_FLOOR_G &&
      dailyKcal <= dayBudget + 150
    ) {
      macroPrecisionDays += 1;
    }
    if (d.waterDone) recoverySignals += 1;
    if (d.electrolytesDone) recoverySignals += 1;
    if (d.creatineDone) recoverySignals += 1;
    const sleep = d.sleepUnionHours ?? d.sleepHours ?? 0;
    if (sleep >= 6.5) recoverySignals += 1;
    const caffeineClean =
      (d.caffeineLogs?.length ?? 0) > 0 &&
      d.caffeineLogs!.every((c) => {
        const dt = new Date(c.timeIso);
        return !Number.isNaN(dt.getTime()) && dt.getHours() < 16;
      });
    if (caffeineClean) recoverySignals += 1;
  }

  const vitBreakdown = buildStatBreakdownEntry([
    { label: "OMAD Seals", value: fallbackSeals > 0 ? Math.max(1, Math.floor(fallbackSeals * 0.75)) : 0 },
    { label: "Protein Days", value: proteinDays > 0 ? Math.max(1, Math.floor(proteinDays * 0.75)) : 0 },
    { label: "Recovery", value: Math.floor(recoverySignals * 0.25) },
    { label: "Allocated", value: alloc.VIT },
  ]);

  // INT (never negative; finishes = +4 INT, pages/6, flex-aware macros, uncapped good weeks)
  const dailyLoggedPages = epochDays.reduce((s, d) => s + getDailyReadingPages(d), 0);
  const finishedBooksCount = (state.books ?? []).filter(
    (b) => b.status === "finished"
  ).length;
  const consecutiveGoodWeeks = computeConsecutiveGoodWeeks(state.days ?? {});

  const intBreakdown = buildStatBreakdownEntry([
    { label: "Reading", value: Math.floor(dailyLoggedPages / 6) + finishedBooksCount * 4 },
    { label: "Macro Precision", value: Math.floor(macroPrecisionDays * 0.75) },
    { label: "Good Weeks", value: consecutiveGoodWeeks * 3 },
    { label: "Allocated", value: alloc.INT },
  ]);

  // DSC (no totalCoreWorkouts double-dip; anchors on active days, best historical streak & sweeps/recovery)
  const bestHist = computeBestHistoricalStreaks(state.days ?? {});
  const bestStreak = Math.max(state.bestActiveStreak ?? 0, bestHist.bestActiveStreak);
  const realActivityDays = epochDays.filter((d) => isRealActivityDay(d)).length;
  const dailySweeps = epochDays.filter((d) => Boolean(d.dailyQuestSweepXpAwarded)).length;
  const recoveryGatesCleared = epochDays.reduce(
    (s, d) => s + (d.penaltyQuestCleared ? 1 : 0) + (d.urgeSurfsCompleted ?? 0),
    0
  );

  const dscBreakdown = buildStatBreakdownEntry([
    { label: "Active Days", value: Math.floor(realActivityDays * 0.75) },
    { label: "Streak", value: Math.floor(bestStreak / 3) },
    {
      label: "Sweeps & Recovery",
      value: Math.floor(dailySweeps + recoveryGatesCleared * 1.5),
    },
    { label: "Allocated", value: alloc.DSC },
  ]);

  // Normalized 0..100 scale proportional to active progress + rolling epoch target
  const maxRawStat = Math.max(
    strBreakdown.total,
    agiBreakdown.total,
    vitBreakdown.total,
    intBreakdown.total,
    dscBreakdown.total
  );
  const dayTarget = Math.max(
    14,
    Math.round(maxRawStat * 1.12),
    Math.round(Math.max(1, epochDays.length) * 1.85)
  );
  const normalize = (v: number) => Math.max(0, Math.min(100, Math.round((v / dayTarget) * 100)));

  return {
    totals: {
      STR: strBreakdown.total,
      AGI: agiBreakdown.total,
      VIT: vitBreakdown.total,
      INT: intBreakdown.total,
      DSC: dscBreakdown.total,
    },
    normalizedTotals: {
      STR: normalize(strBreakdown.total),
      AGI: normalize(agiBreakdown.total),
      VIT: normalize(vitBreakdown.total),
      INT: normalize(intBreakdown.total),
      DSC: normalize(dscBreakdown.total),
    },
    breakdown: {
      STR: strBreakdown,
      AGI: agiBreakdown,
      VIT: vitBreakdown,
      INT: intBreakdown,
      DSC: dscBreakdown,
    },
  };
}

export function computeMonarchStats(state: MonarchPersistedState): PlayerStats {
  return computeMonarchStatBreakdown(state).totals;
}

// ============================================================
// Shadow Army Extractions (Canonical 6 minus Tank)
// ============================================================

export const SHADOW_EXTRACTION_RULES: ShadowExtractionRule[] = [
  {
    id: "iron",
    name: "Iron",
    title: "Iron Golem Vanquisher",
    reason: "Weight EMA <= 110 kg or 10+ workouts completed",
  },
  {
    id: "greed",
    name: "Greed",
    title: "Midnight Fast Sovereign",
    reason: "7+ OMAD late nights saved",
  },
  {
    id: "kaisel",
    name: "Kaisel",
    title: "Sky-Shadow Wyvern",
    reason: "8+ cardio/sport sessions or 80,000+ cumulative effective steps",
  },
  {
    id: "vulcan",
    name: "Vulcan",
    title: "Heavy Bench Crusher",
    reason: "Verified Heavy Bench Press e1RM >= 80 kg (Spotter confirmed >= 80 kg)",
  },
  {
    id: "bellion",
    name: "Bellion",
    title: "Grand Marshal of Shadows",
    reason: "Reached Level 40 (S-Rank) or < 100 kg EMA",
  },
];

export function evaluateShadowExtractions(
  state: Pick<
    MonarchPersistedState,
    | "legacyXp"
    | "earnedXp"
    | "legacyWorkouts"
    | "weightEma"
    | "lateNightsSaved"
    | "benchBest"
    | "exerciseLogs"
    | "days"
    | "extractedShadowIds"
  >
): ShadowExtractionStatus {
  const allDays = Object.entries(state.days ?? {})
    .filter(([dt]) => dt >= EPOCH_START_DATE)
    .map(([, d]) => d);
  const totalWorkouts =
    (state.legacyWorkouts ?? 0) +
    allDays.reduce(
      (sum, d) =>
        sum +
        ((d.workouts?.length ?? 0) > 0
          ? d.workouts.length
          : d.survivalFloorCleared
            ? 1
            : 0),
      0
    );

  const benchHeavyE1rm = getVerifiedBenchE1rm(
    state.benchBest,
    state.exerciseLogs?.cg_bench_heavy
  );

  const cardioSportSessions = allDays.reduce((sum, d) => {
    const mvCount = (d.movements ?? []).filter(
      (m) =>
        m.kind !== "steps_10k" &&
        m.kind !== "steps_15k" &&
        !m.swimBeforeLiftViolation
    ).length;
    const cardioWoCount = (d.workouts ?? []).filter(
      (w) => normalizeSplitId(w.split as unknown as string) === "cardio_pool"
    ).length;
    return sum + mvCount + cardioWoCount;
  }, 0);
  const cumulativeEffectiveSteps = allDays.reduce(
    (sum, d) => sum + computeMovementStepEquiv(d).effectiveSteps,
    0
  );

  const conditions: Record<ShadowExtractionRule["id"], boolean> = {
    iron: state.weightEma <= 110 || totalWorkouts >= 10,
    greed: (state.lateNightsSaved ?? 0) >= 7,
    kaisel: cardioSportSessions >= 8 || cumulativeEffectiveSteps >= 80000,
    vulcan: benchHeavyE1rm >= 80,
    bellion: isBellionUnlocked(state),
  };

  const unlockedRules = SHADOW_EXTRACTION_RULES.filter((rule) => conditions[rule.id]);
  const sanitizedExisting = (state.extractedShadowIds ?? ["igris"]).filter(
    (id) => id !== "tank"
  );
  const claimedSet = new Set(sanitizedExisting);
  const extractedSet = new Set<string>(["igris", ...claimedSet]);
  const newlyUnlocked: ShadowExtractionItem[] = [];

  for (const rule of unlockedRules) {
    extractedSet.add(rule.id);
    if (!claimedSet.has(rule.id)) {
      newlyUnlocked.push({
        id: rule.id,
        name: rule.name,
        title: rule.title,
        reason: rule.reason,
      });
    }
  }

  return {
    extractedIds: Array.from(extractedSet),
    newlyUnlocked,
  };
}

function getWorkoutTonnageKg(wo: WorkoutLogSummary): number {
  if (typeof wo.combatMeta?.normalizedTonnageKg === "number" && wo.combatMeta.normalizedTonnageKg > 0) {
    return wo.combatMeta.normalizedTonnageKg;
  }
  if (typeof wo.tonnageKg === "number" && wo.tonnageKg > 0) return wo.tonnageKg;
  return (wo.exercises ?? []).reduce((s, ex) => s + (ex.tonnageKg || 0), 0);
}

export function computeWeeklyDebrief(
  state: Pick<
    MonarchPersistedState,
    "days" | "rawWeight" | "weightEma" | "lastDebriefWeekKey"
  >,
  today: Date = new Date()
): WeeklyDebriefSummary {
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = localToday.getDay();
  const hour = today.getHours();
  const currentMondayKey = getMondayKey(today);
  const prevMondayKey = shiftDateKey(currentMondayKey, -7);
  const prevSundayKey = shiftDateKey(currentMondayKey, -1);

  const isMonMorningCarryover =
    dow === 1 && hour < 14 && prevSundayKey >= EPOCH_START_DATE;
  const weekStart = isMonMorningCarryover ? prevMondayKey : currentMondayKey;
  const weekEnd = shiftDateKey(weekStart, 6);
  const weekKey = weekStart;
  const shouldPromptBanner =
    ((dow === 0 && hour >= 18) || isMonMorningCarryover) &&
    state.lastDebriefWeekKey !== weekKey;

  const completedCore: Partial<Record<SplitId, boolean>> = {};
  let totalWorkouts = 0;
  let totalTonnageKg = 0;
  let prevWeekTonnageKg = 0;
  let kcalSum = 0;
  let proteinSum = 0;
  let loggedFoodDays = 0;
  let omadSeals7d = 0;
  let zone2Min7d = 0;
  let readingPages7d = 0;

  const prevWeekStart = shiftDateKey(weekStart, -7);
  for (let i = 0; i < 7; i++) {
    const prevDt = shiftDateKey(prevWeekStart, i);
    const prevRec = state.days[prevDt];
    if (prevRec) {
      for (const wo of prevRec.workouts ?? []) {
        prevWeekTonnageKg += getWorkoutTonnageKg(wo);
      }
    }

    const dt = shiftDateKey(weekStart, i);
    const rec = state.days[dt];
    if (!rec) continue;

    for (const wo of rec.workouts ?? []) {
      totalWorkouts += 1;
      totalTonnageKg += getWorkoutTonnageKg(wo);
      const sp = normalizeSplitId(wo.split as unknown as string);
      if (sp === "ul_combo_a") {
        completedCore.upper_a = true;
        completedCore.lower_a = true;
      } else if (sp === "ul_combo_b") {
        completedCore.upper_b = true;
        completedCore.lower_b = true;
      } else if (CORE_SPLIT_ORDER.includes(sp)) {
        completedCore[sp] = true;
      }
      if (sp === "cardio_pool") {
        zone2Min7d += wo.durationMin ?? 30;
      }
    }

    for (const mv of rec.movements ?? []) {
      zone2Min7d +=
        typeof mv.durationMin === "number" && mv.durationMin > 0
          ? mv.durationMin
          : (MOVEMENT_PRESETS[mv.kind]?.zone2Min ?? 0);
    }
    if (
      (rec.swimSportMin ?? 0) > 0 &&
      !(rec.movements ?? []).some((m) => m.kind === "cg_swim")
    ) {
      zone2Min7d += rec.swimSportMin ?? 0;
    }

    const dayKcal = (rec.foods ?? []).reduce((s, f) => s + (f.kcal || 0), 0);
    const dayProtein = (rec.foods ?? []).reduce((s, f) => s + (f.proteinG || 0), 0);
    if (dayKcal >= 800) {
      loggedFoodDays += 1;
      kcalSum += dayKcal;
      proteinSum += dayProtein;
    }
    if (rec.dinnerSkipped || (rec.dinnerOutMode && (rec.foods?.length ?? 0) > 0)) {
      omadSeals7d += 1;
    }
    readingPages7d += getDailyReadingPages(rec);
  }

  const coreGatesCleared = CORE_SPLIT_ORDER.filter((sp) => Boolean(completedCore[sp])).length;

  let prsThisWeek = 0;
  const bestByKey: Record<string, number> = {};
  const sortedDates = Object.keys(state.days ?? {})
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= EPOCH_START_DATE && k <= weekEnd)
    .sort();
  for (const dt of sortedDates) {
    const day = state.days[dt];
    const workouts = [...(day?.workouts ?? [])].sort((a, b) =>
      (a.timeIso || "").localeCompare(b.timeIso || "")
    );
    for (const wo of workouts) {
      const inWeek = dt >= weekStart && dt <= weekEnd;
      if (typeof wo.prsHit === "number") {
        if (inWeek) prsThisWeek += wo.prsHit;
        for (const ex of wo.exercises ?? []) {
          bestByKey[ex.key] = Math.max(bestByKey[ex.key] ?? 0, ex.bestE1rm);
        }
        if (typeof wo.e1rm === "number") {
          bestByKey.cg_bench_heavy = Math.max(bestByKey.cg_bench_heavy ?? 0, wo.e1rm);
        }
        continue;
      }
      const exList = wo.exercises ?? [];
      if (exList.length > 0) {
        for (const ex of exList) {
          const prevBest = bestByKey[ex.key];
          const isPr = prevBest !== undefined && ex.bestE1rm > prevBest;
          if (inWeek && isPr) {
            prsThisWeek += 1;
          }
          bestByKey[ex.key] = Math.max(prevBest ?? 0, ex.bestE1rm);
        }
      } else if (typeof wo.e1rm === "number") {
        const prevBench = bestByKey.cg_bench_heavy;
        if (prevBench !== undefined && wo.e1rm > prevBench) {
          if (inWeek) prsThisWeek += 1;
        }
        bestByKey.cg_bench_heavy = Math.max(prevBench ?? 0, wo.e1rm);
      }
    }
  }

  const daysUpToWeekEnd: Record<string, DayRecord> = {};
  for (const [dt, rec] of Object.entries(state.days ?? {})) {
    if (dt >= EPOCH_START_DATE && dt <= weekEnd) {
      daysUpToWeekEnd[dt] = rec;
    }
  }
  const hasAnyWeighInUpToEnd = Object.values(daysUpToWeekEnd).some(
    (d) => typeof d.scaleWeightKg === "number" && d.scaleWeightKg >= 40
  );
  const trend = recomputeWeightTrend(
    daysUpToWeekEnd,
    EPOCH_BASELINE_KG,
    state.rawWeight || EPOCH_BASELINE_KG,
    DEFAULT_EMA_ALPHA,
    weekEnd,
    { minDateKey: EPOCH_START_DATE }
  );
  const weightEmaKg = hasAnyWeighInUpToEnd ? trend.latestEmaKg : state.weightEma;
  const prevWeekEndKey = shiftDateKey(weekStart, -1);
  const startOfWeekEma =
    trend.series14d.find((p) => p.date === prevWeekEndKey)?.ema ?? EPOCH_BASELINE_KG;
  const weightDelta7dKg = Math.round((weightEmaKg - startOfWeekEma) * 10) / 10;

  return {
    weekKey,
    weekStart,
    weekEnd,
    coreGatesCleared,
    totalWorkouts,
    totalTonnageKg: Math.round(totalTonnageKg),
    prevWeekTonnageKg: Math.round(prevWeekTonnageKg),
    tonnageDeltaKg: Math.round(totalTonnageKg - prevWeekTonnageKg),
    prsThisWeek,
    weightEmaKg,
    weightDelta7dKg,
    avgKcal7d: loggedFoodDays > 0 ? Math.round(kcalSum / loggedFoodDays) : null,
    avgProtein7d: loggedFoodDays > 0 ? Math.round(proteinSum / loggedFoodDays) : null,
    omadSeals7d,
    swiggySavedRs: omadSeals7d * 450,
    zone2Min7d,
    zone2TargetMin: 150,
    readingPages7d,
    shouldPromptBanner,
  };
}

export function getAmbientShadow(
  state: MonarchPersistedState,
  now: Date = new Date()
): AmbientShadowDirective | null {
  const key = getTodayKey(now);
  const day = state.days[key];
  const totals = getDailyTotals(day, state.kcalTarget, state.proteinTargetG);
  const hour = now.getHours();

  if (hour >= 22 || hour < 4) {
    return {
      soldier: "Igris",
      color: "#6366f1",
      title: "IGRIS · SHADOW GUARD (22:00+)",
      message: totals.isActive
        ? "Night window locked (22:00-03:59). Use 90s Urge Surf or <=250 kcal Whey/Eggs/Skyr bridge if hungry."
        : "Late hour reached. Skip heavy stimulants and seal a 2-min sleep unwind to lock continuity cleanly.",
      actionLabel: "NIGHT BRIDGE",
      actionKind: "night_bridge",
    };
  }

  if (state.lowMana && !(day?.workouts.length || day?.survivalFloorCleared)) {
    return {
      soldier: "Beru",
      color: "#8b5cf6",
      title: "BERU · LOW-MANA RECOVERY",
      message: "Short sleep or elevated fatigue: run 2 sets @ RIR 2-3 (100% normalized DMG) or a 5m Recovery Gate.",
      actionLabel: "RECOVERY GATE",
      actionKind: "floor_5m",
    };
  }

  if (state.debloatMode) {
    return {
      soldier: "Tusk",
      color: "#f59e0b",
      title: "TUSK · 36H DE-BLOAT PROTOCOL",
      message: "4L water + electrolytes + Zone-2 sweep; pair high-protein chicken & greens.",
      actionLabel: "LOG DE-BLOAT BOWL",
      actionKind: "debloat_food",
    };
  }

  if (totals.needsProteinSeal) {
    const pFloor = questFloorProteinG(state.proteinTargetG || 165);
    return {
      soldier: "Greed",
      color: "#f59e0b",
      title: "GREED · PROTEIN BRIDGE",
      message: `${totals.proteinG}g P logged so far. Add extra chicken, eggs, Skyr, or optional whey to clear ${pFloor}g P.`,
      actionLabel: "ADD PROTEIN",
      actionKind: "seal_whey",
    };
  }

  if (
    hour >= 17 &&
    totals.omadSealReady &&
    !day?.dinnerSkipped &&
    !day?.flexWindowSealed &&
    !(day?.dinnerOutMode && hour < 21)
  ) {
    return {
      soldier: "Greed",
      color: "#8b5cf6",
      title: day?.dinnerOutMode ? "GREED · 2-MEAL FLEX READY" : "GREED · FUEL SEAL READY",
      message: `${totals.proteinG}g P and >=${totals.crashFloorKcal} kcal cleared. Seal fuel window now (+30 XP).`,
      actionLabel: "SEAL WINDOW",
      actionKind: "lock_skip",
    };
  }

  const streak = computeStreakAndCombo(state.days, now);
  if (!totals.isActive) {
    return {
      soldier: "Igris",
      color: "#3b6cf6",
      title: `IGRIS · DAILY GATE (${streak.comboMultiplier}x COMBO)`,
      message: `One Recovery Gate, movement log, or qualified OMAD entry locks today green (${streak.phoenixUsedThisWeek ? "Phoenix Guard active" : "Phoenix Guard ready"}).`,
    };
  }

  return null;
}

export interface WaistTrendSummary {
  latestCm: number | null;
  firstCm: number | null;
  deltaCm: number | null;
  count: number;
  latestDate: string | null;
}

export function computeWaistTrend(days: Record<string, DayRecord>): WaistTrendSummary {
  const entries = Object.entries(days ?? {})
    .filter(
      ([dt, rec]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(dt) &&
        dt >= EPOCH_START_DATE &&
        typeof rec?.waistCm === "number" &&
        Number.isFinite(rec.waistCm) &&
        rec.waistCm >= 50 &&
        rec.waistCm <= 180
    )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dt, rec]) => ({
      date: dt,
      cm: Math.round((rec.waistCm as number) * 10) / 10,
    }));

  if (entries.length === 0) {
    return {
      latestCm: null,
      firstCm: null,
      deltaCm: null,
      count: 0,
      latestDate: null,
    };
  }

  const firstCm = entries[0].cm;
  const latest = entries[entries.length - 1];
  const deltaCm =
    entries.length >= 2 ? Math.round((latest.cm - firstCm) * 10) / 10 : null;

  return {
    latestCm: latest.cm,
    firstCm,
    deltaCm,
    count: entries.length,
    latestDate: latest.date,
  };
}

export { inferExerciseMetadata };
