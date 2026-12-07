import { sanitizeToAsciiSystemText } from "./lore-voice";
import { inferExerciseMetadata, SPLITS, type ExerciseSpec } from "./monarch-catalog";
import {
  computeAuthoritativeReadinessAndFatigue,
  computeIronTrials,
} from "./boss-engine";
import {
  calibratedE1rm,
  computeMovementStepEquiv,
  computePenaltyQuestStatus,
  computeStreakAndCombo,
  computeWaistTrend,
  computeWeeklyCalorieBank,
  computeWeeklyZone2Stats,
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  FAT_FLOOR_G,
  getDailyReadingPages,
  getDailyTotals,
  getMondayKey,
  getTodayKey,
  isOmadWindowAdhered,
  levelFromMonarchXp,
  normalizeSplitId,
  questFloorProteinG,
} from "./store/selectors";
import type {
  DayRecord,
  JointFlagId,
  MonarchPersistedState,
  SessionEffort,
  TechniqueId,
} from "./store/types";
import {
  computeAdaptiveTdeeCheckin,
  DEFAULT_EMA_ALPHA,
  diffCalendarDays,
  recomputeWeightTrend,
  shiftDateKey,
} from "./weight-engine";

// ============================================================
// Monarch Analytics, Progression & Tactical ML Engine (v4.0)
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

export const TECHNIQUE_FACTOR: Record<TechniqueId, number> = {
  standard: 1.0,
  tempo_3s: 1.06,
  pause_2s: 1.08,
  rep_1_5: 1.18,
};

export function computeEffectiveE1rm(
  effectiveWeightKg: number,
  reps: number,
  technique: TechniqueId = "standard"
): number {
  const factor = TECHNIQUE_FACTOR[technique] ?? 1.0;
  return round1(calibratedE1rm(effectiveWeightKg, reps) * factor);
}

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
  mv: number;
  mev: number;
  mavLow: number;
  mavHigh: number;
  mrv: number;
  proRatedMin: number;
  isOverMrv: boolean;
  pct: number;
  status: "under" | "optimal" | "high";
}

export interface WeeklyMuscleVolumeSummary {
  weekStart: string;
  weekEnd: string;
  totalSets: number;
  isDeloadBand: boolean;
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

const MUSCLE_VOLUME_LANDMARKS: Record<
  MuscleBucket,
  { mv: number; mev: number; mavLow: number; mavHigh: number; mrv: number }
> = {
  Chest: { mv: 4, mev: 8, mavLow: 10, mavHigh: 14, mrv: 18 },
  Back: { mv: 6, mev: 8, mavLow: 12, mavHigh: 14, mrv: 20 },
  Quads: { mv: 4, mev: 8, mavLow: 10, mavHigh: 14, mrv: 18 },
  Hamstrings: { mv: 4, mev: 8, mavLow: 9, mavHigh: 14, mrv: 16 },
  Glutes: { mv: 4, mev: 8, mavLow: 10, mavHigh: 14, mrv: 18 },
  Shoulders: { mv: 6, mev: 8, mavLow: 12, mavHigh: 14, mrv: 20 },
  Biceps: { mv: 4, mev: 6, mavLow: 9, mavHigh: 12, mrv: 16 },
  Triceps: { mv: 4, mev: 6, mavLow: 9, mavHigh: 12, mrv: 16 },
  Calves: { mv: 4, mev: 6, mavLow: 8, mavHigh: 12, mrv: 16 },
  Core: { mv: 4, mev: 6, mavLow: 8, mavHigh: 12, mrv: 16 },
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
            const score = w > 0 ? calibratedE1rm(w, r) : r;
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
                ? calibratedE1rm(topWeightKg, topReps)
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
          wo.e1rm && wo.e1rm > 0 ? round1(wo.e1rm) : calibratedE1rm(w, r);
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
                  const v = s.weightKg > 0 ? calibratedE1rm(s.weightKg, s.reps) : s.reps;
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
            : calibratedE1rm(wo.benchWeightKg, wo.benchReps);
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

// ============================================================
// Double Progression, 4-Phase 100kg Bench Wave & Stall Classifier
// ============================================================

export interface BenchWavePrescription {
  phase: 1 | 2 | 3 | 4;
  phaseLabel: string;
  setPrescriptions: Array<{ weightKg: number; reps: string; rir: string }>;
  spotterRequired: boolean;
}

export function resolveBenchWavePrescription(
  blendedE1rm: number,
  spotterConfirmed = false
): BenchWavePrescription {
  const safeE1rm = Math.max(55, blendedE1rm || 70);
  const snapBar = (kg: number) => Math.max(40, Math.round(kg / 2.5) * 2.5);

  if (safeE1rm >= 97 && spotterConfirmed) {
    return {
      phase: 4,
      phaseLabel: "Phase 4 · 100 kg Boss Gate",
      spotterRequired: true,
      setPrescriptions: [
        { weightKg: 100, reps: "1", rir: "RIR 1" },
        { weightKg: snapBar(85), reps: "3-5", rir: "RIR 2" },
        { weightKg: snapBar(85), reps: "3-5", rir: "RIR 2" },
      ],
    };
  }

  if (safeE1rm >= 88) {
    const topW = snapBar(safeE1rm * 0.87);
    const clampedTop = !spotterConfirmed && topW >= 80 ? Math.min(77.5, snapBar(safeE1rm * 0.82)) : topW;
    const backW = snapBar(clampedTop * 0.85);
    return {
      phase: 3,
      phaseLabel: "Phase 3 · Heavy Peak",
      spotterRequired: topW >= 80 || topW >= safeE1rm * 0.85,
      setPrescriptions: [
        { weightKg: clampedTop, reps: spotterConfirmed ? "2-4" : "4-6", rir: "RIR 1-2" },
        { weightKg: backW, reps: "5-6", rir: "RIR 2" },
        { weightKg: backW, reps: "5-6", rir: "RIR 2" },
      ],
    };
  }

  if (safeE1rm >= 78) {
    const topW = snapBar(safeE1rm * 0.84);
    const clampedTop = !spotterConfirmed && topW >= 80 ? Math.min(77.5, snapBar(safeE1rm * 0.82)) : topW;
    const backW = snapBar(clampedTop * 0.85);
    return {
      phase: 2,
      phaseLabel: "Phase 2 · Intensity Wave",
      spotterRequired: topW >= 80 || topW >= safeE1rm * 0.85,
      setPrescriptions: [
        { weightKg: clampedTop, reps: "4-6", rir: "RIR 1-2" },
        { weightKg: backW, reps: "6-8", rir: "RIR 2" },
        { weightKg: backW, reps: "6-8", rir: "RIR 2" },
      ],
    };
  }

  const baseW = snapBar(Math.min(75, Math.max(55, safeE1rm * 0.78)));
  return {
    phase: 1,
    phaseLabel: "Phase 1 · Base Accumulation",
    spotterRequired: false,
    setPrescriptions: [
      { weightKg: baseW, reps: "6-8", rir: "RIR 1-2" },
      { weightKg: baseW, reps: "6-8", rir: "RIR 1-2" },
      { weightKg: baseW, reps: "6-8", rir: "RIR 2" },
    ],
  };
}

export type ExerciseStallState =
  | "CLIMBING"
  | "PLATEAUED"
  | "REGRESSING"
  | "STALE"
  | "CUT_PRESERVED";

export interface ExerciseStallAnalysis {
  key: string;
  name: string;
  state: ExerciseStallState;
  latestDate: string | null;
  daysSinceLast: number;
  latestE1rm: number;
  deltaPct: number;
  note: string;
}

export function detectExerciseStalls(
  days: Record<string, DayRecord>,
  weeklyWeightRateKg: number | null = null,
  refDateKey?: string
): Record<string, ExerciseStallAnalysis> {
  const endKey = refDateKey || getTodayKey();
  const tracked = listTrackedExercises(days);
  const out: Record<string, ExerciseStallAnalysis> = {};

  for (const item of tracked) {
    const history = extractExerciseHistory(days, item.key);
    const daysSinceLast = item.latestDate
      ? Math.max(0, diffCalendarDays(item.latestDate, endKey))
      : 99;

    const latest = history[history.length - 1];
    const latestE1rm = latest?.bestE1rm ?? item.bestE1rm;

    if (daysSinceLast > 14) {
      out[item.key] = {
        key: item.key,
        name: item.name,
        state: "STALE",
        latestDate: item.latestDate,
        daysSinceLast,
        latestE1rm,
        deltaPct: 0,
        note: `Unlogged for ${daysSinceLast}d - touch conservatively before loading up.`,
      };
      continue;
    }

    if (history.length < 2) {
      out[item.key] = {
        key: item.key,
        name: item.name,
        state: "CLIMBING",
        latestDate: item.latestDate,
        daysSinceLast,
        latestE1rm,
        deltaPct: 0,
        note: "Initial baseline session recorded.",
      };
      continue;
    }

    const recent3 = history.slice(-3);
    const baseline = recent3[0].bestE1rm;
    const deltaPct =
      baseline > 0 ? round1(((latestE1rm - baseline) / baseline) * 100) : 0;

    if (
      recent3.length >= 2 &&
      deltaPct <= -4 &&
      recent3[recent3.length - 1].bestE1rm < recent3[recent3.length - 2].bestE1rm
    ) {
      out[item.key] = {
        key: item.key,
        name: item.name,
        state: "REGRESSING",
        latestDate: item.latestDate,
        daysSinceLast,
        latestE1rm,
        deltaPct,
        note: `e1RM dropped ${deltaPct}% across recent sessions - check sleep, recovery, or swap variation.`,
      };
    } else if (Math.abs(deltaPct) <= 1.5 && recent3.length >= 3) {
      const losingCut = weeklyWeightRateKg !== null && weeklyWeightRateKg <= -0.5;
      out[item.key] = {
        key: item.key,
        name: item.name,
        state: losingCut ? "CUT_PRESERVED" : "PLATEAUED",
        latestDate: item.latestDate,
        daysSinceLast,
        latestE1rm,
        deltaPct,
        note: losingCut
          ? "Strength holding steady while dropping weight on cut (recomp victory)."
          : "3 sessions flat at current target - add 1 rep/set or use a tempo/pause progression.",
      };
    } else {
      out[item.key] = {
        key: item.key,
        name: item.name,
        state: "CLIMBING",
        latestDate: item.latestDate,
        daysSinceLast,
        latestE1rm,
        deltaPct,
        note: `Progressing (+${Math.max(0, deltaPct)}% recent window).`,
      };
    }
  }

  return out;
}

export interface ExerciseProgressionTarget {
  mode:
    | "LOAD_UP"
    | "REP_PUSH"
    | "TECHNIQUE_ESCALATE"
    | "HOLD_FOR_SPOTTER"
    | "DELOAD_HOLD"
    | "HOLD_AND_REBUILD";
  nextWeightKg: number;
  nextRepsTarget: string;
  recommendedTechnique: TechniqueId;
  spotterRequired: boolean;
  tendonGatePending: boolean;
  reason: string;
  badge: string;
  benchWave?: BenchWavePrescription;
}

export function computeExerciseProgressionTarget(params: {
  ex: ExerciseSpec;
  history: ExerciseHistoryPoint[];
  arena: "cg_gym" | "home_zero" | "nomad_hotel";
  lowMana?: boolean;
  fatigueBand?: "FRESH" | "STEADY" | "STRAINED" | "CRITICAL";
  spotterConfirmed?: boolean;
  jointFlags?: JointFlagId[];
  stallState?: ExerciseStallState;
}): ExerciseProgressionTarget {
  const {
    ex,
    history,
    arena,
    lowMana = false,
    fatigueBand = "FRESH",
    spotterConfirmed = false,
    jointFlags = [],
    stallState = "CLIMBING",
  } = params;

  const meta = inferExerciseMetadata(ex, arena);
  const stepKg = ex.stepKg ?? 2.5;
  const regMax = ex.maxRepsRegular ?? 12;
  const latest = history[history.length - 1];
  const prev = history[history.length - 2];
  const curW = latest?.topWeightKg ?? ex.defaultWeightKg ?? 0;
  const curReps = latest?.topReps ?? 8;
  const isBenchHeavy = (ex.progressKey ?? ex.id) === "cg_bench_heavy";

  // Joint flag protective override
  if (jointFlags.includes("shoulder_pinch") && /bench|ohp|dip/i.test(ex.name)) {
    return {
      mode: "HOLD_AND_REBUILD",
      nextWeightKg: curW,
      nextRepsTarget: ex.reps,
      recommendedTechnique: "pause_2s",
      spotterRequired: false,
      tendonGatePending: false,
      reason: "Anterior shoulder flag logged - hold load or swap to smooth cable path.",
      badge: "JOINT GUARD",
    };
  }

  // 1. Fatigue / Low-Mana Deload Guard (stepDropPct <= 0.28 coarse machine safe fallback)
  if (lowMana || fatigueBand === "CRITICAL") {
    const rawTarget = Math.max(0, curW * 0.9);
    const snappedDrop =
      stepKg > 0 ? Math.max(stepKg, Math.floor(rawTarget / stepKg) * stepKg) : rawTarget;
    const dropPct = curW > 0 ? (curW - snappedDrop) / curW : 0;
    const useRepDeload = curW > 0 && dropPct > 0.28;
    const deloadReps = Math.max(4, Math.round(curReps * 0.75));
    return {
      mode: "DELOAD_HOLD",
      nextWeightKg: useRepDeload ? curW : snappedDrop,
      nextRepsTarget: useRepDeload ? `${deloadReps} · RIR 2-3` : `${ex.reps} · RIR 2-3`,
      recommendedTechnique: "standard",
      spotterRequired: false,
      tendonGatePending: false,
      reason: useRepDeload
        ? `Step (${stepKg} kg) exceeds 28% drop - keep ${curW} kg and cut reps -25% @ RIR 2-3.`
        : "Low Mana / High Fatigue recovery mode: -10% load @ RIR 2-3.",
      badge: "RECOVERY DELOAD",
    };
  }

  // 2. Heavy Bench 4-Phase Wave & Spotter Gate
  if (isBenchHeavy) {
    const blended = latest?.bestE1rm ?? calibratedE1rm(curW, curReps);
    const benchWave = resolveBenchWavePrescription(blended, spotterConfirmed);
    const topTarget = benchWave.setPrescriptions[0]?.weightKg ?? curW;
    const spotterLocked =
      !spotterConfirmed && (topTarget >= 80 || topTarget >= blended * 0.85);
    if (spotterLocked) {
      const safeSoloCap = Math.max(40, Math.floor((blended * 0.82) / 2.5) * 2.5);
      return {
        mode: "HOLD_FOR_SPOTTER",
        nextWeightKg: Math.min(77.5, safeSoloCap),
        nextRepsTarget: "4-6 · RIR 2",
        recommendedTechnique: "pause_2s",
        spotterRequired: true,
        tendonGatePending: false,
        reason: "Bench >= 80 kg or >= 85% e1RM requires 1-tap Spotter Confirmed; capped safely for solo sets.",
        badge: "SPOTTER LOCK",
        benchWave,
      };
    }
    return {
      mode: topTarget > curW ? "LOAD_UP" : "REP_PUSH",
      nextWeightKg: topTarget,
      nextRepsTarget: benchWave.setPrescriptions[0]?.reps ?? "5-8",
      recommendedTechnique: "pause_2s",
      spotterRequired: topTarget >= 80,
      tendonGatePending: false,
      reason: `${benchWave.phaseLabel}: calibrated wave targeting 100 kg bench.`,
      badge: `WAVE P${benchWave.phase}`,
      benchWave,
    };
  }

  if (stallState === "REGRESSING") {
    return {
      mode: "HOLD_AND_REBUILD",
      nextWeightKg: curW,
      nextRepsTarget: ex.reps,
      recommendedTechnique: "standard",
      spotterRequired: false,
      tendonGatePending: false,
      reason: "Recent e1RM dip detected - hold load and lock clean RIR 1-2 technique.",
      badge: "REBUILD",
    };
  }

  const hitCapNow = curReps >= regMax;
  const hitCapPrev = prev ? prev.topReps >= regMax : false;

  // 3. Arena Ceiling Escalator (no impossible >25 kg CG DB, >3 kg Home DB, >20 kg Bag jumps)
  if (meta.arenaMaxKg !== null && curW >= meta.arenaMaxKg && hitCapNow) {
    return {
      mode: "TECHNIQUE_ESCALATE",
      nextWeightKg: meta.arenaMaxKg,
      nextRepsTarget: ex.reps,
      recommendedTechnique: hitCapPrev ? "rep_1_5" : "pause_2s",
      spotterRequired: false,
      tendonGatePending: false,
      reason: `Hit ${meta.arenaMaxKg} kg arena cap - escalate with ${hitCapPrev ? "1.5-Rep overload" : "2s bottom pause"} cleanly.`,
      badge: hitCapPrev ? "1.5-REP CAP" : "2s PAUSE",
    };
  }

  // 4. Tendon Jump Gate (e.g. +50% on 12 -> 18 kg lateral raise requires 2 cap sessions)
  const jumpPct = curW > 0 ? stepKg / curW : 0;
  if (hitCapNow && jumpPct > 0.2 && !hitCapPrev) {
    return {
      mode: "REP_PUSH",
      nextWeightKg: curW,
      nextRepsTarget: `${regMax + 2}`,
      recommendedTechnique: "tempo_3s",
      spotterRequired: false,
      tendonGatePending: true,
      reason: `Next jump (+${Math.round(jumpPct * 100)}%) exceeds 20% tendon guard (1/2 at cap - hit ${regMax} once more).`,
      badge: "1/2 TENDON GATE",
    };
  }

  if (hitCapNow && (!meta.arenaMaxKg || curW + stepKg <= meta.arenaMaxKg)) {
    return {
      mode: "LOAD_UP",
      nextWeightKg: round1(curW + stepKg),
      nextRepsTarget: ex.reps,
      recommendedTechnique: "standard",
      spotterRequired: false,
      tendonGatePending: false,
      reason: `Cleared ${regMax} top reps cleanly - ready for +${stepKg} kg jump.`,
      badge: `+${stepKg} KG READY`,
    };
  }

  return {
    mode: "REP_PUSH",
    nextWeightKg: curW,
    nextRepsTarget: `${Math.min(regMax, Math.max(1, curReps + 1))}`,
    recommendedTechnique: "standard",
    spotterRequired: false,
    tendonGatePending: false,
    reason: `Own ${curW} kg for +1 clean rep toward ${regMax} before adding load.`,
    badge: "PUSH REPS",
  };
}

// ============================================================
// Cut-Calibrated 10-Bucket Weekly Volume (MV..MRV + Pro-Rated Floor)
// ============================================================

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

export function computeWeeklyMuscleVolume(
  days: Record<string, DayRecord>,
  today: Date = new Date(),
  opts?: { isDeload?: boolean; isCut?: boolean }
): WeeklyMuscleVolumeSummary {
  const localToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );
  const dow = localToday.getDay();
  const dowMon1ToSun7 = dow === 0 ? 7 : dow;
  const weekStart = getMondayKey(today);
  const weekEnd = shiftDateKey(weekStart, 6);
  const isDeloadBand = Boolean(opts?.isDeload);
  const isCut = Boolean(opts?.isCut);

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
      const setWeight =
        wo.effort === "easy" || wo.gateRank === "low_mana_rir2" ? 0.75 : 1.0;

      if (exercises.length > 0) {
        for (const ex of exercises) {
          const rawSets = ex.sets ?? [];
          if (rawSets.length <= 0) continue;
          const maxWorkingW = Math.max(0, ...rawSets.map((s) => s.weightKg || 0));
          // Exclude sub-60% warmup sets on weighted exercises
          const workingCount =
            maxWorkingW > 0
              ? rawSets.filter(
                  (s) => !(s.weightKg > 0 && s.weightKg < 0.6 * maxWorkingW && s.reps <= 10)
                ).length
              : rawSets.length;
          const effSetCount = Math.max(0, workingCount) * setWeight;
          if (effSetCount <= 0) continue;

          const credits = resolveMuscleCredits(ex.muscleGroup);
          let matched = false;
          for (const bucket of CANONICAL_MUSCLE_BUCKETS) {
            const mult = credits[bucket];
            if (mult && mult > 0) {
              totals[bucket] += effSetCount * mult;
              matched = true;
            }
          }
          if (matched) {
            totalSets += workingCount;
          }
        }
      } else {
        // Legacy split imputation for Nov 30 / Dec 2 un-detailed logs
        const sp = normalizeSplitId(wo.split as unknown as string);
        if (sp === "upper_a" || sp === "ul_combo_a") {
          const chestSets = Math.min(3, Math.max(1, wo.benchWeightKg ? 3 : wo.setsCompleted || 3));
          totals.Chest += chestSets * setWeight;
          if (!wo.benchWeightKg) {
            totals.Back += 3 * setWeight;
            totals.Shoulders += 2 * setWeight;
          }
          totalSets += chestSets;
        } else if (sp === "lower_a" || sp === "lower_b") {
          totals.Quads += 3 * setWeight;
          totals.Hamstrings += 3 * setWeight;
          totals.Glutes += 3 * setWeight;
          totalSets += 6;
        } else if (sp === "upper_b" || sp === "ul_combo_b") {
          totals.Back += 3 * setWeight;
          totals.Shoulders += 3 * setWeight;
          totalSets += 6;
        }
      }
    }
  }

  const buckets: MuscleVolumeEntry[] = CANONICAL_MUSCLE_BUCKETS.map(
    (muscle) => {
      const sets = round1(totals[muscle]);
      const base = MUSCLE_VOLUME_LANDMARKS[muscle];
      const isLargeGroup =
        muscle === "Chest" ||
        muscle === "Back" ||
        muscle === "Quads" ||
        muscle === "Hamstrings" ||
        muscle === "Glutes";
      const mev = isCut ? (isLargeGroup ? 6 : 4) : base.mev;
      const mavLow = isCut ? (isLargeGroup ? 6 : 4) : base.mavLow;
      const mavHigh = isCut ? (isLargeGroup ? 10 : 8) : base.mavHigh;
      const mrv = isCut ? Math.round(base.mrv * 0.8) : base.mrv;
      const targetMin = isDeloadBand ? base.mv : mev;
      const targetMax = isDeloadBand ? mev : mavHigh;
      const proRatedMin = round1((targetMin * dowMon1ToSun7) / 7);
      const pct = Math.min(100, Math.round((sets / Math.max(1, targetMax)) * 100));
      const status: "under" | "optimal" | "high" =
        sets < targetMin ? "under" : sets > targetMax ? "high" : "optimal";
      return {
        muscle,
        sets,
        targetMin,
        targetMax,
        mv: base.mv,
        mev,
        mavLow,
        mavHigh,
        mrv,
        proRatedMin,
        isOverMrv: sets > mrv,
        pct,
        status,
      };
    }
  );

  const laggingMuscles = buckets
    .filter((b) => b.sets < b.proRatedMin)
    .map((b) => b.muscle);

  return {
    weekStart,
    weekEnd,
    totalSets,
    isDeloadBand,
    buckets,
    laggingMuscles,
  };
}

// ============================================================
// 14-Day Adherence & Single-Winner System Tactical Directive
// ============================================================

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

    if (isOmadWindowAdhered(day, kcalTarget)) {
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

    const sleep = day.sleepUnionHours ?? day.sleepHours;
    if (typeof sleep === "number" && sleep > 0) {
      sleepSum += sleep;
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
    avgEffectiveSteps: effStepsDays > 0 ? Math.round(effStepsSum / effStepsDays) : 0,
    avgSleepHours: sleepDays > 0 ? round1(sleepSum / sleepDays) : null,
    readingHitDays,
  };
}

export interface SystemTacticalDirective {
  id: string;
  priority: number;
  sentinel: "Igris" | "Beru" | "Tusk" | "Greed" | "System";
  tone: "cyan" | "amber" | "violet" | "emerald";
  title: string;
  body: string;
  actionLabel?: string;
  actionKind?:
    | "night_bridge"
    | "recovery_gate"
    | "penalty_quest"
    | "seal_whey"
    | "debloat_walk"
    | "open_combat"
    | "open_fuel";
}

/**
 * Emits at most ONE single highest-priority System Tactical Directive (max 110px UI slot).
 * Elevates Shadow Guard (priority 96) above Recovery Gate at 22:00-03:59 IST per C4.
 */
export function computeSystemTacticalDirective(
  state: MonarchPersistedState,
  now: Date = new Date()
): SystemTacticalDirective | null {
  const todayKey = getTodayKey(now);
  const hour = now.getHours();
  const isLateWindow = hour >= 22 || hour < 4;
  const day = state.days?.[todayKey];
  const totals = getDailyTotals(day, state.kcalTarget || 1800, state.proteinTargetG || 165);
  const readiness = computeAuthoritativeReadinessAndFatigue(state, now);
  const penalty = computePenaltyQuestStatus(state.days ?? {}, now);
  const weightTrend = recomputeWeightTrend(
    state.days ?? {},
    EPOCH_BASELINE_KG,
    state.rawWeight,
    DEFAULT_EMA_ALPHA,
    todayKey,
    { minDateKey: EPOCH_START_DATE }
  );

  // Priority 96: Shadow Guard pinned across full 22:00-03:59 night window (even after OMAD seal/workout)
  if (isLateWindow) {
    const postLiftLowP =
      (day?.workouts?.length ?? 0) > 0 &&
      totals.proteinG < 140 &&
      !day?.dinnerSkipped &&
      !day?.flexWindowSealed;
    return {
      id: "shadow_guard",
      priority: 96,
      sentinel: "Igris",
      tone: "violet",
      title: "IGRIS · SHADOW GUARD",
      body: postLiftLowP
        ? `Post-lift night perimeter: ${totals.proteinG}g P logged. Clean <=250 kcal protein top-up (eggs/Skyr/chicken/optional whey) allowed before sleep.`
        : totals.isActive
          ? "Window held (22:00-03:59). 90s Urge Surf or <=250 kcal bridge if hungry."
          : "Night perimeter armed. 90s Urge Surf or <=250 kcal Night Bridge.",
      actionLabel: "NIGHT BRIDGE",
      actionKind: "night_bridge",
    };
  }

  // Priority 90: Breath Guard or High/Critical Fatigue (Recovery Gate)
  if ((state.breathGuard?.active || readiness.fatigueBand === "CRITICAL") && !totals.isActive) {
    return {
      id: "recovery_gate",
      priority: 90,
      sentinel: "Beru",
      tone: "amber",
      title: state.breathGuard?.active ? "BERU · BREATH GUARD" : "BERU · RECOVERY GATE",
      body: `Readiness ${readiness.readinessScore}/100. Clear a calm 5-min Recovery Gate or Zone-1 mobility walk.`,
      actionLabel: "RECOVERY GATE",
      actionKind: "recovery_gate",
    };
  }

  // Priority 82: Penalty Quest
  if (penalty.active) {
    return {
      id: "penalty_active",
      priority: 82,
      sentinel: "System",
      tone: "amber",
      title: "RECOVERY GATE REQUIRED",
      body: "Prior day open without Phoenix protection. Clear 10m Walk or 5m Mobility to restore cadence.",
      actionLabel: "CLEAR RECOVERY",
      actionKind: "penalty_quest",
    };
  }

  // Priority 78: Post-Lift Protein Bridge (recovery safeguard before fat/seal alerts)
  if (
    !isLateWindow &&
    (day?.workouts?.length ?? 0) > 0 &&
    totals.proteinG < 140 &&
    !day?.dinnerSkipped &&
    !day?.flexWindowSealed
  ) {
    const pFloor = questFloorProteinG(state.proteinTargetG || 165);
    return {
      id: "post_lift_protein_bridge",
      priority: 78,
      sentinel: "Greed",
      tone: "amber",
      title: "POST-LIFT PROTEIN BRIDGE",
      body: `Lifted today with ${totals.proteinG}g P logged. Add extra chicken, eggs, Skyr, or optional whey to clear ${pFloor}g P and speed recovery.`,
      actionLabel: "ADD PROTEIN",
      actionKind: "open_fuel",
    };
  }

  // Priority 75: Protein Seal or Fat Floor Warning
  if (totals.kcal >= 800 && totals.fatG < FAT_FLOOR_G) {
    return {
      id: "fat_floor_alert",
      priority: 75,
      sentinel: "Greed",
      tone: "amber",
      title: "FAT FLOOR < 50G",
      body: `Fat intake is ${totals.fatG}g (${totals.kcal} kcal). Add whole eggs or 30g nuts to hit >= 50g.`,
      actionLabel: "ADD NUTS / EGGS",
      actionKind: "open_fuel",
    };
  }

  if (totals.needsProteinSeal) {
    const pFloor = questFloorProteinG(state.proteinTargetG || 165);
    return {
      id: "protein_seal_guard",
      priority: 74,
      sentinel: "Greed",
      tone: "amber",
      title: "PROTEIN BRIDGE WINDOW",
      body: `${totals.proteinG}g P logged (floor ${pFloor}g). Top up w/ extra chicken, eggs, Skyr, or optional whey.`,
      actionLabel: "ADD PROTEIN",
      actionKind: "open_fuel",
    };
  }

  // Priority 65: Water Spike De-Bloat (suppressed after 22:00 sleep guard)
  if (!isLateWindow && weightTrend.fluctuationStatus === "water_spike") {
    return {
      id: "water_sweep",
      priority: 65,
      sentinel: "Tusk",
      tone: "cyan",
      title: "TUSK · HYDRATION SWEEP",
      body: `+${weightTrend.rawVsEmaDeltaKg} kg temporary water fluctuation. Log 4L water + ORS & steady Zone-2 walk.`,
      actionLabel: "4L + ZONE-2",
      actionKind: "debloat_walk",
    };
  }

  // Priority 50: Daytime Gate Nudge (never emitted after 22:00)
  if (!isLateWindow && (day?.workouts?.length ?? 0) === 0 && !day?.restDay) {
    return {
      id: "daily_gate",
      priority: 50,
      sentinel: "Igris",
      tone: "cyan",
      title: "DAILY GATE READY",
      body: `${readiness.readinessScore}/100 readiness (${readiness.readinessTier}). Open Combat Sheet when ready.`,
      actionLabel: "OPEN GATE",
      actionKind: "open_combat",
    };
  }

  return null;
}

export interface StealthEnduranceSummary {
  score: number;
  zone2Pts: number;
  stepsPts: number;
  rhrBreathPts: number;
  sleepRecoveryPts: number;
  massStrengthPts: number;
  headline: string;
}

export function computeStealthEnduranceReadiness(
  state: MonarchPersistedState,
  now: Date = new Date()
): StealthEnduranceSummary {
  const todayKey = getTodayKey(now);
  const z2 = computeWeeklyZone2Stats(state.days ?? {}, now);
  const adh = compute14DayAdherence(
    state.days ?? {},
    state.kcalTarget || 1800,
    state.proteinTargetG || 165,
    state.stepTarget || 12000,
    now
  );
  const readiness = computeAuthoritativeReadinessAndFatigue(state, now);
  const trend = recomputeWeightTrend(
    state.days ?? {},
    EPOCH_BASELINE_KG,
    state.rawWeight,
    DEFAULT_EMA_ALPHA,
    todayKey,
    { minDateKey: EPOCH_START_DATE }
  );

  // 5 weighted pillars: 30 + 20 + 20 + 15 + 15 = 100
  const zone2Pts = Math.min(30, Math.round((z2.zone2MinutesThisWeek / 150) * 30));
  const stepsPts = Math.min(20, Math.round((adh.avgEffectiveSteps / 12000) * 20));
  const rhrBreathPts = state.breathGuard?.active || readiness.breathGuardAutoTrigger ? 8 : 20;
  const sleepRecoveryPts =
    adh.avgSleepHours !== null
      ? Math.min(15, Math.max(4, Math.round((adh.avgSleepHours / 7.5) * 15)))
      : 10;
  const cutProgress = Math.max(0, EPOCH_BASELINE_KG - trend.latestEmaKg);
  const massStrengthPts = Math.min(15, Math.round(7 + Math.min(8, cutProgress * 0.5)));

  const score = Math.max(
    0,
    Math.min(100, zone2Pts + stepsPts + rhrBreathPts + sleepRecoveryPts + massStrengthPts)
  );

  return {
    score,
    zone2Pts,
    stepsPts,
    rhrBreathPts,
    sleepRecoveryPts,
    massStrengthPts,
    headline:
      score >= 75
        ? `Endurance engine primed (${score}/100) for continuous climbs & long courts.`
        : `Building Zone-2 base (${score}/100): ${z2.zone2MinutesThisWeek}/150 weekly Zone-2 min.`,
  };
}

function resolveLatestBodyFatPct(
  state: MonarchPersistedState,
  todayKey: string
): number | null {
  const dated = Object.keys(state.days ?? {})
    .filter(
      (k) =>
        /^\d{4}-\d{2}-\d{2}$/.test(k) &&
        k >= EPOCH_START_DATE &&
        k <= todayKey &&
        typeof state.days[k]?.bodyFatPct === "number" &&
        (state.days[k]?.bodyFatPct as number) >= 5 &&
        (state.days[k]?.bodyFatPct as number) <= 60
    )
    .sort()
    .reverse();

  if (dated.length > 0) {
    return round1(state.days[dated[0]].bodyFatPct as number);
  }
  if (typeof state.bodyFatPct === "number" && state.bodyFatPct >= 5) {
    return round1(state.bodyFatPct);
  }
  return null;
}

function summarizeRecentWorkouts(
  days: Record<string, DayRecord>,
  limit = 7
): Array<{
  date: string;
  split: string;
  effort: SessionEffort | "unrated";
  durationMin?: number;
  tonnageKg?: number;
  topSets: string[];
}> {
  const dates = getSortedEpochDates(days).reverse();
  const out: Array<{
    date: string;
    split: string;
    effort: SessionEffort | "unrated";
    durationMin?: number;
    tonnageKg?: number;
    topSets: string[];
  }> = [];

  for (const dt of dates) {
    const workouts = [...(days[dt]?.workouts ?? [])].sort((a, b) =>
      (b.timeIso || "").localeCompare(a.timeIso || "")
    );
    for (const wo of workouts) {
      const splitLabel =
        SPLITS.find((s) => s.id === normalizeSplitId(wo.split as unknown as string))
          ?.label ?? wo.split;
      const topSets: string[] = [];
      for (const ex of (wo.exercises ?? []).slice(0, 4)) {
        const bestSet = (ex.sets ?? []).reduce(
          (best, s) => {
            const score = s.weightKg > 0 ? calibratedE1rm(s.weightKg, s.reps) : s.reps;
            return score > best.score
              ? { score, weightKg: s.weightKg, reps: s.reps }
              : best;
          },
          { score: -1, weightKg: 0, reps: 0 }
        );
        if (bestSet.score >= 0) {
          topSets.push(
            `${ex.name}: ${formatTopSetLabel(bestSet.weightKg, bestSet.reps)}`
          );
        }
      }
      if (
        topSets.length === 0 &&
        wo.benchWeightKg &&
        wo.benchWeightKg > 0 &&
        wo.benchReps
      ) {
        topSets.push(`Flat Bench: ${wo.benchWeightKg} kg x ${wo.benchReps}`);
      }

      out.push({
        date: dt,
        split: splitLabel,
        effort: wo.effort ?? "unrated",
        durationMin: wo.durationMin,
        tonnageKg: wo.tonnageKg,
        topSets,
      });

      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * Generates compact, ASCII-only AI Coach Brief v2 (<20KB) with Huber weight rate,
 * waist deltas, OLS TDEE, readiness/ACWR, top lift stalls, and data-completeness flags.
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

  const kcalTarget = Math.max(1650, state.kcalTarget || 1800);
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
    resolvedTodayKey,
    { minDateKey: EPOCH_START_DATE }
  );
  const tdee = computeAdaptiveTdeeCheckin(
    state.days,
    kcalTarget,
    weightTrend,
    resolvedTodayKey,
    state.lastTdeeCheckinDate
  );
  const readiness = computeAuthoritativeReadinessAndFatigue(state, refDate);
  const waist = computeWaistTrend(state.days);
  const latestBfPct = resolveLatestBodyFatPct(state, resolvedTodayKey);
  const adherence = compute14DayAdherence(
    state.days,
    kcalTarget,
    proteinTargetG,
    stepTarget,
    refDate,
    readingMin
  );
  const calorieBank = computeWeeklyCalorieBank(state.days, kcalTarget, refDate);
  const muscleVolume = computeWeeklyMuscleVolume(state.days, refDate, {
    isDeload: state.lowMana || readiness.fatigueBand === "CRITICAL",
    isCut: kcalTarget <= 2000,
  });
  const trackedExercises = listTrackedExercises(state.days);
  const stalls = detectExerciseStalls(state.days, weightTrend.weeklyRateKg, resolvedTodayKey);
  const trials = computeIronTrials(state, resolvedTodayKey);

  const lines: string[] = [];
  lines.push(`# MONARCH AI COACH BRIEF (${resolvedTodayKey})`);
  lines.push(
    `- **Hunter**: Lvl ${levelInfo.level} ${levelInfo.rank.title} | Active Streak: ${streakInfo.activeStreak}d (${streakInfo.comboMultiplier}x) | Readiness: ${readiness.readinessScore}/100 (${readiness.readinessTier})`
  );
  const rateText =
    weightTrend.weeklyRateKg !== null
      ? `${weightTrend.weeklyRateKg >= 0 ? "+" : ""}${weightTrend.weeklyRateKg} kg/wk`
      : "calibrating";
  const bfText = latestBfPct !== null ? ` | BF: ${latestBfPct}%` : "";
  const waistText =
    waist.latestCm !== null
      ? ` | Waist: ${waist.latestCm} cm (${waist.deltaCm !== null ? `${waist.deltaCm >= 0 ? "+" : ""}${waist.deltaCm} cm` : "baseline"})`
      : "";
  lines.push(
    `- **Weight & Comp**: Raw ${weightTrend.latestRawKg} kg | Trend ${weightTrend.latestEmaKg} kg (Best ${weightTrend.bestEmaKg} kg) | Rate: ${rateText}${bfText}${waistText}`
  );
  lines.push(
    `- **Adaptive TDEE Verdict**: ${sanitizeToAsciiSystemText(tdee.headline)} (Target: ${kcalTarget} kcal -> Rec: ${tdee.recommendedKcal} kcal)`
  );
  lines.push(
    `- **Data Quality Flags**: staleWeight=${weightTrend.isStale} (${weightTrend.daysSinceLastWeighIn}d), unloggedPastDays=${calorieBank.unloggedPastDaysCount}, breathGuard=${Boolean(state.breathGuard?.active)}`
  );
  lines.push("");

  lines.push("## 14-Day Adherence & Calorie Bank");
  lines.push(
    `- Logged Days: ${adherence.loggedDays}/${adherence.windowDays} | Workouts: ${adherence.workoutsCount} | Protein >= ${Math.max(proteinTargetG - 15, 120)}g: ${adherence.proteinHitDays}/${adherence.windowDays} (${adherence.proteinHitRatePct}%)`
  );
  lines.push(
    `- Avg Intake (14d): ${adherence.avgKcalLogged !== null ? `${adherence.avgKcalLogged} kcal` : "n/a"} | 7d Bank: ${calorieBank.daysLogged}d (${calorieBank.bufferKcal >= 0 ? "+" : ""}${calorieBank.bufferKcal} kcal)`
  );
  lines.push(
    `- Avg Steps: ${adherence.avgRawSteps.toLocaleString()} raw / ${adherence.avgEffectiveSteps.toLocaleString()} effective | Avg Sleep: ${adherence.avgSleepHours !== null ? `${adherence.avgSleepHours}h` : "n/a"}`
  );
  lines.push("");

  lines.push(`## Weekly Muscle Volume (${muscleVolume.weekStart} to ${muscleVolume.weekEnd})`);
  lines.push(
    muscleVolume.buckets
      .map((b) => `- **${b.muscle}**: ${b.sets} / ${b.targetMin}-${b.targetMax} (${b.status.toUpperCase()})`)
      .join("\n")
  );
  lines.push("");

  lines.push("## Recent Workouts & Key Lifts");
  const recentWorkouts = summarizeRecentWorkouts(state.days, 5);
  if (recentWorkouts.length === 0) {
    lines.push("- No workouts logged in this window.");
  } else {
    for (const rw of recentWorkouts) {
      const metaParts = [rw.split, `effort: ${rw.effort}`];
      if (rw.durationMin) metaParts.push(`${rw.durationMin}m`);
      if (rw.tonnageKg) metaParts.push(`${rw.tonnageKg} kg`);
      const setsText = rw.topSets.length > 0 ? ` -> ${rw.topSets.join("; ")}` : "";
      lines.push(`- **${rw.date}** [${metaParts.join(" | ")}]${setsText}`);
    }
  }
  lines.push("");

  lines.push("## Iron Trials & Top Stall Watch");
  for (const tr of trials) {
    lines.push(`- **${tr.title} (${tr.name})**: ${tr.currentRollingKg} / ${tr.targetKg} kg (${tr.pct}%)`);
  }
  for (const ex of trackedExercises.slice(0, 6)) {
    const st = stalls[ex.key];
    if (st) {
      lines.push(`- **${ex.name}**: best ${ex.bestE1rm} kg [${st.state}, ${st.deltaPct >= 0 ? "+" : ""}${st.deltaPct}%]`);
    }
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
      readinessScore: readiness.readinessScore,
      acwr: readiness.acwr,
    },
    weight: {
      rawKg: weightTrend.latestRawKg,
      emaKg: weightTrend.latestEmaKg,
      bestE1rmBench: trackedExercises.find((e) => e.key === "cg_bench_heavy")?.bestE1rm ?? null,
      weeklyRateKg: weightTrend.weeklyRateKg,
      waistCm: waist.latestCm,
      waistDeltaCm: waist.deltaCm,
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
    laggingMuscles: muscleVolume.laggingMuscles,
    topTrackedExercises: trackedExercises.slice(0, 6),
  };

  lines.push("<details>");
  lines.push("<summary>JSON Digest</summary>");
  lines.push("");
  lines.push("```json");
  lines.push(sanitizeToAsciiSystemText(JSON.stringify(jsonPayload)));
  lines.push("```");
  lines.push("</details>");

  return sanitizeToAsciiSystemText(lines.join("\n"));
}
