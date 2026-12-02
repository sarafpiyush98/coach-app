import { describe, expect, it } from "vitest";
import {
  computeNutritionCoachAdvice,
  computeWarmupSets,
  DEFAULT_WEEKLY_MEAL_PLAN,
  evaluateFoodViability,
  FOOD_PRESETS,
  getPrescribedWorkout,
  getSplitWarmupRoutine,
  isPlannedMealLogged,
  WEEKDAY_ORDER,
} from "../monarch-catalog";
import {
  applyDec1BbqBackfill,
  applyNov30CleanStart,
  applyShadowStateReset,
  computeDailyQuestStatus,
  computeStreakAndCombo,
  computeWeeklyTraining,
  computeWorkoutClock,
  createEmptyDay,
  DEC1_BBQ_NATION_DATE,
  EPOCH_BASELINE_KG,
  EPOCH_RESET_VERSION,
  EPOCH_START_DATE,
  getDailyTotals,
  getLastWorkoutEffort,
  getTodayKey,
  isRealActivityDay,
  syncBossSlainIds,
  useMonarchStore,
  type ActiveWorkoutSession,
  type DayRecord,
} from "../monarch-store";
import {
  computeAdaptiveTdeeCheckin,
  DEFAULT_EMA_ALPHA,
  recomputeWeightTrend,
  shiftDateKey,
} from "../weight-engine";

describe("Weight EMA & Adaptive TDEE Engine", () => {
  it("computes deterministic EMA idempotently regardless of repeated weigh-ins or syncs", () => {
    const days: Record<string, DayRecord> = {
      "2026-11-20": { ...createEmptyDay("2026-11-20"), scaleWeightKg: 112.4 },
      "2026-11-21": { ...createEmptyDay("2026-11-21"), scaleWeightKg: 116.4 }, // +4 kg water spike
      "2026-11-22": { ...createEmptyDay("2026-11-22"), scaleWeightKg: 115.0 },
      "2026-11-25": { ...createEmptyDay("2026-11-25"), scaleWeightKg: 111.8 }, // 3-day gap + whoosh
    };

    const run1 = recomputeWeightTrend(days, 112.4, 112.4, DEFAULT_EMA_ALPHA, "2026-11-25");
    const run2 = recomputeWeightTrend(days, 112.4, 112.4, DEFAULT_EMA_ALPHA, "2026-11-25");
    expect(run1.latestEmaKg).toBe(run2.latestEmaKg);
    expect(run1.emaByDate["2026-11-21"]).toBe(113.0); // shielded from +4kg raw spike
    expect(run1.series14d).toHaveLength(14);
  });

  it("classifies water spikes vs whooshes calmly and preserves slain bosses", () => {
    const days: Record<string, DayRecord> = {
      "2026-11-24": { ...createEmptyDay("2026-11-24"), scaleWeightKg: 109.8 },
      "2026-11-25": { ...createEmptyDay("2026-11-25"), scaleWeightKg: 113.8 }, // +4kg restaurant salt spike
    };
    const trend = recomputeWeightTrend(days, 110.2, 113.8, DEFAULT_EMA_ALPHA, "2026-11-25");
    expect(trend.fluctuationStatus).toBe("water_spike");
    expect(trend.rawVsEmaDeltaKg).toBeGreaterThanOrEqual(1.2);

    const slain = syncBossSlainIds(["gatekeeper", "iron_golem"], trend.latestEmaKg);
    expect(slain).toContain("iron_golem"); // never erased when weight bounces up
  });

  it("handles too_fast, on_track, plateau, and uptick regimes without recommending crash diets", () => {
    const baseDate = "2026-11-28";
    const mkSeries = (startKg: number, endKg: number): Record<string, DayRecord> => {
      const out: Record<string, DayRecord> = {};
      for (let i = 10; i >= 0; i--) {
        const dt = shiftDateKey(baseDate, -i);
        const frac = (10 - i) / 10;
        const w = Math.round((startKg + (endKg - startKg) * frac) * 10) / 10;
        out[dt] = {
          ...createEmptyDay(dt),
          scaleWeightKg: w,
          foods: [
            {
              id: `f_${i}`,
              timeIso: new Date().toISOString(),
              label: "OMAD Plate",
              kcal: 1750,
              proteinG: 165,
              multiplier: 1,
            },
          ],
        };
      }
      return out;
    };

    const uptickDays = mkSeries(110.0, 113.0);
    const uptickTrend = recomputeWeightTrend(uptickDays, 110.0, 113.0, DEFAULT_EMA_ALPHA, baseDate);
    const uptickCheckin = computeAdaptiveTdeeCheckin(uptickDays, 1800, uptickTrend, baseDate);
    expect(uptickCheckin.status).toBe("uptick");
    expect(uptickCheckin.recommendedKcal).toBeGreaterThanOrEqual(1650);

    const fastDays = mkSeries(116.0, 108.0);
    const fastTrend = recomputeWeightTrend(fastDays, 116.0, 108.0, DEFAULT_EMA_ALPHA, baseDate);
    const fastCheckin = computeAdaptiveTdeeCheckin(fastDays, 1800, fastTrend, baseDate);
    expect(fastCheckin.status).toBe("too_fast");
    expect(fastCheckin.recommendedKcal).toBe(1950);
  });
});

describe("Streaks, Igris Shield & Exploit Guards", () => {
  it("keeps Igris Shield working in the morning after missing yesterday", () => {
    const today = new Date(2026, 10, 28, 8, 30, 0); // 2026-11-28 08:30 local
    const days: Record<string, DayRecord> = {
      // 2026-11-28: nothing logged yet
      // 2026-11-27: MISSED
      "2026-11-26": { ...createEmptyDay("2026-11-26"), survivalFloorCleared: true, dinnerSkipped: true },
      "2026-11-25": { ...createEmptyDay("2026-11-25"), survivalFloorCleared: true, dinnerSkipped: true },
      "2026-11-24": { ...createEmptyDay("2026-11-24"), survivalFloorCleared: true },
    };

    const res = computeStreakAndCombo(days, today);
    expect(res.igrisShieldedThisWeek).toBe(true);
    expect(res.activeStreak).toBe(3);
    expect(res.fastingStreak).toBe(0); // strict consecutive dinnerSkipped count
  });

  it("does not count 0 kcal Diet Coke as active and caps consecutive rest days at 2", () => {
    const today = new Date(2026, 10, 28, 14, 0, 0);
    const dietCokeDay: DayRecord = {
      ...createEmptyDay("2026-11-28"),
      foods: [
        {
          id: "dc",
          presetId: "diet_coke",
          timeIso: new Date().toISOString(),
          label: "Diet Coke",
          kcal: 0,
          proteinG: 0,
          multiplier: 1,
        },
      ],
    };
    expect(isRealActivityDay(dietCokeDay)).toBe(false);

    const restSpamDays: Record<string, DayRecord> = {
      "2026-11-28": { ...createEmptyDay("2026-11-28"), restDay: true },
      "2026-11-27": { ...createEmptyDay("2026-11-27"), restDay: true },
      "2026-11-26": { ...createEmptyDay("2026-11-26"), restDay: true },
      "2026-11-25": { ...createEmptyDay("2026-11-25"), restDay: true },
    };
    const streak = computeStreakAndCombo(restSpamDays, today);
    expect(streak.activeStreak).toBeLessThanOrEqual(2);
  });
});

describe("Exercise Science & 100 kg Bench Isolation", () => {
  it("isolates heavy bench vs day 5 volume bench and prevents barbell failure on Low Time / Low Mana", () => {
    const upperA = getPrescribedWorkout("cg_gym", "upper_a", "regular");
    const fbPlus = getPrescribedWorkout("cg_gym", "full_body_plus", "regular");
    const benchHeavy = upperA.find((e) => e.id === "cg_bench");
    const benchVol = fbPlus.find((e) => e.id === "cg_bench_vol");

    expect(benchHeavy?.progressKey).toBe("cg_bench_heavy");
    expect(benchHeavy?.reps).toBe("5-8");
    expect(benchVol?.progressKey).toBe("cg_bench_vol");
    expect(benchVol?.reps).toBe("10-12");

    const expressUpperA = getPrescribedWorkout("cg_gym", "upper_a", "express_2x");
    const expressBench = expressUpperA.find((e) => e.id === "cg_bench");
    expect(expressBench?.sets).toBe(2);
    expect(expressBench?.reps).toContain("RIR 1-2");

    const lowManaUpperA = getPrescribedWorkout("cg_gym", "upper_a", "low_mana_rir2");
    expect(lowManaUpperA[0].sets).toBe(2);
    expect(lowManaUpperA[0].reps).toContain("RIR 2-3");

    const comboA = getPrescribedWorkout("cg_gym", "ul_combo_a", "regular");
    const comboB = getPrescribedWorkout("cg_gym", "ul_combo_b", "regular");
    expect(comboA).toHaveLength(7);
    expect(comboB).toHaveLength(7);
  });

  it("tracks curated U+L A credit as 2 core days and guards Bench PRs to <= 10 reps", () => {
    const store = useMonarchStore.getState();
    // Completing Day 5 volume 55 x 12 should NOT overwrite heavy benchBest (50x15 = 75)
    store.completeGateWorkout({
      split: "full_body_plus",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 15,
      loggedExercises: [
        { key: "cg_bench_vol", weightKg: 57.5, reps: 12, isBench: true, allSetsAtCap: true },
      ],
    });
    expect(useMonarchStore.getState().benchBest.e1rm).toBe(75);
    expect(useMonarchStore.getState().exerciseLogs.cg_bench_vol.lastWeightKg).toBe(57.5);

    // Completing Heavy Bench 67.5 x 6 (e1RM = 81 kg) SHOULD crown a PR
    const resPr = useMonarchStore.getState().completeGateWorkout({
      split: "ul_combo_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 21,
      loggedExercises: [
        { key: "cg_bench_heavy", weightKg: 67.5, reps: 6, isBench: true, allSetsAtCap: false },
      ],
    });
    expect(resPr.isPr).toBe(true);
    expect(resPr.newE1rm).toBe(81);
    expect(useMonarchStore.getState().exerciseLogs.cg_bench_heavy.allSetsAtCap).toBe(false);

    const weekly = computeWeeklyTraining(useMonarchStore.getState().days);
    expect(weekly.coreDoneCount).toBeGreaterThanOrEqual(2);
  });
});

describe("Nutrition Science, OMAD Plan & Reading Tracker", () => {
  it("ensures every day of default OMAD weekly meal plan hits >=1600 kcal & >=155g P", () => {
    for (const day of WEEKDAY_ORDER) {
      const plan = DEFAULT_WEEKLY_MEAL_PLAN[day.key];
      const kcal = plan.meals.reduce((s, m) => s + m.kcal, 0);
      const protein = plan.meals.reduce((s, m) => s + m.proteinG, 0);
      expect(kcal).toBeGreaterThanOrEqual(1600);
      expect(kcal).toBeLessThanOrEqual(2000);
      expect(protein).toBeGreaterThanOrEqual(155);
    }
  });

  it("grades produce, healthy fats, alcohol, and 0-kcal beverages accurately", () => {
    const salad = FOOD_PRESETS.find((p) => p.id === "cucumber_salad_olive")!;
    const nuts = FOOD_PRESETS.find((p) => p.id === "mixed_nuts_30g")!;
    const whisky = FOOD_PRESETS.find((p) => p.id === "whisky_peg")!;
    const dietCoke = FOOD_PRESETS.find((p) => p.id === "diet_coke")!;
    const chicken = FOOD_PRESETS.find((p) => p.id === "chicken_breast_200g")!;

    expect(evaluateFoodViability(salad.kcal, salad.proteinG, salad.tags).tier).toBe("M");
    expect(evaluateFoodViability(nuts.kcal, nuts.proteinG, nuts.tags).tier).toBe("F");
    expect(evaluateFoodViability(whisky.kcal, whisky.proteinG, whisky.tags).tier).toBe("X");
    expect(evaluateFoodViability(dietCoke.kcal, dietCoke.proteinG, dietCoke.tags).tier).toBe("0");
    expect(evaluateFoodViability(chicken.kcal, chicken.proteinG, chicken.tags).tier).toBe("S");
  });

  it("matches planned meals by presetId or exact label without 14-char prefix collision", () => {
    const plannedChicken = {
      id: "m1",
      slot: "lunch" as const,
      presetId: "hebe_salsa_chicken",
      label: "Hebe's Salsa Egg + Chicken",
      kcal: 680,
      proteinG: 65,
    };
    const loggedSolo = [{ presetId: "hebe_salsa_solo", label: "Hebe's Salsa Egg (Solo)" }];
    expect(isPlannedMealLogged(plannedChicken, loggedSolo)).toBe(false);

    const advice = computeNutritionCoachAdvice({
      consumedKcal: 1100,
      consumedProteinG: 165,
      kcalCeiling: 1800,
      proteinTargetG: 165,
      dinnerSkipped: true,
      dinnerOutMode: false,
      loggedFoods: [],
    });
    expect(advice.tone).toBe("amber");
    expect(advice.headline).toContain("light");
  });

  it("updates book pages across multiple same-day logs and reverts non-latest undo cleanly", () => {
    const store = useMonarchStore.getState();
    const book = store.addBook({ title: "The 5 Types of Wealth", currentPage: 10, totalPages: 320 });
    store.logBookPage(book.id, 18); // +8p
    store.logBookPage(book.id, 25); // +7p

    const todayKey = new Date().toISOString().slice(0, 10);
    const localTodayKey = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    const day = useMonarchStore.getState().days[localTodayKey] ?? useMonarchStore.getState().days[todayKey];
    const logs = day?.readingLogs ?? [];
    expect(logs.length).toBeGreaterThanOrEqual(2);

    // Undo the FIRST entry (+8p) rather than the latest
    useMonarchStore.getState().removeReadingEntry(localTodayKey, logs[0].id);
    const updatedBook = useMonarchStore.getState().books.find((b) => b.id === book.id);
    expect(updatedBook?.currentPage).toBe(17); // 25 - 8 = 17
  });
});

describe("Nov 30 Clean Reset, Warm-Ups, Hebe's Macros & Cardio Tracker", () => {
  it("resets corrupted pre-Nov-30 legacy state while preserving real Nov 30+ user logs idempotently", () => {
    const base = useMonarchStore.getState();
    const corrupted = {
      ...base,
      epochResetVersion: undefined,
      legacyXp: 4850,
      legacyWorkouts: 82,
      earnedXp: 470,
      weightEma: 108.7,
      bestWeightEma: 102.8,
      kiliMeters: 1470,
      lateNightsSaved: 8,
      bestActiveStreak: 14,
      slainBossIds: ["gatekeeper", "iron_golem"],
      coachBanner: "Week 1 starts Mon Nov 30",
      books: [{ id: "bk_1", title: "Great Expectations", currentPage: 70, totalPages: 443, status: "reading" as const, startedAtIso: "2026-11-30T10:00:00Z" }],
      days: {
        "2026-11-25": { ...createEmptyDay("2026-11-25"), scaleWeightKg: 75.4 },
        "2026-11-26": { ...createEmptyDay("2026-11-26"), scaleWeightKg: 75.5 },
        "2026-11-29": { ...createEmptyDay("2026-11-29"), samsungSteps: 4784 },
        "2026-11-30": {
          ...createEmptyDay("2026-11-30"),
          scaleWeightKg: 114.8,
          samsungSteps: 18193,
          steps10kAwarded: true,
          steps15kAwarded: true,
          dinnerSkipped: true,
          readingFloorXpAwarded: true,
          workouts: [
            {
              id: "wo_nov30",
              timeIso: "2026-11-30T11:00:00+05:30",
              split: "upper_a" as const,
              arena: "cg_gym" as const,
              gateRank: "regular" as const,
              setsCompleted: 21,
              verticalGainM: 25,
              xpAwarded: 120,
            },
          ],
          foods: [
            {
              id: "fd_nov30",
              timeIso: "2026-11-30T14:00:00+05:30",
              label: "OMAD Plate",
              kcal: 1700,
              proteinG: 89,
              multiplier: 1,
            },
          ],
        },
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          scaleWeightKg: 113.3,
          samsungSteps: 4326,
        },
      },
    };

    const cleaned = applyNov30CleanStart(corrupted);
    expect(cleaned.epochResetVersion).toBe(EPOCH_RESET_VERSION);
    expect(Object.keys(cleaned.days).sort()).toEqual(["2026-11-30", "2026-12-01"]);
    expect(cleaned.days["2026-11-25"]).toBeUndefined();
    expect(cleaned.legacyXp).toBe(0);
    expect(cleaned.legacyWorkouts).toBe(0);
    expect(cleaned.coachBanner).toBe("");
    expect(cleaned.weightEma).toBe(114.6);
    expect(cleaned.bestWeightEma).toBe(114.6);
    expect(cleaned.rawWeight).toBe(113.3);
    expect(cleaned.slainBossIds).toEqual(["gatekeeper"]); // NOT iron_golem (110 kg)!
    expect(cleaned.kiliMeters).toBe(105); // 25m upper_a + 45m (10k) + 35m (15k)
    expect(cleaned.lateNightsSaved).toBe(1);
    expect(cleaned.books).toHaveLength(1);
    expect(EPOCH_START_DATE).toBe("2026-11-30");
    expect(EPOCH_BASELINE_KG).toBe(114.8);

    // Idempotent second pass preserves everything
    const again = applyNov30CleanStart(cleaned);
    expect(again).toBe(cleaned);
  });

  it("generates symmetric 20 kg Olympic barbell warm-ups (5 kg jumps), 6 kg machine warm-ups, and split routines", () => {
    expect(computeWarmupSets(20, true)).toEqual([]);
    expect(computeWarmupSets(40, false)).toEqual([]);
    const bench60 = computeWarmupSets(60, true, { stepKg: 5, isBarbell: true });
    expect(bench60.map((s) => [s.label, s.weightKg, s.reps])).toEqual([
      ["W1", 30, 8],
      ["W2", 40, 5],
      ["W3", 50, 2],
    ]);

    const rdl55 = computeWarmupSets(55, true, { stepKg: 5, isBarbell: true });
    expect(rdl55.length).toBeGreaterThanOrEqual(2);
    for (const s of rdl55) {
      expect(s.weightKg).toBeGreaterThanOrEqual(20);
      expect(s.weightKg).toBeLessThan(55);
      expect((s.weightKg - 20) % 5).toBe(0);
    }

    const legPress96 = computeWarmupSets(96, true, { stepKg: 6, isBarbell: false });
    expect(legPress96.map((s) => [s.label, s.weightKg, s.reps])).toEqual([
      ["W1", 48, 8],
      ["W2", 66, 5],
      ["W3", 84, 2],
    ]);

    expect(getSplitWarmupRoutine("upper_a").length).toBeGreaterThanOrEqual(3);
    expect(getSplitWarmupRoutine("lower_a")[0].id).toContain("lower");
    expect(getSplitWarmupRoutine("cardio_pool")[0].id).toContain("cardio");
  });

  it("includes full Zomato-verified Hebe's Cafe P/C/F macro catalog and verified chain benchmarks", () => {
    const expectedHebe = [
      "hebe_salsa_chicken",
      "hebe_chicken_bowl",
      "hebe_chicken_omelette",
      "hebe_chicken_omelette_toast",
      "hebe_egg_inside_egg",
      "hebe_salsa_toast",
      "hebe_salsa_solo",
      "hebe_veggie_omelette",
      "hebe_paprika_chicken_bowl",
      "hebe_garlic_chicken_bowl",
      "hebe_chicken_tikka_bowl",
      "hebe_shrimps_bowl",
      "hebe_ramen_chicken_bowl",
      "hebe_soya_rice_bowl",
      "hebe_paneer_tikka_bowl",
      "hebe_veg_delight_bowl",
      "hebe_caesar_chicken",
      "hebe_tribean_chicken",
      "hebe_tribean_salad",
      "hebe_med_salad",
      "hebe_quinoa_salad",
      "hebe_corn_salad",
      "hebe_garden_salad",
      "hebe_chicken_gyro",
      "hebe_bbq_wings",
      "hebe_grilled_panini",
      "hebe_peri_panini",
      "hebe_mega_panini_clean",
      "hebe_mega_panini",
      "hebe_addon_chicken",
      "hebe_addon_shrimps",
      "hebe_addon_egg",
      "hebe_banana_almond",
    ];
    for (const id of expectedHebe) {
      const p = FOOD_PRESETS.find((item) => item.id === id);
      expect(p, `Missing preset ${id}`).toBeDefined();
      expect(p!.spot).toBe("Hebe's Cafe, HSR Sec 3");
      expect(p!.carbsG).toBeTypeOf("number");
      expect(p!.fatG).toBeTypeOf("number");
      expect(p!.macroSource).toBe("estimated");
    }

    const mezziki = FOOD_PRESETS.find((item) => item.id === "mezziki_bowl")!;
    expect(mezziki.spot).toBe("Mezziki, 16th Main HSR");

    for (const cid of ["cal_burrito_bowl", "kfc_smoky_red", "subway_salad"]) {
      const chain = FOOD_PRESETS.find((item) => item.id === cid)!;
      expect(chain.macroSource).toBe("verified");
      expect(chain.carbsG).toBeTypeOf("number");
      expect(chain.fatG).toBeTypeOf("number");
    }
  });

  it("tracks running workout elapsed clock, pause freeze, and per-set inter-set rest durations", () => {
    const start = 1_700_000_000_000;
    const session: ActiveWorkoutSession = {
      date: "2026-12-01",
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      completedSets: { cg_bench: [true, true, false] },
      benchWeight: 60,
      benchReps: 8,
      startedAtMs: start,
      pausedAtMs: start + 720_000, // 12m elapsed
      totalPausedMs: 60_000, // paused 1m earlier -> active clock = 11m (660s)
      lastSetAtMs: start + 630_000, // 90s rest when paused
      activeRestTargetSec: 120,
      lastExerciseId: "cg_bench",
      lastSetIdx: 1,
      restDurationsSec: [105],
      restAfterSetSec: { cg_bench: { 0: 105 } },
    };

    // Clock stays frozen at pausedAtMs even when wall clock advances
    const frozen = computeWorkoutClock(session, start + 1_200_000);
    expect(frozen.isPaused).toBe(true);
    expect(frozen.elapsedWorkoutSec).toBe(660);
    expect(frozen.elapsedRestSec).toBe(90);
    expect(frozen.avgRestSec).toBe(105);
    expect(frozen.totalRestSec).toBe(195);

    // Store action logs per-set rest into restAfterSetSec when next set completes
    const store = useMonarchStore.getState();
    store.syncActiveSession({ reset: true, split: "upper_a", arena: "cg_gym", gateRank: "regular" });
    store.toggleActiveSet({
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      exId: "cg_bench",
      setIdx: 0,
      totalSetsForEx: 3,
      restSec: 120,
    });
    // Backdate lastSetAtMs by 75s so clearing rest logs 75s under set 0
    const sAfterSet1 = useMonarchStore.getState().activeSession!;
    useMonarchStore.setState({
      activeSession: {
        ...sAfterSet1,
        startedAtMs: Date.now() - 180_000,
        lastSetAtMs: Date.now() - 75_000,
      },
    });
    useMonarchStore.getState().clearActiveRestTimer();
    const sAfterEndRest = useMonarchStore.getState().activeSession!;
    expect(sAfterEndRest.restAfterSetSec?.cg_bench?.[0]).toBeGreaterThanOrEqual(74);
    expect(sAfterEndRest.restDurationsSec?.length).toBe(1);

    const woRes = useMonarchStore.getState().completeGateWorkout({
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 1,
    });
    expect(woRes.durationMin).toBeGreaterThanOrEqual(2);
    expect(woRes.avgRestSec).toBeGreaterThanOrEqual(74);
  });
});

describe("Dec 1 BBQ Nation Backfill, Past-Date Logging & 2-Block CG Regimen", () => {
  it("backfills Dec 1 BBQ Nation idempotently while preserving weight & steps and queuing sync", () => {
    const base = useMonarchStore.getState();
    const preBackfill = {
      ...base,
      backfilledDec1BbqNation: false,
      pendingSyncDates: [],
      days: {
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          scaleWeightKg: 113.3,
          samsungSteps: 6420,
        },
      },
    };

    const migrated = applyDec1BbqBackfill(preBackfill);
    expect(migrated.backfilledDec1BbqNation).toBe(true);
    expect(migrated.pendingSyncDates).toContain(DEC1_BBQ_NATION_DATE);

    const dec1 = migrated.days[DEC1_BBQ_NATION_DATE];
    expect(dec1.scaleWeightKg).toBe(113.3);
    expect(dec1.samsungSteps).toBe(6420);
    expect(dec1.dinnerOutMode).toBe(true);
    expect(dec1.foods).toHaveLength(4);
    expect(dec1.foods.reduce((s, f) => s + f.kcal, 0)).toBe(2885);
    expect(dec1.foods.reduce((s, f) => s + f.proteinG, 0)).toBe(301);

    // Strictly idempotent on repeated calls
    const secondPass = applyDec1BbqBackfill(migrated);
    expect(secondPass).toBe(migrated);
    expect(secondPass.days[DEC1_BBQ_NATION_DATE].foods).toHaveLength(4);
  });

  it("logs custom and batched meals to an explicit past date without mutating today", () => {
    const todayKey = getTodayKey();
    useMonarchStore.setState({
      days: { [todayKey]: createEmptyDay(todayKey) },
      pendingSyncDates: [],
    });

    const store = useMonarchStore.getState();
    store.logCustomFood("Past Date Chicken", 420, 48, "dinner", "2026-12-01");
    store.logFoodBatch(
      [
        {
          presetId: "whey_1x",
          label: "1 Scoop Whey",
          kcal: 120,
          proteinG: 25,
          multiplier: 1,
        },
      ],
      "seal",
      "2026-12-01"
    );

    const next = useMonarchStore.getState();
    expect(next.days[todayKey]?.foods ?? []).toHaveLength(0);
    expect(next.days["2026-12-01"]?.foods).toHaveLength(2);
    expect(next.pendingSyncDates).toContain("2026-12-01");
  });

  it("includes Squats, Sumo Squats, Bench Dips, Deficit Push-Ups & Bench Hip Thrusts in Block 1 and rotates Block 2 cleanly", () => {
    const b1UpperA = getPrescribedWorkout("cg_gym", "upper_a", "regular", "block_1");
    const b1LowerA = getPrescribedWorkout("cg_gym", "lower_a", "regular", "block_1");
    const b1UpperB = getPrescribedWorkout("cg_gym", "upper_b", "regular", "block_1");
    const b1LowerB = getPrescribedWorkout("cg_gym", "lower_b", "regular", "block_1");

    expect(b1UpperA.some((e) => e.id === "cg_bench_dips")).toBe(true);
    expect(b1LowerA.some((e) => e.id === "cg_goblet_squat")).toBe(true);
    expect(b1UpperB.some((e) => e.id === "cg_pushups_deficit")).toBe(true);
    expect(b1LowerB.some((e) => e.id === "cg_sumo_squat")).toBe(true);
    expect(b1LowerB.some((e) => e.id === "cg_bench_hip_thrust")).toBe(true);

    const allBlock1 = [...b1UpperA, ...b1LowerA, ...b1UpperB, ...b1LowerB];
    expect(allBlock1.some((e) => /reverse lunge/i.test(e.name))).toBe(false);

    const b2UpperA = getPrescribedWorkout("cg_gym", "upper_a", "regular", "block_2");
    const b2LowerA = getPrescribedWorkout("cg_gym", "lower_a", "regular", "block_2");
    const b2LowerB = getPrescribedWorkout("cg_gym", "lower_b", "regular", "block_2");
    expect(b2UpperA.some((e) => e.id === "cg_b2_bb_row")).toBe(true);
    expect(b2UpperA.some((e) => e.id === "cg_b2_preacher")).toBe(true);
    expect(b2LowerA.some((e) => e.id === "cg_b2_bss")).toBe(true);
    expect(b2LowerB.some((e) => e.id === "cg_b2_farmer")).toBe(true);
  });

  it("never burns Igris Shield on pre-epoch Nov 29 or trailing empty days, and resets stale shadow toggles idempotently", () => {
    const dec2Days: Record<string, DayRecord> = {
      "2026-11-30": { ...createEmptyDay("2026-11-30"), survivalFloorCleared: true, dinnerSkipped: true },
      "2026-12-01": { ...createEmptyDay("2026-12-01"), survivalFloorCleared: true },
      "2026-12-02": { ...createEmptyDay("2026-12-02"), survivalFloorCleared: true },
    };
    const dec2Streak = computeStreakAndCombo(dec2Days, new Date(2026, 11, 2, 14, 0, 0));
    expect(dec2Streak.activeStreak).toBe(3);
    expect(dec2Streak.igrisShieldedThisWeek).toBe(false);

    const dec12Days: Record<string, DayRecord> = {
      "2026-12-10": { ...createEmptyDay("2026-12-10"), survivalFloorCleared: true },
      "2026-12-11": { ...createEmptyDay("2026-12-11"), survivalFloorCleared: true },
      "2026-12-12": { ...createEmptyDay("2026-12-12"), survivalFloorCleared: true },
    };
    const dec12Streak = computeStreakAndCombo(dec12Days, new Date(2026, 11, 12, 14, 0, 0));
    expect(dec12Streak.activeStreak).toBe(3);
    expect(dec12Streak.igrisShieldedThisWeek).toBe(false);

    const dirty = {
      ...useMonarchStore.getState(),
      shadowStateResetV1: false,
      lowMana: true,
      gateRank: "low_mana_rir2" as const,
      debloatMode: true,
      swappedExercises: { cg_bench: true },
      lastDeloadDate: "2026-09-15",
      days: dec2Days,
    };
    const reset = applyShadowStateReset(dirty);
    expect(reset.shadowStateResetV1).toBe(true);
    expect(reset.lowMana).toBe(false);
    expect(reset.gateRank).toBe("regular");
    expect(reset.debloatMode).toBe(false);
    expect(reset.swappedExercises).toEqual({});
    expect(reset.lastDeloadDate).toBeNull();
    expect(reset.days).toBe(dec2Days);

    expect(applyShadowStateReset(reset)).toBe(reset);
  });

  it("tracks Daily Quest 5/5 completion, OMAD sealed timestamp, and idempotent sweep XP", () => {
    const todayKey = getTodayKey();
    useMonarchStore.setState({
      earnedXp: 0,
      days: { [todayKey]: createEmptyDay(todayKey) },
      pendingSyncDates: [],
    });

    const store = useMonarchStore.getState();
    const firstLock = store.lockDinnerSkip();
    expect(firstLock.alreadyLocked).toBe(false);
    expect(firstLock.xpAwarded).toBeGreaterThan(0);

    const sealedDay = useMonarchStore.getState().days[todayKey];
    expect(sealedDay.dinnerSkipped).toBe(true);
    expect(sealedDay.omadSealedAtIso).toBeTruthy();

    const secondLock = store.lockDinnerSkip();
    expect(secondLock.alreadyLocked).toBe(true);
    expect(secondLock.xpAwarded).toBe(0);

    const sweep1 = store.claimDailyQuestSweep();
    expect(sweep1.alreadyClaimed).toBe(false);
    expect(sweep1.xpAwarded).toBeGreaterThanOrEqual(50);

    const sweep2 = store.claimDailyQuestSweep();
    expect(sweep2.alreadyClaimed).toBe(true);
    expect(sweep2.xpAwarded).toBe(0);

    const fullDay: DayRecord = {
      ...sealedDay,
      survivalFloorCleared: true,
      samsungSteps: 12500,
      foods: [
        {
          id: "f1",
          timeIso: new Date().toISOString(),
          label: "Chicken + Whey",
          kcal: 1550,
          proteinG: 165,
          multiplier: 1,
        },
      ],
      readingLogs: [
        {
          id: "r1",
          timeIso: new Date().toISOString(),
          bookId: "b1",
          bookTitle: "Test",
          fromPage: 10,
          toPage: 16,
          pagesDelta: 6,
        },
      ],
    };
    const totals = getDailyTotals(fullDay, 1800, 165);
    const dq = computeDailyQuestStatus(fullDay, totals, 5, 12000);
    expect(dq.completedCount).toBe(5);
    expect(dq.totalCount).toBe(5);
    expect(dq.allDone).toBe(true);
  });

  it("enforces CG Gym 6 kg machine & 5 kg barbell increments and archives full set-by-set telemetry + effort", () => {
    const upperA = getPrescribedWorkout("cg_gym", "upper_a", "regular", "block_1");
    const lowerA = getPrescribedWorkout("cg_gym", "lower_a", "regular", "block_1");
    const bench = upperA.find((e) => e.id === "cg_bench")!;
    const latCable = upperA.find((e) => e.id === "cg_lat_cable")!;
    const legExt = lowerA.find((e) => e.id === "cg_leg_ext")!;
    const legPress = lowerA.find((e) => e.id === "cg_leg_press")!;
    const calf = lowerA.find((e) => e.id === "cg_calf_raise")!;
    const rdl = lowerA.find((e) => e.id === "cg_bb_rdl")!;

    expect(bench.stepKg).toBe(5);
    expect((bench.defaultWeightKg! - 20) % 5).toBe(0);
    expect(rdl.stepKg).toBe(5);
    expect((rdl.defaultWeightKg! - 20) % 5).toBe(0);
    for (const machine of [latCable, legExt, legPress, calf]) {
      expect(machine.stepKg).toBe(6);
      expect(machine.defaultWeightKg! % 6).toBe(0);
    }

    const todayKey = getTodayKey();
    useMonarchStore.setState({
      days: { [todayKey]: createEmptyDay(todayKey) },
      pendingSyncDates: [],
    });
    const wo = useMonarchStore.getState().completeGateWorkout({
      split: "lower_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 3,
      tonnageKg: 2880,
      loggedExercises: [{ key: "cg_leg_press", weightKg: 96, reps: 10, allSetsAtCap: false }],
      exerciseDetails: [
        {
          key: "cg_leg_press",
          name: "Controlled Leg Press",
          muscleGroup: "Quads + Glutes",
          sets: [
            { setNumber: 1, weightKg: 96, reps: 10, restAfterSec: 120 },
            { setNumber: 2, weightKg: 96, reps: 10, restAfterSec: 125 },
            { setNumber: 3, weightKg: 96, reps: 10 },
          ],
          bestE1rm: 128,
          tonnageKg: 2880,
          allSetsAtCap: false,
        },
      ],
    });
    expect(wo.workoutId).toBeTruthy();
    expect(wo.dateKey).toBe(todayKey);

    useMonarchStore.getState().setWorkoutEffort(wo.dateKey, wo.workoutId, "fatigued");
    const savedDay = useMonarchStore.getState().days[todayKey];
    const savedWo = savedDay.workouts.find((w) => w.id === wo.workoutId)!;
    expect(savedWo.tonnageKg).toBe(2880);
    expect(savedWo.exercises).toHaveLength(1);
    expect(savedWo.exercises![0].sets).toHaveLength(3);
    expect(savedWo.effort).toBe("fatigued");

    const effortSummary = getLastWorkoutEffort(useMonarchStore.getState().days);
    expect(effortSummary?.effort).toBe("fatigued");
    expect(effortSummary?.consecutiveHard).toBe(1);
  });
});
