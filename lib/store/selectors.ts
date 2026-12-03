import {
  CORE_SPLIT_ORDER,
  normalizeGateRankInput,
  VESSEL_BOSSES,
  type GateRankId,
  type SplitId,
} from "../monarch-catalog";
import { getHunterRank, type HunterRank } from "../ranks";
import { getDistributablePoints, type PlayerStats } from "../stats";
import {
  DEFAULT_EMA_ALPHA,
  localDateKey,
  recomputeWeightTrend,
  shiftDateKey,
} from "../weight-engine";
import type {
  ActiveWorkoutSession,
  AmbientShadowDirective,
  DailyQuestItem,
  DailyQuestStatus,
  DayRecord,
  FrequentFoodItem,
  MonarchPersistedState,
  MonarchStatBreakdown,
  MovementKind,
  PenaltyQuestStatus,
  SessionEffort,
  ShadowExtractionItem,
  ShadowExtractionRule,
  ShadowExtractionStatus,
  StatSourceBreakdown,
  StatSourceItem,
  WeeklyDebriefSummary,
  WeeklyTrainingSummary,
  WorkoutLogSummary,
} from "./types";

// ============================================================
// Pure Helpers & Selectors
// ============================================================

export const EPOCH_START_DATE = "2026-11-30";
export const EPOCH_BASELINE_KG = 114.8;
export const EPOCH_RESET_VERSION = "2026-11-30-v1";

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
  cg_swim: { label: "30m CG Pool (Post-Lift)", grantsFlex: true, xp: 45, zone2Min: 30, stepEquiv: 4500 },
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
    samsungSteps: 0,
    steps10kAwarded: false,
    steps15kAwarded: false,
  };
}

export function epley1Rm(weightKg: number, reps: number): number {
  if (reps <= 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export function isReliableBenchPrSet(reps: number): boolean {
  return reps >= 1 && reps <= 10;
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

export function computeWeeklyTraining(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): WeeklyTrainingSummary {
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dayOfWeek = localToday.getDay(); // 0=Sun..6=Sat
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
  for (let i = 0; i < 21 && !lastCore; i++) {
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
  if (lastCore) {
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

/**
 * Calibrated v2 XP curve: 90 + (L - 1) * 22.
 * At legacyXp = 4850, Piyush starts awakened at Level 18 (B-Rank).
 */
export function xpForLevelStep(level: number): number {
  return 90 + Math.max(level - 1, 0) * 22;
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

export function getDailyReadingPages(day: DayRecord | undefined): number {
  return Math.max(
    0,
    (day?.readingLogs ?? []).reduce((sum, e) => sum + e.pagesDelta, 0)
  );
}

export function isRealActivityDay(day: DayRecord | undefined, readingMin = 5): boolean {
  if (!day) return false;
  const kcalLogged = (day.foods ?? []).reduce((s, f) => s + (f.kcal || 0), 0);
  return (
    Boolean(day.penaltyQuestCleared) ||
    day.survivalFloorCleared ||
    day.workouts.length > 0 ||
    day.movements.length > 0 ||
    kcalLogged >= 400 ||
    day.dinnerSkipped ||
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
  const activeFlexKcal = day?.activeFlexKcal ?? 0;
  const targetKcal = Math.max(1450, kcalTarget) + activeFlexKcal;
  const targetProteinG = Math.max(100, proteinTargetG);
  const hasSealOrAbs = foods.some((f) => f.isAbsRaid || f.isSeal);
  const needsProteinSeal =
    proteinG > 0 && proteinG < 50 && !day?.dinnerSkipped && !hasSealOrAbs;
  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    activeFlexKcal,
    targetKcal,
    targetProteinG,
    isActive: isDayActive(day),
    needsProteinSeal,
  };
}

export function computeMovementStepEquiv(day: DayRecord | undefined): {
  rawSteps: number;
  sportStepEquiv: number;
  effectiveSteps: number;
} {
  const rawSteps = day?.samsungSteps ?? 0;
  const rawSportSum = (day?.movements ?? []).reduce(
    (sum, m) => sum + (MOVEMENT_PRESETS[m.kind]?.stepEquiv ?? 0),
    0
  );
  const sportStepEquiv = Math.min(18000, Math.max(0, rawSportSum));
  return {
    rawSteps,
    sportStepEquiv,
    effectiveSteps: rawSteps + sportStepEquiv,
  };
}

export function computeDailyQuestStatus(
  day: DayRecord | undefined,
  totals: { kcal: number; proteinG: number; targetKcal: number; targetProteinG: number },
  readingMin = 5,
  stepTarget = 12000
): DailyQuestStatus {
  const safeDay = day;
  const { rawSteps, sportStepEquiv, effectiveSteps } = computeMovementStepEquiv(safeDay);
  const pages = getDailyReadingPages(safeDay);
  const gateDone = Boolean(
    safeDay &&
      (safeDay.survivalFloorCleared ||
        safeDay.workouts.length > 0 ||
        safeDay.movements.length > 0 ||
        effectiveSteps >= 8000)
  );
  const proteinFloor = Math.max(totals.targetProteinG - 15, 120);
  const proteinDone = totals.proteinG >= proteinFloor;
  const omadDone = Boolean(safeDay?.dinnerSkipped);
  const readingDone = pages >= Math.max(1, readingMin);
  const stepsDone = effectiveSteps >= Math.max(1000, stepTarget);
  const stepTargetK = Math.round(stepTarget / 1000);

  const items: DailyQuestItem[] = [
    {
      id: "gate",
      label: "Gate / Movement",
      progress: gateDone ? "1/1" : "0/1",
      done: gateDone,
    },
    {
      id: "protein",
      label: "Protein Floor",
      progress: `${totals.proteinG}/${totals.targetProteinG}g`,
      done: proteinDone,
    },
    {
      id: "omad",
      label: "Seal OMAD Window",
      progress: omadDone ? "SEALED" : "OPEN",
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
  const entries: Array<{ date: string; timeIso: string; effort: SessionEffort }> = [];
  for (const [dateKey, day] of Object.entries(days ?? {})) {
    for (const wo of day?.workouts ?? []) {
      if (wo.effort) {
        entries.push({ date: dateKey, timeIso: wo.timeIso, effort: wo.effort });
      }
    }
  }
  if (entries.length === 0) return null;
  entries.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.timeIso.localeCompare(a.timeIso);
  });

  let consecutiveHard = 0;
  for (const item of entries) {
    if (item.effort === "grinder" || item.effort === "fatigued") {
      consecutiveHard += 1;
    } else {
      break;
    }
  }
  return {
    effort: entries[0].effort,
    date: entries[0].date,
    consecutiveHard,
  };
}

export function computeReadingStreak(
  days: Record<string, DayRecord>,
  minPages = 5,
  today: Date = new Date()
): number {
  let streak = 0;
  const todayDone = getDailyReadingPages(days[getTodayKey(today)]) >= minPages;
  const startOffset = todayDone ? 0 : 1;
  for (let i = startOffset; i < 90; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const rec = days[getTodayKey(d)];
    if (getDailyReadingPages(rec) >= minPages) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

export function computeStreakAndCombo(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): {
  activeStreak: number;
  fastingStreak: number;
  comboDay: number;
  comboMultiplier: number;
  igrisShieldedThisWeek: boolean;
} {
  let activeStreak = 0;
  let shieldAvailable = true;
  let igrisShieldedThisWeek = false;
  let consecutiveRestOnly = 0;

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
    if (isRealActivityDay(rec)) {
      activeStreak++;
      consecutiveRestOnly = 0;
    } else if (rec?.restDay && consecutiveRestOnly < 2) {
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
      // Clearing Penalty Quest on the following day bridges 1 missed day without consuming Igris Shield
      consecutiveRestOnly = 0;
    } else if (i < 7 && shieldAvailable) {
      // Only consume Igris Shield when it actually bridges a missed day before an earlier active/rest day
      const nextBackKey = shiftDateKey(todayKey, -(i + 1));
      const nextBackRec = days[nextBackKey];
      const nextDayCounts =
        (todayKey < EPOCH_START_DATE || nextBackKey >= EPOCH_START_DATE) &&
        (isRealActivityDay(nextBackRec) ||
          Boolean(nextBackRec?.restDay && consecutiveRestOnly < 2));
      if (nextDayCounts) {
        shieldAvailable = false;
        igrisShieldedThisWeek = true;
        consecutiveRestOnly = 0;
      } else {
        break;
      }
    } else {
      break;
    }
  }

  // True consecutive dinner-skipped / OMAD-sealed fasting streak
  let fastingStreak = 0;
  const fastStart = days[todayKey]?.dinnerSkipped ? 0 : 1;
  for (let i = fastStart; i < 90; i++) {
    const key = shiftDateKey(todayKey, -i);
    if (days[key]?.dinnerSkipped) {
      fastingStreak++;
    } else {
      break;
    }
  }

  const comboDay = Math.max(activeStreak, 1);
  const comboMultiplier = Math.min(2.5, Math.round((1 + (comboDay - 1) * 0.1) * 10) / 10);

  return {
    activeStreak,
    fastingStreak,
    comboDay,
    comboMultiplier,
    igrisShieldedThisWeek,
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

  let earlierMissedBurnedIgris = false;
  for (let m = 2; m <= 6; m++) {
    const km = shiftDateKey(todayKey, -m);
    if (todayKey >= EPOCH_START_DATE && km < EPOCH_START_DATE) break;
    if (!isDayActive(days[km])) {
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
        earlierMissedBurnedIgris = true;
        break;
      }
    }
  }

  if (!earlierMissedBurnedIgris) {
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
  opts?: { isPr?: boolean }
): number {
  const streak = computeStreakAndCombo(state.days);
  const bellionMult = opts?.isPr && isBellionUnlocked(state) ? 2 : 1;
  return Math.round(baseXp * streak.comboMultiplier * bellionMult);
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

  let streakWeeks = 0;
  for (let w = 0; w < 12; w++) {
    const mon = new Date(currentMonday);
    mon.setDate(currentMonday.getDate() - w * 7);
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

export function computeWeeklyAvgKcal(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): number | null {
  const todayKey = getTodayKey(today);
  const logged: number[] = [];
  for (let i = 0; i < 7; i++) {
    const rec = days[shiftDateKey(todayKey, -i)];
    const sum = (rec?.foods ?? []).reduce((a, f) => a + f.kcal, 0);
    if (sum >= 800) logged.push(sum);
  }
  if (logged.length === 0) return null;
  return Math.round(logged.reduce((a, b) => a + b, 0) / logged.length);
}

export function computeWeeklyCalorieBank(
  days: Record<string, DayRecord>,
  dailyKcalTarget: number,
  today: Date = new Date()
): {
  daysLogged: number;
  weeklyTargetKcal: number;
  weeklyConsumedKcal: number;
  avgDailyKcal: number;
  bufferKcal: number;
} {
  const todayKey = getTodayKey(today);
  let daysLogged = 0;
  let weeklyConsumedKcal = 0;
  for (let i = 0; i < 7; i++) {
    const rec = days[shiftDateKey(todayKey, -i)];
    const sum = (rec?.foods ?? []).reduce((a, f) => a + (f.kcal || 0), 0);
    if (sum >= 400) {
      daysLogged += 1;
      weeklyConsumedKcal += sum;
    }
  }
  const weeklyTargetKcal = daysLogged * Math.max(1450, dailyKcalTarget);
  const avgDailyKcal = daysLogged > 0 ? Math.round(weeklyConsumedKcal / daysLogged) : 0;
  const bufferKcal = weeklyTargetKcal - weeklyConsumedKcal;
  return {
    daysLogged,
    weeklyTargetKcal,
    weeklyConsumedKcal,
    avgDailyKcal,
    bufferKcal,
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
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = localToday.getDay();
  const offsetFromMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(localToday);
  monday.setDate(localToday.getDate() - offsetFromMon);

  let zone2MinutesThisWeek = 0;
  let packInclineCountThisWeek = 0;

  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const rec = days[getTodayKey(d)];
    if (!rec) continue;
    for (const mv of rec.movements ?? []) {
      const preset = MOVEMENT_PRESETS[mv.kind];
      zone2MinutesThisWeek += preset?.zone2Min ?? 0;
      if (mv.kind === "pack_incline") {
        packInclineCountThisWeek += 1;
      }
    }
    for (const wo of rec.workouts ?? []) {
      if (wo.split === "cardio_pool") {
        zone2MinutesThisWeek += 30;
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
    if (dt < cutoff || dt > todayKey) continue;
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
  const dayEntries = Object.entries(state.days ?? {});
  const allDays = dayEntries.map(([, d]) => d).filter(Boolean);
  const epochDays = dayEntries
    .filter(([dt]) => dt >= EPOCH_START_DATE)
    .map(([, d]) => d)
    .filter(Boolean);

  const alloc = {
    STR: Math.max(0, Math.floor(state.statAllocations?.STR ?? 0)),
    AGI: Math.max(0, Math.floor(state.statAllocations?.AGI ?? 0)),
    VIT: Math.max(0, Math.floor(state.statAllocations?.VIT ?? 0)),
    INT: Math.max(0, Math.floor(state.statAllocations?.INT ?? 0)),
    DSC: Math.max(0, Math.floor(state.statAllocations?.DSC ?? 0)),
  };

  // STR
  const totalWorkouts =
    (state.legacyWorkouts ?? 0) +
    allDays.reduce(
      (s, d) =>
        s +
        (d.workouts?.length ?? 0) +
        ((d.workouts?.length ?? 0) === 0 && d.survivalFloorCleared ? 1 : 0),
      0
    );
  const totalTonnageKg = epochDays.reduce(
    (s, d) =>
      s +
      (d.workouts ?? []).reduce(
        (ws, wo) => ws + (wo.tonnageKg ?? (wo.setsCompleted ?? 0) * 350),
        0
      ),
    0
  );
  const benchHeavyE1rm = Math.max(
    state.benchBest?.e1rm ?? 0,
    state.exerciseLogs?.cg_bench_heavy?.bestE1rm ?? 0
  );
  const prsAndBench =
    (state.totalPrs ?? 0) * 3 + Math.max(0, Math.floor((benchHeavyE1rm - 75) / 2.5));
  const trackedLiftsCount = Object.values(state.exerciseLogs ?? {}).filter(
    (log) =>
      log &&
      typeof log.lastDate === "string" &&
      log.lastDate >= EPOCH_START_DATE &&
      (log.sessionsCount ?? 0) >= 1
  ).length;
  const trackedLiftBonus = Math.floor(trackedLiftsCount / 2);

  const strBreakdown = buildStatBreakdownEntry([
    { label: "Lifts", value: totalWorkouts * 1 },
    { label: "Tracked Lifts", value: trackedLiftBonus },
    { label: "Tonnage", value: Math.floor(totalTonnageKg / 10000) },
    { label: "PRs & Bench", value: prsAndBench },
    { label: "Allocated", value: alloc.STR },
  ]);

  // AGI
  const sportSessions = allDays.reduce(
    (s, d) =>
      s +
      (d.movements?.length ?? 0) +
      (d.workouts ?? []).filter(
        (wo) => normalizeSplitId(wo.split as unknown as string) === "cardio_pool"
      ).length,
    0
  );
  const totalEffectiveSteps = allDays.reduce(
    (s, d) => s + computeMovementStepEquiv(d).effectiveSteps,
    0
  );
  const weightLostPts = Math.max(
    0,
    Math.floor((EPOCH_BASELINE_KG - (state.weightEma ?? EPOCH_BASELINE_KG)) * 2)
  );

  const agiBreakdown = buildStatBreakdownEntry([
    { label: "Badminton & Cardio", value: sportSessions * 2 },
    { label: "Steps", value: Math.floor(totalEffectiveSteps / 25000) },
    { label: "Weight Lost", value: weightLostPts },
    { label: "Allocated", value: alloc.AGI },
  ]);

  // VIT
  const daysOmadCount = allDays.filter((d) => Boolean(d.dinnerSkipped)).length;
  const omadSeals = allDays.length > 0 ? daysOmadCount : (state.lateNightsSaved ?? 0);
  let proteinDays = 0;
  let recoverySignals = 0;
  let macroPrecisionDays = 0;
  const kcalTarget = state.kcalTarget || 1800;

  for (const d of allDays) {
    const dailyProtein = (d.foods ?? []).reduce((sum, f) => sum + (f.proteinG || 0), 0);
    const dailyKcal = (d.foods ?? []).reduce((sum, f) => sum + (f.kcal || 0), 0);
    if (dailyProtein >= 140) {
      proteinDays += 1;
    }
    if (dailyProtein >= 140 && dailyKcal > 0 && dailyKcal <= kcalTarget + 150) {
      macroPrecisionDays += 1;
    }
    if (d.waterDone) recoverySignals += 1;
    if (d.electrolytesDone) recoverySignals += 1;
    if (d.creatineDone) recoverySignals += 1;
    if ((d.sleepHours ?? 0) >= 6.5) recoverySignals += 1;
  }

  const vitBreakdown = buildStatBreakdownEntry([
    { label: "OMAD Seals", value: omadSeals },
    { label: "Protein Days", value: proteinDays },
    { label: "Recovery", value: Math.floor(recoverySignals * 0.5) },
    { label: "Allocated", value: alloc.VIT },
  ]);

  // INT
  const dailyLoggedPages = allDays.reduce(
    (s, d) => s + getDailyReadingPages(d),
    0
  );
  const activeBookPages = (state.books ?? [])
    .filter((b) => b.status !== "finished")
    .reduce((s, b) => s + Math.max(0, b.currentPage || 0), 0);
  const totalPagesRead = dailyLoggedPages > 0 ? dailyLoggedPages : activeBookPages;
  const finishedBooksCount = (state.books ?? []).filter(
    (b) => b.status === "finished"
  ).length;
  const consecutiveGoodWeeks = computeConsecutiveGoodWeeks(state.days ?? {});

  const intBreakdown = buildStatBreakdownEntry([
    { label: "Reading", value: Math.floor(totalPagesRead / 15) + finishedBooksCount * 5 },
    { label: "Macro Precision", value: macroPrecisionDays },
    { label: "Good Weeks", value: consecutiveGoodWeeks * 2 },
    { label: "Allocated", value: alloc.INT },
  ]);

  // DSC
  const { activeStreak } = computeStreakAndCombo(state.days ?? {});
  const bestStreak = Math.max(state.bestActiveStreak ?? 0, activeStreak);
  const sweepsAndComebacks = allDays.reduce(
    (s, d) =>
      s +
      (d.dailyQuestSweepXpAwarded ? 1 : 0) +
      (d.penaltyQuestCleared ? 1 : 0),
    0
  );
  const totalCoreWorkouts =
    (state.legacyWorkouts ?? 0) +
    allDays.reduce(
      (s, d) =>
        s +
        (d.workouts ?? []).filter(
          (wo) => normalizeSplitId(wo.split as unknown as string) !== "cardio_pool"
        ).length,
      0
    );

  const dscBreakdown = buildStatBreakdownEntry([
    { label: "Streak", value: bestStreak },
    { label: "Sweeps & Comebacks", value: sweepsAndComebacks },
    { label: "Core Consistency", value: totalCoreWorkouts },
    { label: "Allocated", value: alloc.DSC },
  ]);

  return {
    totals: {
      STR: strBreakdown.total,
      AGI: agiBreakdown.total,
      VIT: vitBreakdown.total,
      INT: intBreakdown.total,
      DSC: dscBreakdown.total,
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
    reason: "Heavy Bench Press e1RM >= 80 kg",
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
  const allDays = Object.values(state.days ?? {});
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
  const benchHeavyE1rm = Math.max(
    state.benchBest?.e1rm ?? 0,
    state.exerciseLogs?.cg_bench_heavy?.bestE1rm ?? 0
  );
  const cardioSportSessions = allDays.reduce((sum, d) => {
    const mvCount = (d.movements ?? []).filter(
      (m) => m.kind !== "steps_10k" && m.kind !== "steps_15k"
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
  const claimedSet = new Set(state.extractedShadowIds ?? ["igris"]);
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
  const dow = localToday.getDay(); // 0=Sun..6=Sat
  const hour = today.getHours();
  const offsetFromMon = dow === 0 ? 6 : dow - 1;
  const currentMonday = new Date(localToday);
  currentMonday.setDate(localToday.getDate() - offsetFromMon);
  const currentMondayKey = getTodayKey(currentMonday);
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
        zone2Min7d += 30;
      }
    }

    for (const mv of rec.movements ?? []) {
      zone2Min7d += MOVEMENT_PRESETS[mv.kind]?.zone2Min ?? 0;
    }
    if (
      (rec.swimSportMin ?? 0) > 0 &&
      !(rec.movements ?? []).some((m) => m.kind === "cg_swim")
    ) {
      zone2Min7d += rec.swimSportMin ?? 0;
    }

    const dayKcal = (rec.foods ?? []).reduce((s, f) => s + (f.kcal || 0), 0);
    const dayProtein = (rec.foods ?? []).reduce((s, f) => s + (f.proteinG || 0), 0);
    if (dayKcal >= 400) {
      loggedFoodDays += 1;
      kcalSum += dayKcal;
      proteinSum += dayProtein;
    }
    if (rec.dinnerSkipped) {
      omadSeals7d += 1;
    }
    readingPages7d += getDailyReadingPages(rec);
  }

  const coreGatesCleared = CORE_SPLIT_ORDER.filter((sp) => Boolean(completedCore[sp])).length;

  let prsThisWeek = 0;
  const bestByKey: Record<string, number> = { cg_bench_heavy: 75 };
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
          bestByKey.cg_bench_heavy = Math.max(bestByKey.cg_bench_heavy ?? 75, wo.e1rm);
        }
        continue;
      }
      const exList = wo.exercises ?? [];
      if (exList.length > 0) {
        for (const ex of exList) {
          const prevBest = bestByKey[ex.key];
          const isPr =
            ex.key === "cg_bench_heavy"
              ? ex.bestE1rm > (prevBest ?? 75)
              : prevBest !== undefined && ex.bestE1rm > prevBest;
          if (inWeek && isPr) {
            prsThisWeek += 1;
          }
          bestByKey[ex.key] = Math.max(prevBest ?? 0, ex.bestE1rm);
        }
      } else if (typeof wo.e1rm === "number") {
        const prevBench = bestByKey.cg_bench_heavy ?? 75;
        if (wo.e1rm > prevBench) {
          if (inWeek) prsThisWeek += 1;
          bestByKey.cg_bench_heavy = wo.e1rm;
        }
      }
    }
  }

  const daysUpToWeekEnd: Record<string, DayRecord> = {};
  for (const [dt, rec] of Object.entries(state.days ?? {})) {
    if (dt <= weekEnd) {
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
    weekEnd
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

  if (state.lowMana && !(day?.workouts.length || day?.survivalFloorCleared)) {
    return {
      soldier: "Beru",
      color: "#8b5cf6",
      title: "BERU · LOW-MANA OVERRIDE",
      message: "Short sleep or fatigued? Run 2 recovery sets @ RIR 2-3 (no failure) or clear the 5m Survival Floor.",
      actionLabel: "CLEAR 5m FLOOR",
      actionKind: "floor_5m",
    };
  }

  if (state.debloatMode) {
    return {
      soldier: "Tusk",
      color: "#f59e0b",
      title: "TUSK · 36H DE-BLOAT RITUAL",
      message: "4L water + electrolytes + potassium; stick to high-protein cucumber-chicken today.",
      actionLabel: "LOG DE-BLOAT BOWL",
      actionKind: "debloat_food",
    };
  }

  if (totals.needsProteinSeal) {
    return {
      soldier: "Greed",
      color: "#f59e0b",
      title: "GREED · LOW-PROTEIN LUNCH GUARD",
      message: `${totals.proteinG}g P logged so far. Add 5 PM 2x Whey+Skyr (+70g P) before closing OMAD or you will crash at 11:30 PM.`,
      actionLabel: "LOG 5 PM WHEY+SKYR",
      actionKind: "seal_whey",
    };
  }

  if (hour >= 17 && totals.proteinG >= 100 && !day?.dinnerSkipped) {
    return {
      soldier: "Greed",
      color: "#8b5cf6",
      title: "GREED · OMAD SEAL READY",
      message: `${totals.proteinG}g P already locked. Close OMAD window now (+30 XP) and pocket midnight Swiggy savings.`,
      actionLabel: "CLOSE OMAD",
      actionKind: "lock_skip",
    };
  }

  const streak = computeStreakAndCombo(state.days, now);
  if (!totals.isActive) {
    return {
      soldier: "Igris",
      color: "#3b6cf6",
      title: `IGRIS · DAILY GATE (${streak.comboMultiplier}x COMBO)`,
      message: `One 5m Floor, movement log, or OMAD entry locks today green (${streak.igrisShieldedThisWeek ? "Weekly Igris Shield active" : "Igris Shield ready"}).`,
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
