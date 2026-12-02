import { SPLITS } from "./monarch-catalog";
import {
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  computeMovementStepEquiv,
  computeStreakAndCombo,
  computeWeeklyCalorieBank,
  epley1Rm,
  getDailyReadingPages,
  getDailyTotals,
  getTodayKey,
  levelFromMonarchXp,
  normalizeSplitId,
} from "./store/selectors";
import type {
  DayRecord,
  MonarchPersistedState,
  SessionEffort,
} from "./store/types";
import {
  DEFAULT_EMA_ALPHA,
  computeAdaptiveTdeeCheckin,
  diffCalendarDays,
  recomputeWeightTrend,
  shiftDateKey,
} from "./weight-engine";

// ============================================================
// Monarch Analytics Engine (Pure, Deterministic Selectors)
// ============================================================

export const CANONICAL_MUSCLE_BUCKETS = [
  "Chest",
  "Back",
  "Quads",
  "Hamstrings",
  "Glutes",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Calves",
  "Core",
] as const;

export type MuscleBucket = (typeof CANONICAL_MUSCLE_BUCKETS)[number];

export interface ExerciseHistoryPoint {
  date: string;
  timeIso: string;
  exerciseName: string;
  bestE1rm: number;
  topWeightKg: number;
  topReps: number;
  topSetLabel: string;
  tonnageKg: number;
  totalSets: number;
  effort?: SessionEffort;
  swapped?: boolean;
}

export interface TrackedExerciseSummary {
  key: string;
  name: string;
  muscleGroup: string;
  sessions: number;
  bestE1rm: number;
  latestDate: string;
}

export interface MuscleVolumeEntry {
  muscle: MuscleBucket;
  sets: number;
  targetMin: number;
  targetMax: number;
  pct: number;
  status: "under" | "optimal" | "high";
}

export interface WeeklyMuscleVolumeSummary {
  weekStart: string;
  weekEnd: string;
  totalSets: number;
  buckets: MuscleVolumeEntry[];
  laggingMuscles: MuscleBucket[];
}

export interface Adherence14dSummary {
  startDate: string;
  endDate: string;
  windowDays: number;
  loggedDays: number;
  workoutsCount: number;
  proteinHitDays: number;
  proteinHitRatePct: number;
  avgKcalLogged: number | null;
  omadSealedDays: number;
  omadSealRatePct: number;
  avgRawSteps: number;
  avgEffectiveSteps: number;
  avgSleepHours: number | null;
  readingHitDays: number;
}

const MUSCLE_VOLUME_TARGETS: Record<
  MuscleBucket,
  { targetMin: number; targetMax: number }
> = {
  Chest: { targetMin: 8, targetMax: 14 },
  Back: { targetMin: 8, targetMax: 14 },
  Quads: { targetMin: 8, targetMax: 14 },
  Hamstrings: { targetMin: 8, targetMax: 14 },
  Glutes: { targetMin: 8, targetMax: 14 },
  Shoulders: { targetMin: 8, targetMax: 14 },
  Biceps: { targetMin: 6, targetMax: 12 },
  Triceps: { targetMin: 6, targetMax: 12 },
  Calves: { targetMin: 6, targetMax: 12 },
  Core: { targetMin: 6, targetMax: 12 },
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function getSortedEpochDates(days: Record<string, DayRecord>): string[] {
  return Object.keys(days ?? {})
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= EPOCH_START_DATE)
    .sort();
}

function dateKeyToLocalNoon(dateKey?: string): Date {
  if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [y, m, d] = dateKey.split("-").map(Number);
    if (y && m && d) {
      return new Date(y, m - 1, d, 12, 0, 0);
    }
  }
  return new Date();
}

function formatTopSetLabel(weightKg: number, reps: number): string {
  if (reps <= 0) return "Logged";
  if (weightKg > 0) return `${weightKg} kg x ${reps}`;
  return `BW x ${reps}`;
}

/**
 * Extracts chronological progression points for a single exercise key across
 * all workouts since EPOCH_START_DATE, with legacy bench-only fallback.
 */
export function extractExerciseHistory(
  days: Record<string, DayRecord>,
  exerciseKey: string
): ExerciseHistoryPoint[] {
  if (!exerciseKey) return [];
  const dates = getSortedEpochDates(days);
  const points: ExerciseHistoryPoint[] = [];

  for (const dt of dates) {
    const day = days[dt];
    const workouts = [...(day?.workouts ?? [])].sort((a, b) =>
      (a.timeIso || "").localeCompare(b.timeIso || "")
    );

    for (const wo of workouts) {
      const exercises = wo.exercises ?? [];
      if (exercises.length > 0) {
        for (const ex of exercises) {
          if (ex.key !== exerciseKey) continue;
          const sets = ex.sets ?? [];
          let topWeightKg = 0;
          let topReps = 0;
          let bestScore = -1;

          for (const s of sets) {
            const w = Number(s.weightKg) || 0;
            const r = Number(s.reps) || 0;
            const score = w > 0 ? epley1Rm(w, r) : r;
            if (
              score > bestScore ||
              (score === bestScore &&
                (w > topWeightKg || (w === topWeightKg && r > topReps)))
            ) {
              bestScore = score;
              topWeightKg = w;
              topReps = r;
            }
          }

          const computedE1rm =
            ex.bestE1rm > 0
              ? round1(ex.bestE1rm)
              : topWeightKg > 0 && topReps > 0
                ? epley1Rm(topWeightKg, topReps)
                : topReps;

          const computedTonnage =
            ex.tonnageKg > 0
              ? Math.round(ex.tonnageKg)
              : Math.round(
                  sets.reduce(
                    (sum, s) =>
                      sum +
                      (s.weightKg > 0 && s.reps > 0 ? s.weightKg * s.reps : 0),
                    0
                  )
                );

          points.push({
            date: dt,
            timeIso: wo.timeIso || `${dt}T20:30:00+05:30`,
            exerciseName: ex.name,
            bestE1rm: computedE1rm,
            topWeightKg,
            topReps,
            topSetLabel: formatTopSetLabel(topWeightKg, topReps),
            tonnageKg: computedTonnage,
            totalSets: sets.length,
            effort: wo.effort,
            swapped: ex.swapped,
          });
        }
      } else if (
        exerciseKey === "cg_bench_heavy" &&
        wo.benchWeightKg &&
        wo.benchWeightKg > 0 &&
        wo.benchReps &&
        wo.benchReps > 0
      ) {
        const w = wo.benchWeightKg;
        const r = wo.benchReps;
        const bestE1rm =
          wo.e1rm && wo.e1rm > 0 ? round1(wo.e1rm) : epley1Rm(w, r);
        points.push({
          date: dt,
          timeIso: wo.timeIso || `${dt}T20:30:00+05:30`,
          exerciseName: "Flat Barbell Bench Press (Strength)",
          bestE1rm,
          topWeightKg: w,
          topReps: r,
          topSetLabel: formatTopSetLabel(w, r),
          tonnageKg: Math.round(w * r),
          totalSets: 1,
          effort: wo.effort,
          swapped: false,
        });
      }
    }
  }

  return points;
}

/**
 * Lists all tracked exercises across logged workouts since EPOCH_START_DATE,
 * sorted by session count descending then latest date descending.
 */
export function listTrackedExercises(
  days: Record<string, DayRecord>
): TrackedExerciseSummary[] {
  const dates = getSortedEpochDates(days);
  const map = new Map<string, TrackedExerciseSummary>();

  for (const dt of dates) {
    const day = days[dt];
    const workouts = [...(day?.workouts ?? [])].sort((a, b) =>
      (a.timeIso || "").localeCompare(b.timeIso || "")
    );

    for (const wo of workouts) {
      const exercises = wo.exercises ?? [];
      const seenInWorkout = new Set<string>();

      if (exercises.length > 0) {
        for (const ex of exercises) {
          if (!ex.key) continue;
          const e1rm =
            ex.bestE1rm > 0
              ? round1(ex.bestE1rm)
              : (ex.sets ?? []).reduce((max, s) => {
                  const v = s.weightKg > 0 ? epley1Rm(s.weightKg, s.reps) : s.reps;
                  return Math.max(max, v);
                }, 0);

          const existing = map.get(ex.key);
          if (existing) {
            if (!seenInWorkout.has(ex.key)) {
              existing.sessions += 1;
            }
            existing.bestE1rm = Math.max(existing.bestE1rm, e1rm);
            if (dt >= existing.latestDate) {
              existing.latestDate = dt;
              existing.name = ex.name || existing.name;
              existing.muscleGroup = ex.muscleGroup || existing.muscleGroup;
            }
          } else {
            map.set(ex.key, {
              key: ex.key,
              name: ex.name || ex.key,
              muscleGroup: ex.muscleGroup || "Other",
              sessions: 1,
              bestE1rm: e1rm,
              latestDate: dt,
            });
          }
          seenInWorkout.add(ex.key);
        }
      } else if (
        wo.benchWeightKg &&
        wo.benchWeightKg > 0 &&
        wo.benchReps &&
        wo.benchReps > 0
      ) {
        const key = "cg_bench_heavy";
        const e1rm =
          wo.e1rm && wo.e1rm > 0
            ? round1(wo.e1rm)
            : epley1Rm(wo.benchWeightKg, wo.benchReps);
        const existing = map.get(key);
        if (existing) {
          existing.sessions += 1;
          existing.bestE1rm = Math.max(existing.bestE1rm, e1rm);
          if (dt >= existing.latestDate) {
            existing.latestDate = dt;
          }
        } else {
          map.set(key, {
            key,
            name: "Flat Barbell Bench Press (Strength)",
            muscleGroup: "Chest",
            sessions: 1,
            bestE1rm: e1rm,
            latestDate: dt,
          });
        }
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.sessions - a.sessions ||
      b.latestDate.localeCompare(a.latestDate) ||
      b.bestE1rm - a.bestE1rm ||
      a.name.localeCompare(b.name)
  );
}

function mapSegmentToBuckets(
  segment: string,
  isPrimaryCandidate: boolean
): MuscleBucket[] {
  const t = segment.trim().toLowerCase();
  if (!t) return [];
  if (/cardio|conditioning|mobility|sport/.test(t)) return [];
  if (!isPrimaryCandidate && t === "core bracing") return [];

  if (t === "arms") return ["Biceps", "Triceps"];
  if (t === "legs") return ["Quads", "Hamstrings"];
  if (t.includes("chest")) return ["Chest"];
  if (t.includes("back") || t.includes("lat")) return ["Back"];
  if (t.includes("quad") || t.includes("knee")) return ["Quads"];
  if (t.includes("hamstring")) return ["Hamstrings"];
  if (t.includes("glute")) return ["Glutes"];
  if (t.includes("shoulder") || t.includes("delt")) return ["Shoulders"];
  if (t.includes("bicep")) return ["Biceps"];
  if (t.includes("tricep")) return ["Triceps"];
  if (t.includes("calv") || t.includes("calf")) return ["Calves"];
  if (t.includes("core")) return ["Core"];
  return [];
}

function resolveMuscleCredits(
  muscleGroup: string
): Partial<Record<MuscleBucket, number>> {
  const parts = String(muscleGroup || "")
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);

  const credits: Partial<Record<MuscleBucket, number>> = {};
  let primaryAssigned = false;

  for (const part of parts) {
    const buckets = mapSegmentToBuckets(part, !primaryAssigned);
    if (buckets.length === 0) continue;

    if (!primaryAssigned) {
      // Compound bucket keyword like "Arms" alone grants 1.0 to both Biceps and Triceps,
      // or 0.5 each if combined with another group (e.g. "Arms + Delts").
      const primaryWeight =
        buckets.length > 1 && parts.length > 1 ? 0.5 : 1;
      for (const b of buckets) {
        credits[b] = Math.max(credits[b] ?? 0, primaryWeight);
      }
      primaryAssigned = true;
    } else {
      for (const b of buckets) {
        if (credits[b] === undefined) {
          credits[b] = 0.5;
        }
      }
    }
  }

  return credits;
}

/**
 * Computes Mon-Sun weekly working-set volume across the 10 canonical muscle buckets.
 */
export function computeWeeklyMuscleVolume(
  days: Record<string, DayRecord>,
  today: Date = new Date()
): WeeklyMuscleVolumeSummary {
  const localToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );
  const dow = localToday.getDay(); // 0=Sun..6=Sat
  const offsetFromMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(localToday);
  monday.setDate(localToday.getDate() - offsetFromMon);

  const weekStart = getTodayKey(monday);
  const weekEnd = shiftDateKey(weekStart, 6);

  const totals: Record<MuscleBucket, number> = {
    Chest: 0,
    Back: 0,
    Quads: 0,
    Hamstrings: 0,
    Glutes: 0,
    Shoulders: 0,
    Biceps: 0,
    Triceps: 0,
    Calves: 0,
    Core: 0,
  };

  let totalSets = 0;

  for (let i = 0; i < 7; i++) {
    const dt = shiftDateKey(weekStart, i);
    if (dt < EPOCH_START_DATE) continue;
    const rec = days?.[dt];
    if (!rec) continue;

    for (const wo of rec.workouts ?? []) {
      const exercises = wo.exercises ?? [];
      if (exercises.length > 0) {
        for (const ex of exercises) {
          const setCount = ex.sets?.length ?? 0;
          if (setCount <= 0) continue;
          const credits = resolveMuscleCredits(ex.muscleGroup);
          let matched = false;
          for (const bucket of CANONICAL_MUSCLE_BUCKETS) {
            const mult = credits[bucket];
            if (mult && mult > 0) {
              totals[bucket] += setCount * mult;
              matched = true;
            }
          }
          if (matched) {
            totalSets += setCount;
          }
        }
      } else if (
        wo.benchWeightKg &&
        wo.benchWeightKg > 0 &&
        wo.benchReps &&
        wo.benchReps > 0
      ) {
        const legacySets = Math.min(3, Math.max(1, wo.setsCompleted || 3));
        totals.Chest += legacySets;
        totalSets += legacySets;
      }
    }
  }

  const buckets: MuscleVolumeEntry[] = CANONICAL_MUSCLE_BUCKETS.map(
    (muscle) => {
      const sets = round1(totals[muscle]);
      const { targetMin, targetMax } = MUSCLE_VOLUME_TARGETS[muscle];
      const pct = Math.min(100, Math.round((sets / targetMax) * 100));
      const status: "under" | "optimal" | "high" =
        sets < targetMin ? "under" : sets > targetMax ? "high" : "optimal";
      return {
        muscle,
        sets,
        targetMin,
        targetMax,
        pct,
        status,
      };
    }
  );

  const laggingMuscles = buckets
    .filter((b) => b.status === "under")
    .map((b) => b.muscle);

  return {
    weekStart,
    weekEnd,
    totalSets,
    buckets,
    laggingMuscles,
  };
}

/**
 * Computes 14-day adherence metrics ending on `today`, clamped at EPOCH_START_DATE.
 */
export function compute14DayAdherence(
  days: Record<string, DayRecord>,
  kcalTarget: number,
  proteinTargetG: number,
  stepTarget: number,
  today: Date = new Date(),
  readingMin = 5
): Adherence14dSummary {
  const endDate = getTodayKey(today);
  const rawStart = shiftDateKey(endDate, -13);
  const startDate = rawStart < EPOCH_START_DATE ? EPOCH_START_DATE : rawStart;

  if (endDate < EPOCH_START_DATE) {
    return {
      startDate: EPOCH_START_DATE,
      endDate,
      windowDays: 0,
      loggedDays: 0,
      workoutsCount: 0,
      proteinHitDays: 0,
      proteinHitRatePct: 0,
      avgKcalLogged: null,
      omadSealedDays: 0,
      omadSealRatePct: 0,
      avgRawSteps: 0,
      avgEffectiveSteps: 0,
      avgSleepHours: null,
      readingHitDays: 0,
    };
  }

  const windowDays = Math.max(1, diffCalendarDays(startDate, endDate) + 1);
  const safeProteinTarget = Math.max(100, proteinTargetG || 165);
  const proteinFloor = Math.max(safeProteinTarget - 15, 120);
  const safeReadingMin = Math.max(1, readingMin);
  // Keep unused-param signature clean while respecting callers passing targets
  void kcalTarget;
  void stepTarget;

  let loggedDays = 0;
  let workoutsCount = 0;
  let proteinHitDays = 0;
  let omadSealedDays = 0;
  let readingHitDays = 0;

  let kcalSum = 0;
  let kcalDays = 0;

  let rawStepsSum = 0;
  let rawStepsDays = 0;

  let effStepsSum = 0;
  let effStepsDays = 0;

  let sleepSum = 0;
  let sleepDays = 0;

  for (let i = 0; i < windowDays; i++) {
    const dt = shiftDateKey(startDate, i);
    const day = days?.[dt];
    if (!day) continue;

    const hasAnyLog =
      (day.workouts ?? []).length > 0 ||
      (day.movements ?? []).length > 0 ||
      (day.foods ?? []).length > 0 ||
      (day.readingLogs ?? []).length > 0 ||
      Boolean(day.survivalFloorCleared) ||
      Boolean(day.dinnerSkipped) ||
      Boolean(day.restDay) ||
      (day.samsungSteps ?? 0) > 0 ||
      typeof day.scaleWeightKg === "number";
    if (hasAnyLog) {
      loggedDays += 1;
    }

    workoutsCount += (day.workouts ?? []).length;

    const totals = getDailyTotals(day, kcalTarget, proteinTargetG);
    if (totals.proteinG >= proteinFloor) {
      proteinHitDays += 1;
    }
    if (totals.kcal >= 400) {
      kcalSum += totals.kcal;
      kcalDays += 1;
    }

    if (day.dinnerSkipped) {
      omadSealedDays += 1;
    }

    const { rawSteps, effectiveSteps } = computeMovementStepEquiv(day);
    if (rawSteps > 0) {
      rawStepsSum += rawSteps;
      rawStepsDays += 1;
    }
    if (effectiveSteps > 0) {
      effStepsSum += effectiveSteps;
      effStepsDays += 1;
    }

    if (typeof day.sleepHours === "number" && day.sleepHours > 0) {
      sleepSum += day.sleepHours;
      sleepDays += 1;
    }

    if (getDailyReadingPages(day) >= safeReadingMin) {
      readingHitDays += 1;
    }
  }

  return {
    startDate,
    endDate,
    windowDays,
    loggedDays,
    workoutsCount,
    proteinHitDays,
    proteinHitRatePct: Math.round((proteinHitDays / windowDays) * 100),
    avgKcalLogged: kcalDays > 0 ? Math.round(kcalSum / kcalDays) : null,
    omadSealedDays,
    omadSealRatePct: Math.round((omadSealedDays / windowDays) * 100),
    avgRawSteps: rawStepsDays > 0 ? Math.round(rawStepsSum / rawStepsDays) : 0,
    avgEffectiveSteps:
      effStepsDays > 0 ? Math.round(effStepsSum / effStepsDays) : 0,
    avgSleepHours: sleepDays > 0 ? round1(sleepSum / sleepDays) : null,
    readingHitDays,
  };
}

function sanitizeAsciiText(text: string): string {
  return text
    .replace(/\u2014/g, " - ")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-");
}

function getSplitDisplayLabel(splitRaw: string): string {
  const norm = normalizeSplitId(splitRaw);
  const found = SPLITS.find((s) => s.id === norm);
  return found ? found.label : norm;
}

function resolveLatestBodyFatPct(
  state: MonarchPersistedState,
  endDateKey: string
): number | null {
  const dates = getSortedEpochDates(state.days).filter((d) => d <= endDateKey);
  for (let i = dates.length - 1; i >= 0; i--) {
    const bf = state.days[dates[i]]?.bodyFatPct;
    if (typeof bf === "number" && Number.isFinite(bf) && bf > 0) {
      return round1(bf);
    }
  }
  if (
    typeof state.bodyFatPct === "number" &&
    Number.isFinite(state.bodyFatPct) &&
    state.bodyFatPct > 0
  ) {
    return round1(state.bodyFatPct);
  }
  return null;
}

/**
 * Generates a compact, zero-bloat Markdown + JSON digest of the last 14 days
 * ready to paste into any AI coach with zero API cost.
 */
export function buildAiCoachBrief(
  state: MonarchPersistedState,
  todayKey?: string
): string {
  const refDate = dateKeyToLocalNoon(todayKey);
  const resolvedTodayKey =
    todayKey && /^\d{4}-\d{2}-\d{2}$/.test(todayKey)
      ? todayKey
      : getTodayKey(refDate);

  const kcalTarget = state.kcalTarget || 1800;
  const proteinTargetG = state.proteinTargetG || 165;
  const stepTarget = state.stepTarget || 12000;
  const readingMin = state.readingMinPages || 5;

  const levelInfo = levelFromMonarchXp(state.legacyXp + state.earnedXp);
  const streakInfo = computeStreakAndCombo(state.days, refDate);
  const weightTrend = recomputeWeightTrend(
    state.days,
    EPOCH_BASELINE_KG,
    state.rawWeight,
    DEFAULT_EMA_ALPHA,
    resolvedTodayKey
  );
  const tdee = computeAdaptiveTdeeCheckin(
    state.days,
    kcalTarget,
    weightTrend,
    resolvedTodayKey
  );
  const latestBfPct = resolveLatestBodyFatPct(state, resolvedTodayKey);
  const adherence = compute14DayAdherence(
    state.days,
    kcalTarget,
    proteinTargetG,
    stepTarget,
    refDate,
    readingMin
  );
  const calorieBank = computeWeeklyCalorieBank(
    state.days,
    kcalTarget,
    refDate
  );
  const muscleVolume = computeWeeklyMuscleVolume(state.days, refDate);
  const trackedExercises = listTrackedExercises(state.days);

  const lines: string[] = [];
  lines.push(`# MONARCH AI COACH BRIEF (${resolvedTodayKey})`);
  lines.push(
    `- **Hunter**: Lvl ${levelInfo.level} ${levelInfo.rank.title} | Active Streak: ${streakInfo.activeStreak}d (${streakInfo.comboMultiplier}x combo) | OMAD Streak: ${streakInfo.fastingStreak}d`
  );
  const rateText =
    weightTrend.weeklyRateKg !== null
      ? `${weightTrend.weeklyRateKg >= 0 ? "+" : ""}${weightTrend.weeklyRateKg} kg/wk`
      : "calibrating";
  const bfText = latestBfPct !== null ? ` | BF: ${latestBfPct}%` : "";
  lines.push(
    `- **Weight**: Raw ${weightTrend.latestRawKg} kg | EMA ${weightTrend.latestEmaKg} kg (Best ${weightTrend.bestEmaKg} kg) | Rate: ${rateText}${bfText}`
  );
  lines.push(
    `- **Adaptive TDEE Verdict**: ${sanitizeAsciiText(tdee.headline)} (Target: ${kcalTarget} kcal -> Rec: ${tdee.recommendedKcal} kcal)`
  );
  lines.push("");

  lines.push(`## 14-Day Adherence (${adherence.startDate} -> ${adherence.endDate}, ${adherence.windowDays}d)`);
  lines.push(
    `- **Workouts**: ${adherence.workoutsCount} | **Protein Floor Hits**: ${adherence.proteinHitDays}/${adherence.windowDays} (${adherence.proteinHitRatePct}%) | **OMAD Sealed**: ${adherence.omadSealedDays}/${adherence.windowDays} (${adherence.omadSealRatePct}%)`
  );
  lines.push(
    `- **Avg Intake**: ${adherence.avgKcalLogged !== null ? `${adherence.avgKcalLogged} kcal` : "n/a"} | **7d Calorie Bank**: ${calorieBank.daysLogged}d logged, avg ${calorieBank.avgDailyKcal} kcal/d, buffer ${calorieBank.bufferKcal >= 0 ? `+${calorieBank.bufferKcal}` : calorieBank.bufferKcal} kcal vs ${calorieBank.weeklyTargetKcal} target`
  );
  lines.push(
    `- **Steps**: Avg ${adherence.avgRawSteps.toLocaleString("en-US")} raw / ${adherence.avgEffectiveSteps.toLocaleString("en-US")} eff | **Avg Sleep**: ${adherence.avgSleepHours !== null ? `${adherence.avgSleepHours}h` : "n/a"} | **Reading Hits**: ${adherence.readingHitDays}/${adherence.windowDays}d`
  );
  lines.push("");

  lines.push(
    `## Weekly Muscle Volume (${muscleVolume.weekStart} -> ${muscleVolume.weekEnd}, ${muscleVolume.totalSets} working sets)`
  );
  const bucketSummaries = muscleVolume.buckets.map(
    (b) => `${b.muscle}: ${b.sets}/${b.targetMin}-${b.targetMax} (${b.status})`
  );
  lines.push(`- ${bucketSummaries.join(" | ")}`);
  lines.push(
    `- **Lagging Muscles (< min)**: ${muscleVolume.laggingMuscles.length > 0 ? muscleVolume.laggingMuscles.join(", ") : "None"}`
  );
  lines.push("");

  // Recent workouts over the 14d adherence window
  const recentWorkouts: Array<{
    date: string;
    split: string;
    effort: string;
    durationMin: number | null;
    tonnageKg: number | null;
    topSets: string[];
  }> = [];

  for (let i = 0; i < adherence.windowDays; i++) {
    const dt = shiftDateKey(resolvedTodayKey, -i);
    if (dt < EPOCH_START_DATE) break;
    const day = state.days?.[dt];
    if (!day) continue;
    const wos = [...(day.workouts ?? [])].reverse();
    for (const wo of wos) {
      const topSets: string[] = [];
      if (wo.exercises && wo.exercises.length > 0) {
        for (const ex of wo.exercises) {
          const sets = ex.sets ?? [];
          let bestW = 0;
          let bestR = 0;
          let bestScore = -1;
          for (const s of sets) {
            const score = s.weightKg > 0 ? epley1Rm(s.weightKg, s.reps) : s.reps;
            if (score > bestScore) {
              bestScore = score;
              bestW = s.weightKg;
              bestR = s.reps;
            }
          }
          const setLabel = formatTopSetLabel(bestW, bestR);
          const e1rmStr =
            bestW > 0 && ex.bestE1rm > 0 ? ` (e1RM ${ex.bestE1rm} kg)` : "";
          topSets.push(
            `${sanitizeAsciiText(ex.name)}: ${setLabel}${e1rmStr} x${sets.length}s`
          );
        }
      } else if (wo.benchWeightKg && wo.benchReps) {
        topSets.push(
          `Bench: ${wo.benchWeightKg} kg x ${wo.benchReps} (e1RM ${wo.e1rm ?? epley1Rm(wo.benchWeightKg, wo.benchReps)} kg)`
        );
      }

      recentWorkouts.push({
        date: dt,
        split: getSplitDisplayLabel(wo.split as unknown as string),
        effort: wo.effort ?? "unrated",
        durationMin: wo.durationMin ?? null,
        tonnageKg: wo.tonnageKg ?? null,
        topSets,
      });
    }
  }

  lines.push("## Recent Workouts (Last 14d)");
  if (recentWorkouts.length === 0) {
    lines.push("- No workouts logged in this window.");
  } else {
    for (const rw of recentWorkouts) {
      const metaParts = [
        rw.split,
        `effort: ${rw.effort}`,
        rw.durationMin ? `${rw.durationMin}m` : null,
        rw.tonnageKg ? `${rw.tonnageKg} kg tonnage` : null,
      ].filter(Boolean);
      const setsText = rw.topSets.length > 0 ? ` -> ${rw.topSets.join("; ")}` : "";
      lines.push(`- **${rw.date}** [${metaParts.join(" | ")}]${setsText}`);
    }
  }
  lines.push("");

  // Last 7 days daily nutrition & movement table
  const tableRows: Array<{
    date: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    omad: boolean;
    rawSteps: number;
    sportStepEquiv: number;
    sleepHours: number | null;
    readingPages: number;
  }> = [];

  for (let i = 0; i < 7; i++) {
    const dt = shiftDateKey(resolvedTodayKey, -i);
    if (dt < EPOCH_START_DATE) break;
    const day = state.days?.[dt];
    const totals = getDailyTotals(day, kcalTarget, proteinTargetG);
    const steps = computeMovementStepEquiv(day);
    tableRows.push({
      date: dt,
      kcal: Math.round(totals.kcal),
      proteinG: Math.round(totals.proteinG),
      carbsG: Math.round(totals.carbsG),
      fatG: Math.round(totals.fatG),
      omad: Boolean(day?.dinnerSkipped),
      rawSteps: steps.rawSteps,
      sportStepEquiv: steps.sportStepEquiv,
      sleepHours:
        typeof day?.sleepHours === "number" && day.sleepHours > 0
          ? round1(day.sleepHours)
          : null,
      readingPages: getDailyReadingPages(day),
    });
  }

  lines.push("## Last 7 Days Nutrition & Movement");
  lines.push("| Date | Kcal | P/C/F (g) | OMAD | Steps (Raw + Sport) | Sleep | Reading |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const r of tableRows) {
    const pcf = `${r.proteinG}/${r.carbsG}/${r.fatG}`;
    const omadStr = r.omad ? "Sealed" : "Open";
    const stepStr =
      r.sportStepEquiv > 0
        ? `${r.rawSteps} (+${r.sportStepEquiv})`
        : `${r.rawSteps}`;
    const sleepStr = r.sleepHours !== null ? `${r.sleepHours}h` : "-";
    const readStr = `${r.readingPages}p`;
    lines.push(
      `| ${r.date} | ${r.kcal} | ${pcf} | ${omadStr} | ${stepStr} | ${sleepStr} | ${readStr} |`
    );
  }
  lines.push("");

  const jsonPayload = {
    date: resolvedTodayKey,
    hunter: {
      level: levelInfo.level,
      rank: levelInfo.rank.title,
      activeStreakDays: streakInfo.activeStreak,
      fastingStreakDays: streakInfo.fastingStreak,
      comboMultiplier: streakInfo.comboMultiplier,
    },
    weight: {
      rawKg: weightTrend.latestRawKg,
      emaKg: weightTrend.latestEmaKg,
      bestEmaKg: weightTrend.bestEmaKg,
      weeklyRateKg: weightTrend.weeklyRateKg,
      fluctuationStatus: weightTrend.fluctuationStatus,
      bodyFatPct: latestBfPct,
    },
    targets: {
      kcalTarget,
      proteinTargetG,
      stepTarget,
      recommendedKcal: tdee.recommendedKcal,
      tdeeStatus: tdee.status,
    },
    adherence14d: adherence,
    calorieBank7d: calorieBank,
    weeklyMuscleVolume: {
      weekStart: muscleVolume.weekStart,
      weekEnd: muscleVolume.weekEnd,
      totalSets: muscleVolume.totalSets,
      laggingMuscles: muscleVolume.laggingMuscles,
      buckets: muscleVolume.buckets,
    },
    topTrackedExercises: trackedExercises.slice(0, 6),
    last7Days: tableRows,
  };

  lines.push("<details>");
  lines.push("<summary>JSON Digest</summary>");
  lines.push("");
  lines.push("```json");
  lines.push(sanitizeAsciiText(JSON.stringify(jsonPayload, null, 2)));
  lines.push("```");
  lines.push("</details>");

  return sanitizeAsciiText(lines.join("\n"));
}
