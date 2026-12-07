import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FIVE_MIN_FLOOR_TRACKS,
  FOOD_PRESETS,
  GATE_RANKS,
  getPrescribedWorkout,
} from "../monarch-catalog";
import { computeWorkoutBossDamage } from "../boss-engine";
import {
  computeDailyQuestStatus,
  computeStreakAndCombo,
  computeWeeklyTraining,
  createEmptyDay,
  getTodayKey,
} from "../store/selectors";
import { useMonarchStore } from "../monarch-store";

const BASE_STATE = useMonarchStore.getState();

describe("Monarch v4.1 Psychologist + Trainer + Product Overhaul", () => {
  beforeEach(() => {
    useMonarchStore.setState({
      ...BASE_STATE,
      legacyXp: 0,
      legacyWorkouts: 0,
      earnedXp: 0,
      goldSpent: 0,
      goldDebt: 0,
      split: "lower_b",
      lastSplitResetWeekKey: null,
      activeSession: null,
      savedCombos: [],
      pendingSyncDates: [],
      days: {},
    });
  });

  it("1. Monday auto-reset sends new week to Upper A instead of staying stuck on Lower B", () => {
    vi.useFakeTimers();
    try {
      // Simulate Week 1: Mon Nov 30 (upper_a), Wed Dec 2 (lower_a), Thu Dec 3 (upper_b) -> store stuck on lower_b
      const week1Days = {
        "2026-11-30": {
          ...createEmptyDay("2026-11-30"),
          workouts: [
            {
              id: "w1",
              timeIso: "2026-11-30T15:34:00Z",
              split: "upper_a" as const,
              arena: "cg_gym" as const,
              gateRank: "regular" as const,
              setsCompleted: 15,
              xpAwarded: 100,
            },
          ],
        },
        "2026-12-02": {
          ...createEmptyDay("2026-12-02"),
          workouts: [
            {
              id: "w2",
              timeIso: "2026-12-02T15:06:00Z",
              split: "lower_a" as const,
              arena: "cg_gym" as const,
              gateRank: "regular" as const,
              setsCompleted: 10,
              xpAwarded: 100,
            },
          ],
        },
        "2026-12-03": {
          ...createEmptyDay("2026-12-03"),
          workouts: [
            {
              id: "w3",
              timeIso: "2026-12-03T14:48:00Z",
              split: "upper_b" as const,
              arena: "cg_gym" as const,
              gateRank: "express_2x" as const,
              setsCompleted: 14,
              xpAwarded: 90,
            },
          ],
        },
      };

      // Monday Dec 7, 2026 -> new Mon-Sun week with 0 sessions so far
      const monDec7 = new Date(2026, 11, 7, 9, 0, 0);
      vi.setSystemTime(monDec7);

      const summary = computeWeeklyTraining(week1Days, monDec7);
      expect(summary.totalSessionsThisWeek).toBe(0);
      expect(summary.nextCoreSplit).toBe("upper_a");

      useMonarchStore.setState({
        split: "lower_b",
        lastSplitResetWeekKey: "2026-11-30",
        days: week1Days,
      });

      const resetRes = useMonarchStore.getState().syncWeeklySplitReset(monDec7);
      expect(resetRes.reset).toBe(true);
      expect(resetRes.weekKey).toBe("2026-12-07");
      expect(useMonarchStore.getState().split).toBe("upper_a");

      // Mid-week Wednesday after logging Upper A -> does NOT reset back to upper_a
      const wedDec9 = new Date(2026, 11, 9, 9, 0, 0);
      vi.setSystemTime(wedDec9);
      useMonarchStore.setState({
        split: "lower_a",
        lastSplitResetWeekKey: null,
        days: {
          ...week1Days,
          "2026-12-07": {
            ...createEmptyDay("2026-12-07"),
            workouts: [
              {
                id: "w4",
                timeIso: "2026-12-07T10:00:00Z",
                split: "upper_a" as const,
                arena: "cg_gym" as const,
                gateRank: "regular" as const,
                setsCompleted: 15,
                xpAwarded: 100,
              },
            ],
          },
        },
      });
      const midWeekRes = useMonarchStore.getState().syncWeeklySplitReset(wedDec9);
      expect(midWeekRes.reset).toBe(false);
      expect(useMonarchStore.getState().split).toBe("lower_a");
    } finally {
      vi.useRealTimers();
    }
  });

  it("2. 2-set cut default + Bench 3-set anchor + Express 4-lift trim + Lower A/B DOMS guard", () => {
    expect(GATE_RANKS.every((rk) => rk.label.length <= 18)).toBe(true);

    const upperA = getPrescribedWorkout("cg_gym", "upper_a", "regular");
    const bench = upperA.find((e) => e.id === "cg_bench");
    expect(bench?.sets).toBe(3);
    expect(upperA.filter((e) => e.id !== "cg_bench").every((e) => e.sets === 2)).toBe(true);

    const lowerA = getPrescribedWorkout("cg_gym", "lower_a", "regular");
    expect(lowerA.length).toBeLessThanOrEqual(5);
    expect(lowerA.reduce((s, e) => s + e.sets, 0)).toBeLessThanOrEqual(10);
    expect(lowerA.some((e) => e.id === "cg_goblet_squat")).toBe(false);
    const rdl = lowerA.find((e) => e.id === "cg_bb_rdl");
    expect(rdl?.maxRepsRegular).toBeLessThanOrEqual(10);
    expect(rdl?.reps).toBe("6-10");

    const lowerB = getPrescribedWorkout("cg_gym", "lower_b", "regular");
    expect(lowerB.length).toBeLessThanOrEqual(5);
    expect(lowerB.some((e) => e.id === "cg_goblet_squat")).toBe(true);
    expect(lowerB.some((e) => e.id === "cg_bench_hip_thrust")).toBe(true);

    const expressUpperB = getPrescribedWorkout("cg_gym", "upper_b", "express_2x");
    expect(expressUpperB.length).toBeLessThanOrEqual(4);
    expect(expressUpperB.every((e) => e.sets === 2)).toBe(true);
  });

  it("3. First-class Rest Day: syncs, awards +25 XP (3/wk cap), satisfies Quest 1, protects 3d streak & arms +10% Supercompensation", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 8, 12, 0, 0));
      const todayKey = getTodayKey();

      const onRes = useMonarchStore.getState().toggleRestDay();
      expect(onRes.isRest).toBe(true);
      expect(onRes.xpAwarded).toBe(25);
      expect(useMonarchStore.getState().earnedXp).toBe(25);
      expect(useMonarchStore.getState().pendingSyncDates).toContain(todayKey);
      expect(useMonarchStore.getState().days[todayKey].dayRevision).toBeGreaterThanOrEqual(1);

      const qStatus = computeDailyQuestStatus(
        useMonarchStore.getState().days[todayKey],
        { kcal: 0, proteinG: 0, targetKcal: 1800, targetProteinG: 165 }
      );
      const gateQuest = qStatus.items.find((i) => i.id === "gate");
      expect(gateQuest?.done).toBe(true);
      expect(gateQuest?.label).toContain("Rest");

      // Toggling OFF cleanly reverts restDayXp
      const offRes = useMonarchStore.getState().toggleRestDay();
      expect(offRes.isRest).toBe(false);
      expect(useMonarchStore.getState().earnedXp).toBe(0);

      // Fri-Sat-Sun (3 consecutive rest days) after Mon-Thu activity holds streak without burning Phoenix
      const threeDayRest = {
        "2026-12-03": { ...createEmptyDay("2026-12-03"), survivalFloorCleared: true },
        "2026-12-04": { ...createEmptyDay("2026-12-04"), restDay: true },
        "2026-12-05": { ...createEmptyDay("2026-12-05"), restDay: true },
        "2026-12-06": { ...createEmptyDay("2026-12-06"), restDay: true },
      };
      const streak = computeStreakAndCombo(threeDayRest, new Date(2026, 11, 6, 14, 0, 0));
      expect(streak.activeStreak).toBe(4);
      expect(streak.phoenixUsedThisWeek).toBe(false);

      // Supercompensation +10% DMG when prior day was a Planned Rest Day
      const baseWo = {
        id: "w_sup",
        timeIso: "2026-12-09T10:00:00Z",
        split: "upper_a" as const,
        arena: "cg_gym" as const,
        gateRank: "regular" as const,
        setsCompleted: 13,
        tonnageKg: 4000,
        xpAwarded: 100,
      };
      const normalDmg = computeWorkoutBossDamage(baseWo, { priorDayWasRest: false });
      const superDmg = computeWorkoutBossDamage(baseWo, { priorDayWasRest: true });
      expect(superDmg.meta.supercompensationMult).toBe(1.1);
      expect(superDmg.damage).toBeGreaterThan(normalDmg.damage);
    } finally {
      vi.useRealTimers();
    }
  });

  it("4. 5-Minute Floor tracks are joint-safe and preserve Planned Rest Day when logged", () => {
    expect(FIVE_MIN_FLOOR_TRACKS.map((t) => t.id)).toEqual([
      "bw_circuit",
      "mobility_5m",
      "walk_5m",
    ]);
    for (const track of FIVE_MIN_FLOOR_TRACKS) {
      expect(track.moves.length).toBeGreaterThanOrEqual(2);
      const text = track.moves.map((m) => `${m.name} ${m.cue}`).join(" ");
      expect(text).not.toMatch(/reverse lunge|burpee/i);
    }

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 9, 12, 0, 0));
      const todayKey = getTodayKey();
      useMonarchStore.getState().toggleRestDay();
      expect(useMonarchStore.getState().days[todayKey].restDay).toBe(true);

      const floorRes = useMonarchStore.getState().clearSurvivalFloor("mobility_5m");
      expect(floorRes.alreadyCleared).toBe(false);
      expect(floorRes.track).toBe("mobility_5m");
      expect(useMonarchStore.getState().days[todayKey].restDay).toBe(true);
      expect(useMonarchStore.getState().days[todayKey].survivalFloorCleared).toBe(true);
      expect(useMonarchStore.getState().days[todayKey].survivalFloorTrack).toBe("mobility_5m");
    } finally {
      vi.useRealTimers();
    }
  });

  it("5. Fixed Whey/Skyr preset IDs, 1-tap Saved Meal Combos, and Intake Confidence work cleanly", () => {
    for (const id of ["whey_1x", "skyr_200g", "eggs_4_whole", "chicken_breast_200g"]) {
      expect(FOOD_PRESETS.some((p) => p.id === id)).toBe(true);
    }

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 9, 13, 0, 0));
      const todayKey = getTodayKey();

      useMonarchStore.getState().logFoodPreset("hebe_salsa_shrimps", 1, "lunch", todayKey);
      useMonarchStore.getState().logFoodPreset("whey_1x", 1, "seal", todayKey);
      const entries = useMonarchStore.getState().days[todayKey].foods;
      const combo = useMonarchStore.getState().saveMealCombo("HSR + Whey", entries);
      expect(combo).not.toBeNull();
      expect(combo?.items).toHaveLength(2);

      // Log combo onto next day in 1 action (advance clock so nextKey is today, not future-clamped)
      const nextKey = "2026-12-10";
      vi.setSystemTime(new Date(2026, 11, 10, 13, 0, 0));
      const logRes = useMonarchStore.getState().logMealCombo(combo!.id, "lunch", nextKey);
      expect(logRes.count).toBe(2);
      expect(logRes.xpAwarded).toBe(40);
      expect(useMonarchStore.getState().days[nextKey].foods).toHaveLength(2);

      useMonarchStore.getState().setDayIntakeConfidence(nextKey, "complete");
      expect(useMonarchStore.getState().days[nextKey].intakeConfidence).toBe("complete");

      useMonarchStore.getState().deleteMealCombo(combo!.id);
      expect(useMonarchStore.getState().savedCombos).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
