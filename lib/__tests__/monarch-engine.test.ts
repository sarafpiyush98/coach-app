import { describe, expect, it, vi } from "vitest";
import {
  computeNutritionCoachAdvice,
  computeWarmupSets,
  DEFAULT_WEEKLY_MEAL_PLAN,
  evaluateFoodViability,
  FOOD_PRESETS,
  formatBarbellPlateBreakdown,
  getPrescribedWorkout,
  getSplitWarmupRoutine,
  isPlannedMealLogged,
  WEEKDAY_ORDER,
} from "../monarch-catalog";
import {
  applyDec1BbqBackfill,
  applyDec2BadmintonBackfill,
  applyNov30CleanStart,
  applyNov30Dec2HistoryBackfill,
  applyShadowStateReset,
  computeDailyQuestStatus,
  computeDungeonRaidState,
  computeIronTrials,
  computeMinimumEarnedXpFromDays,
  computeMonarchStatBreakdown,
  computeMonarchStats,
  computeMovementStepEquiv,
  computePenaltyQuestStatus,
  computeStreakAndCombo,
  computeWaistTrend,
  computeWeeklyCalorieBank,
  computeWeeklyDebrief,
  computeWeeklyTraining,
  computeWorkoutClock,
  createEmptyDay,
  DEC1_BBQ_NATION_DATE,
  DEC2_BADMINTON_DATE,
  decodeStorageEnvelope,
  encodeStorageEnvelope,
  EPOCH_BASELINE_KG,
  EPOCH_RESET_VERSION,
  EPOCH_START_DATE,
  evaluateShadowExtractions,
  getAvailableStatPoints,
  getDailyTotals,
  getLastWorkoutEffort,
  getTodayKey,
  isActiveSessionAliveForDate,
  isRealActivityDay,
  MOVEMENT_PRESETS,
  SHADOW_EXTRACTION_RULES,
  syncBossSlainIds,
  useMonarchStore,
  type ActiveWorkoutSession,
  type DayRecord,
} from "../monarch-store";
import {
  buildAiCoachBrief,
  compute14DayAdherence,
  computeWeeklyMuscleVolume,
  extractExerciseHistory,
  listTrackedExercises,
} from "../analytics-engine";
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
    expect(run1.emaByDate["2026-11-21"]).toBeLessThan(113.0); // Huber-Holt shields from +4kg raw spike
    expect(run1.huberClampedDates).toContain("2026-11-21");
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

    const slain = syncBossSlainIds(["kasaka_mass"], trend.latestEmaKg);
    expect(slain).toContain("kasaka_mass"); // never erased when weight bounces up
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
    // 1750 kcal at 112+ kg (< 17 * kg) triggers audit_logs unlogged-food protection
    const uptickAudit = computeAdaptiveTdeeCheckin(uptickDays, 1800, uptickTrend, baseDate);
    expect(uptickAudit.status).toBe("audit_logs");
    expect(uptickAudit.recommendedKcal).toBeGreaterThanOrEqual(1650);

    // Valid audited intake (>= 17 * kg) produces genuine uptick adjustment
    const auditedUptickDays = Object.fromEntries(
      Object.entries(uptickDays).map(([dt, d]) => [
        dt,
        { ...d, foods: [{ ...d.foods[0], kcal: 2050 }] },
      ])
    );
    const auditedUptick = computeAdaptiveTdeeCheckin(
      auditedUptickDays,
      1800,
      uptickTrend,
      baseDate
    );
    expect(auditedUptick.status).toBe("uptick");
    expect(auditedUptick.recommendedKcal).toBeGreaterThanOrEqual(1650);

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

  it("does not count 0 kcal Diet Coke as active and caps consecutive rest days at 3", () => {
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
    expect(streak.activeStreak).toBeLessThanOrEqual(3);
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
    expect(comboA.length).toBeGreaterThanOrEqual(7);
    expect(comboB.length).toBeGreaterThanOrEqual(7);
    expect(comboA.find((e) => e.blockSection === "lower")?.id).toBe("cg_leg_ext_prime");
  });

  it("tracks curated U+L A credit as 2 core days and guards Bench PRs to <= 10 reps", () => {
    useMonarchStore.setState({
      benchBest: { weightKg: 50, reps: 15, e1rm: 75, updatedAt: EPOCH_START_DATE },
    });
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

    // Completing Heavy Bench 67.5 x 6 (e1RM = 81 kg) with spotterConfirmed SHOULD crown a PR
    const resPr = useMonarchStore.getState().completeGateWorkout({
      split: "ul_combo_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 21,
      spotterConfirmed: true,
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
    expect(cleaned.weightEma).toBe(114.7);
    expect(cleaned.bestWeightEma).toBe(114.7);
    expect(cleaned.rawWeight).toBe(113.3);
    expect(cleaned.slainBossIds).toEqual([]); // 114.7 kg > 110 kg Kasaka target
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
      ["W0", 20, 8],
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
    expect(b1LowerA.some((e) => e.id === "cg_leg_press")).toBe(true);
    expect(b1LowerA.some((e) => e.id === "cg_goblet_squat")).toBe(false);
    expect(b1UpperB.some((e) => e.id === "cg_db_fly")).toBe(true);
    expect(b1UpperB.some((e) => e.id === "cg_cable_fly")).toBe(false);
    expect(b1UpperB.some((e) => e.id === "cg_pushups_deficit")).toBe(false);
    expect(b1LowerB.some((e) => e.id === "cg_goblet_squat")).toBe(true);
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
      days: {
        [todayKey]: {
          ...createEmptyDay(todayKey),
          survivalFloorCleared: true,
          samsungSteps: 12500,
          foods: [
            {
              id: "f_qual",
              timeIso: new Date().toISOString(),
              label: "Chicken + Whey",
              kcal: 1550,
              proteinG: 165,
              fatG: 55,
              multiplier: 1,
            },
          ],
          readingLogs: [
            {
              id: "r_qual",
              timeIso: new Date().toISOString(),
              bookId: "b1",
              bookTitle: "Test",
              fromPage: 10,
              toPage: 16,
              pagesDelta: 6,
            },
          ],
        },
      },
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

    const fullDay: DayRecord = useMonarchStore.getState().days[todayKey];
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

describe("Monarch v2.6 Movement Equiv, Plates, Macros, Water, Sleep & Dec 2 Backfill", () => {
  it("credits badminton_1h/2h step equivalents toward Movement March Quest #5 and caps sport equiv at 12k", () => {
    expect(MOVEMENT_PRESETS.badminton_1h.stepEquiv).toBe(6000);
    expect(MOVEMENT_PRESETS.badminton_2h.stepEquiv).toBe(12000);

    const dayWith1h: DayRecord = {
      ...createEmptyDay("2026-12-03"),
      samsungSteps: 6200,
      movements: [
        {
          id: "mv1",
          timeIso: "2026-12-03T19:00:00+05:30",
          kind: "badminton_1h",
          label: "1h Badminton",
          verticalGainM: 65,
          grantsFlex: true,
          xpAwarded: 45,
        },
      ],
    };
    const eq1 = computeMovementStepEquiv(dayWith1h);
    expect(eq1.rawSteps).toBe(6200);
    expect(eq1.sportStepEquiv).toBe(6000);
    expect(eq1.effectiveSteps).toBe(12200);

    const totals = getDailyTotals(dayWith1h, 1800, 165);
    const dq = computeDailyQuestStatus(dayWith1h, totals, 5, 12000);
    const marchQuest = dq.items.find((q) => q.id === "steps")!;
    expect(marchQuest.label).toBe("Movement March");
    expect(marchQuest.done).toBe(true);
    expect(marchQuest.progress).toContain("(+sport)");

    // Sport equiv caps at 12,000 even if multiple large sports are logged
    const cappedDay: DayRecord = {
      ...createEmptyDay("2026-12-03"),
      samsungSteps: 2000,
      movements: [
        {
          id: "m1",
          timeIso: "2026-12-03T07:00:00+05:30",
          kind: "sunrise_trek",
          label: "Sunrise Hill Trek",
          verticalGainM: 185,
          grantsFlex: true,
          xpAwarded: 75,
        },
        {
          id: "m2",
          timeIso: "2026-12-03T18:00:00+05:30",
          kind: "badminton_2h",
          label: "Sun 2h Badminton",
          verticalGainM: 120,
          grantsFlex: true,
          xpAwarded: 60,
        },
      ],
    };
    const eqCapped = computeMovementStepEquiv(cappedDay);
    expect(eqCapped.sportStepEquiv).toBe(12000);
    expect(eqCapped.effectiveSteps).toBe(14000);
  });

  it("supports past-date logQuickMovement, removeMovementEntry, and prevents double step milestone XP", () => {
    const todayKey = getTodayKey();
    useMonarchStore.setState({
      earnedXp: 0,
      days: { [todayKey]: createEmptyDay(todayKey) },
      pendingSyncDates: [],
    });

    const store = useMonarchStore.getState();
    const moveRes = store.logQuickMovement("badminton_1h", "2026-12-02");
    const dec2 = useMonarchStore.getState().days["2026-12-02"];
    expect(dec2.movements).toHaveLength(1);
    expect(dec2.activeFlexKcal).toBe(220);
    expect(moveRes.bossDamageDealt).toBe(3500);
    expect(useMonarchStore.getState().days[todayKey].movements).toHaveLength(0);

    // Delete accidental movement tap -> recalculates flex and XP safely
    useMonarchStore.getState().removeMovementEntry("2026-12-02", dec2.movements[0].id);
    const dec2After = useMonarchStore.getState().days["2026-12-02"];
    expect(dec2After.movements).toHaveLength(0);
    expect(dec2After.activeFlexKcal).toBe(0);
    expect(useMonarchStore.getState().earnedXp).toBe(0);

    // Avoid double-counting step milestone XP when both steps_10k and setSamsungSteps fire
    const r1 = useMonarchStore.getState().logQuickMovement("steps_10k");
    expect(r1.xpAwarded).toBe(30);
    expect(r1.bossDamageDealt).toBe(2000);
    const xpAfter10k = useMonarchStore.getState().earnedXp;
    const r2 = useMonarchStore.getState().setSamsungSteps(10500);
    expect(r2.xpAwarded).toBe(0);
    expect(useMonarchStore.getState().earnedXp).toBe(xpAfter10k);
    const r3 = useMonarchStore.getState().logQuickMovement("steps_10k");
    expect(r3.xpAwarded).toBe(0);
    expect(r3.bossDamageDealt).toBe(0);

    // Upgrading to 15k awards only the +15 XP / +1,200 DMG delta once
    const r4 = useMonarchStore.getState().logQuickMovement("steps_15k");
    expect(r4.bossDamageDealt).toBe(1200);
    expect(r4.xpAwarded).toBe(15);
    const r5 = useMonarchStore.getState().setSamsungSteps(16000);
    expect(r5.xpAwarded).toBe(0);
  });

  it("formats 20 kg Olympic barbell plate breakdowns accurately", () => {
    expect(formatBarbellPlateBreakdown(20)).toBe("Empty Bar");
    expect(formatBarbellPlateBreakdown(60)).toBe("Bar + 20/side");
    expect(formatBarbellPlateBreakdown(55)).toBe("Bar + 15+2.5/side");
    expect(formatBarbellPlateBreakdown(100)).toBe("Bar + 20+20/side");
    expect(formatBarbellPlateBreakdown(15)).toBeNull();
    expect(formatBarbellPlateBreakdown(22)).toBeNull();
  });

  it("computes weekly calorie bank, updates meal multipliers, unseals OMAD, cycles water liters, and logs manual sleep", () => {
    const todayKey = getTodayKey();
    const yesterdayKey = shiftDateKey(todayKey, -1);
    useMonarchStore.setState({
      earnedXp: 0,
      lateNightsSaved: 0,
      kcalTarget: 1800,
      days: {
        [yesterdayKey]: {
          ...createEmptyDay(yesterdayKey),
          foods: [
            {
              id: "yf1",
              timeIso: `${yesterdayKey}T14:00:00+05:30`,
              label: "OMAD Plate",
              kcal: 1600,
              proteinG: 160,
              carbsG: 80,
              fatG: 50,
              multiplier: 1,
            },
          ],
        },
        [todayKey]: createEmptyDay(todayKey),
      },
      pendingSyncDates: [],
    });

    const bank1 = computeWeeklyCalorieBank(useMonarchStore.getState().days, 1800);
    expect(bank1.daysLogged).toBe(1);
    expect(bank1.weeklyTargetKcal).toBe(1800);
    expect(bank1.weeklyConsumedKcal).toBe(1600);
    expect(bank1.bufferKcal).toBe(200);

    // Log preset & edit multiplier
    useMonarchStore.getState().logFoodPreset("whey_skyr_seal", 1, "seal", todayKey);
    const logged = useMonarchStore.getState().days[todayKey].foods[0];
    expect(logged.kcal).toBe(380);
    useMonarchStore.getState().updateFoodEntryMultiplier(todayKey, logged.id, 1.5);
    const updated = useMonarchStore.getState().days[todayKey].foods[0];
    expect(updated.multiplier).toBe(1.5);
    expect(updated.kcal).toBe(570);
    expect(updated.proteinG).toBe(105);
    expect(updated.label).toContain("(1.5x)");

    // Seal & unseal OMAD (add qualifying OMAD kcal >= 1500 & fat >= 50g first)
    useMonarchStore.getState().logCustomFood("OMAD Base", 1100, 70, "lunch", todayKey, { fatG: 55 });
    useMonarchStore.getState().lockDinnerSkip();
    expect(useMonarchStore.getState().days[todayKey].dinnerSkipped).toBe(true);
    expect(useMonarchStore.getState().lateNightsSaved).toBe(1);
    useMonarchStore.getState().unlockDinnerSkip(todayKey);
    expect(useMonarchStore.getState().days[todayKey].dinnerSkipped).toBe(false);
    expect(useMonarchStore.getState().days[todayKey].omadSealedAtIso).toBeUndefined();
    expect(useMonarchStore.getState().lateNightsSaved).toBe(0);

    // Incremental water 0 -> 1 -> 2 -> 3 -> 4 (XP once) -> 0
    for (let i = 1; i <= 3; i++) {
      const w = useMonarchStore.getState().stepWaterLiters();
      expect(w.waterLiters).toBe(i);
      expect(w.waterDone).toBe(false);
      expect(w.xpAwarded).toBe(0);
    }
    const w4 = useMonarchStore.getState().stepWaterLiters();
    expect(w4.waterLiters).toBe(4);
    expect(w4.waterDone).toBe(true);
    expect(w4.xpAwarded).toBeGreaterThanOrEqual(15);
    const xpAtFirst4 = useMonarchStore.getState().earnedXp;
    const wWrap = useMonarchStore.getState().stepWaterLiters();
    expect(wWrap.waterLiters).toBe(0);
    expect(wWrap.waterDone).toBe(false);
    expect(wWrap.xpAwarded).toBe(-w4.xpAwarded); // B-P1-07 clean revert
    const w4Again = useMonarchStore.getState().stepWaterLiters(4);
    expect(w4Again.waterLiters).toBe(4);
    expect(useMonarchStore.getState().earnedXp).toBe(xpAtFirst4); // net zero XP farm across 4->0->4

    // Manual sleep hours
    useMonarchStore.getState().setManualSleepHours(4.5, todayKey);
    expect(useMonarchStore.getState().days[todayKey].sleepHours).toBe(4.5);
    expect(useMonarchStore.getState().pendingSyncDates).toContain(todayKey);
    useMonarchStore.getState().setManualSleepHours(null, todayKey);
    expect(useMonarchStore.getState().days[todayKey].sleepHours).toBeNull();
  });

  it("backfills Dec 2 1h Badminton idempotently on Dec 3+", () => {
    const base = useMonarchStore.getState();
    const preDec3State = {
      ...base,
      backfilledDec2Badminton: false,
      earnedXp: 100,
      pendingSyncDates: [],
      days: {
        [DEC2_BADMINTON_DATE]: createEmptyDay(DEC2_BADMINTON_DATE),
      },
    };

    // Before Dec 3: no backfill yet
    const dec2Clock = new Date(2026, 11, 2, 22, 0, 0);
    expect(applyDec2BadmintonBackfill(preDec3State, dec2Clock)).toBe(preDec3State);

    // On Dec 3+: backfills badminton_1h once
    const dec3Clock = new Date(2026, 11, 3, 9, 0, 0);
    const migrated = applyDec2BadmintonBackfill(preDec3State, dec3Clock);
    expect(migrated.backfilledDec2Badminton).toBe(true);
    expect(migrated.earnedXp).toBe(145);
    expect(migrated.days[DEC2_BADMINTON_DATE].activeFlexKcal).toBe(220);
    expect(migrated.days[DEC2_BADMINTON_DATE].movements).toHaveLength(1);
    expect(migrated.days[DEC2_BADMINTON_DATE].movements[0].kind).toBe("badminton_1h");
    expect(migrated.pendingSyncDates).toContain(DEC2_BADMINTON_DATE);

    // Strictly idempotent on second call
    const secondPass = applyDec2BadmintonBackfill(migrated, dec3Clock);
    expect(secondPass).toBe(migrated);
  });
});

describe("Monarch v2.7 Analytics Engine & AI Coach Brief", () => {
  it("extracts chronological exercise history with legacy bench fallback and lists tracked exercises", () => {
    const days: Record<string, DayRecord> = {
      // Pre-epoch workout should be excluded
      "2026-11-28": {
        ...createEmptyDay("2026-11-28"),
        workouts: [
          {
            id: "wo_pre",
            timeIso: "2026-11-28T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            benchWeightKg: 55,
            benchReps: 8,
            e1rm: 69.7,
            verticalGainM: 45,
            xpAwarded: 100,
          },
        ],
      },
      // Legacy workout on Dec 1 (benchWeightKg/benchReps only, no exercises[])
      "2026-12-01": {
        ...createEmptyDay("2026-12-01"),
        workouts: [
          {
            id: "wo_dec1",
            timeIso: "2026-12-01T11:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 21,
            benchWeightKg: 60,
            benchReps: 8,
            e1rm: 76,
            verticalGainM: 45,
            xpAwarded: 120,
            effort: "solid",
          },
        ],
      },
      // Full structured workout on Dec 4
      "2026-12-04": {
        ...createEmptyDay("2026-12-04"),
        workouts: [
          {
            id: "wo_dec4",
            timeIso: "2026-12-04T11:30:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 15,
            durationMin: 58,
            tonnageKg: 4250,
            effort: "grinder",
            verticalGainM: 45,
            xpAwarded: 140,
            exercises: [
              {
                key: "cg_bench_heavy",
                name: "Flat Barbell Bench Press (Strength)",
                muscleGroup: "Chest",
                sets: [
                  { setNumber: 1, weightKg: 65, reps: 6, restAfterSec: 180 },
                  { setNumber: 2, weightKg: 65, reps: 6, restAfterSec: 180 },
                  { setNumber: 3, weightKg: 65, reps: 5 },
                ],
                bestE1rm: 78,
                tonnageKg: 1105,
              },
              {
                key: "cg_cable_row",
                name: "Seated Cable Row (Neutral, Straps)",
                muscleGroup: "Mid-Back",
                sets: [
                  { setNumber: 1, weightKg: 48, reps: 10 },
                  { setNumber: 2, weightKg: 48, reps: 10 },
                  { setNumber: 3, weightKg: 48, reps: 10 },
                ],
                bestE1rm: 64,
                tonnageKg: 1440,
              },
            ],
          },
        ],
      },
    };

    const benchHistory = extractExerciseHistory(days, "cg_bench_heavy");
    expect(benchHistory).toHaveLength(2);
    expect(benchHistory[0].date).toBe("2026-12-01");
    expect(benchHistory[0].topWeightKg).toBe(60);
    expect(benchHistory[0].topReps).toBe(8);
    expect(benchHistory[0].bestE1rm).toBe(76);
    expect(benchHistory[0].topSetLabel).toBe("60 kg x 8");
    expect(benchHistory[1].date).toBe("2026-12-04");
    expect(benchHistory[1].bestE1rm).toBe(78);
    expect(benchHistory[1].totalSets).toBe(3);
    expect(benchHistory[1].tonnageKg).toBe(1105);
    expect(benchHistory[1].effort).toBe("grinder");

    const tracked = listTrackedExercises(days);
    expect(tracked[0].key).toBe("cg_bench_heavy");
    expect(tracked[0].sessions).toBe(2);
    expect(tracked[0].bestE1rm).toBe(78);
    expect(tracked[0].latestDate).toBe("2026-12-04");
    expect(tracked[1].key).toBe("cg_cable_row");
    expect(tracked[1].sessions).toBe(1);
  });

  it("computes Mon-Sun weekly muscle volume with fractional secondary credits and lagging buckets", () => {
    // Wednesday Dec 9, 2026 (Mon=Dec 7 .. Sun=Dec 13)
    const wed = new Date(2026, 11, 9, 14, 0, 0);
    const days: Record<string, DayRecord> = {
      // Previous week Sunday (Dec 6) -> must NOT count toward Dec 7-13 week
      "2026-12-06": {
        ...createEmptyDay("2026-12-06"),
        workouts: [
          {
            id: "wo_prev_wk",
            timeIso: "2026-12-06T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 3,
            verticalGainM: 45,
            xpAwarded: 100,
            exercises: [
              {
                key: "cg_bench_heavy",
                name: "Bench",
                muscleGroup: "Chest",
                sets: [
                  { setNumber: 1, weightKg: 65, reps: 6 },
                  { setNumber: 2, weightKg: 65, reps: 6 },
                  { setNumber: 3, weightKg: 65, reps: 6 },
                ],
                bestE1rm: 78,
                tonnageKg: 1170,
              },
            ],
          },
        ],
      },
      // Current week Mon Dec 7 (Upper A) + Tue Dec 8 (Lower A) + Wed Dec 9 (Upper B)
      "2026-12-07": {
        ...createEmptyDay("2026-12-07"),
        workouts: [
          {
            id: "wo_u_a",
            timeIso: "2026-12-07T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 12,
            verticalGainM: 45,
            xpAwarded: 100,
            exercises: [
              {
                key: "cg_bench_heavy",
                name: "Flat Bench",
                muscleGroup: "Chest",
                sets: [
                  { setNumber: 1, weightKg: 65, reps: 6 },
                  { setNumber: 2, weightKg: 65, reps: 6 },
                  { setNumber: 3, weightKg: 65, reps: 6 },
                ],
                bestE1rm: 78,
                tonnageKg: 1170,
              },
              {
                key: "cg_inc_db",
                name: "Incline DB",
                muscleGroup: "Upper Chest",
                sets: [
                  { setNumber: 1, weightKg: 20, reps: 10 },
                  { setNumber: 2, weightKg: 20, reps: 10 },
                  { setNumber: 3, weightKg: 20, reps: 10 },
                ],
                bestE1rm: 26.7,
                tonnageKg: 600,
              },
              {
                key: "cg_lat_pd_close",
                name: "Close-Grip Lat PD",
                muscleGroup: "Lats + Biceps",
                sets: [
                  { setNumber: 1, weightKg: 48, reps: 10 },
                  { setNumber: 2, weightKg: 48, reps: 10 },
                  { setNumber: 3, weightKg: 48, reps: 10 },
                ],
                bestE1rm: 64,
                tonnageKg: 1440,
              },
              {
                key: "cg_bench_dips",
                name: "Bench Dips",
                muscleGroup: "Triceps + Lower Chest",
                sets: [
                  { setNumber: 1, weightKg: 0, reps: 12 },
                  { setNumber: 2, weightKg: 0, reps: 12 },
                ],
                bestE1rm: 12,
                tonnageKg: 0,
              },
            ],
          },
        ],
      },
      "2026-12-08": {
        ...createEmptyDay("2026-12-08"),
        workouts: [
          {
            id: "wo_l_a",
            timeIso: "2026-12-08T10:00:00+05:30",
            split: "lower_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 9,
            verticalGainM: 45,
            xpAwarded: 100,
            exercises: [
              {
                key: "cg_goblet_squat",
                name: "Goblet Squat",
                muscleGroup: "Quads + Adductors + Core",
                sets: [
                  { setNumber: 1, weightKg: 22.5, reps: 12 },
                  { setNumber: 2, weightKg: 22.5, reps: 12 },
                  { setNumber: 3, weightKg: 22.5, reps: 12 },
                ],
                bestE1rm: 31.5,
                tonnageKg: 810,
              },
              {
                key: "cg_leg_press",
                name: "Leg Press",
                muscleGroup: "Quads + Glutes",
                sets: [
                  { setNumber: 1, weightKg: 96, reps: 10 },
                  { setNumber: 2, weightKg: 96, reps: 10 },
                  { setNumber: 3, weightKg: 96, reps: 10 },
                ],
                bestE1rm: 128,
                tonnageKg: 2880,
              },
              {
                key: "cg_stepup",
                name: "Controlled Step-Up",
                muscleGroup: "Quads + Knee Health",
                sets: [
                  { setNumber: 1, weightKg: 10, reps: 12 },
                  { setNumber: 2, weightKg: 10, reps: 12 },
                ],
                bestE1rm: 14,
                tonnageKg: 240,
              },
            ],
          },
        ],
      },
      "2026-12-09": {
        ...createEmptyDay("2026-12-09"),
        workouts: [
          {
            id: "wo_u_b",
            timeIso: "2026-12-09T10:00:00+05:30",
            split: "upper_b",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 3,
            verticalGainM: 45,
            xpAwarded: 100,
            exercises: [
              {
                key: "cg_pushups_deficit",
                name: "Deficit Push-Ups",
                muscleGroup: "Chest + Core Bracing",
                sets: [
                  { setNumber: 1, weightKg: 0, reps: 12 },
                  { setNumber: 2, weightKg: 0, reps: 12 },
                  { setNumber: 3, weightKg: 0, reps: 12 },
                ],
                bestE1rm: 12,
                tonnageKg: 0,
              },
            ],
          },
        ],
      },
    };

    const vol = computeWeeklyMuscleVolume(days, wed);
    expect(vol.weekStart).toBe("2026-12-07");
    expect(vol.weekEnd).toBe("2026-12-13");
    const byMuscle = Object.fromEntries(vol.buckets.map((b) => [b.muscle, b]));

    // Chest: 3 (Flat Bench) + 3 (Incline DB) + 1 (0.5x of 2 Bench Dips) + 3 (Deficit Push-Ups) = 10 -> optimal (8-14)
    expect(byMuscle.Chest.sets).toBe(10);
    expect(byMuscle.Chest.status).toBe("optimal");
    // Back: 3 (Lats + Biceps) -> under (8-14)
    expect(byMuscle.Back.sets).toBe(3);
    expect(byMuscle.Back.status).toBe("under");
    // Biceps: 1.5 (0.5x of 3 Lats + Biceps) -> under (6-12)
    expect(byMuscle.Biceps.sets).toBe(1.5);
    expect(byMuscle.Biceps.targetMin).toBe(6);
    expect(byMuscle.Biceps.targetMax).toBe(12);
    // Quads: 3 (Goblet) + 3 (Leg Press) + 2 (Quads + Knee Health) = 8 -> optimal (8-14)
    expect(byMuscle.Quads.sets).toBe(8);
    expect(byMuscle.Quads.status).toBe("optimal");
    // Glutes: 1.5 (0.5x of 3 Leg Press)
    expect(byMuscle.Glutes.sets).toBe(1.5);
    expect(vol.laggingMuscles).toContain("Back");
    expect(vol.laggingMuscles).not.toContain("Chest");
    expect(vol.laggingMuscles).not.toContain("Quads");
  });

  it("computes 14-day adherence clamped at EPOCH_START_DATE and builds zero-bloat AI Coach Brief", () => {
    const dec3 = new Date(2026, 11, 3, 18, 0, 0);
    const baseState = useMonarchStore.getState();
    const days: Record<string, DayRecord> = {
      "2026-11-30": {
        ...createEmptyDay("2026-11-30"),
        scaleWeightKg: 114.8,
        bodyFatPct: 31.2,
        samsungSteps: 10500,
        sleepHours: 7.0,
        dinnerSkipped: true,
        foods: [
          { id: "f1", timeIso: "2026-11-30T14:00:00+05:30", label: "Chicken Bowl", kcal: 1650, proteinG: 165, carbsG: 90, fatG: 50, multiplier: 1 },
        ],
        readingLogs: [
          { id: "r1", timeIso: "2026-11-30T22:00:00+05:30", bookId: "b1", bookTitle: "Test", fromPage: 0, toPage: 8, pagesDelta: 8 },
        ],
        workouts: [
          {
            id: "w1",
            timeIso: "2026-11-30T11:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            durationMin: 60,
            tonnageKg: 3500,
            effort: "solid",
            verticalGainM: 45,
            xpAwarded: 120,
            exercises: [
              {
                key: "cg_bench_heavy",
                name: "Flat Barbell Bench Press (Strength)",
                muscleGroup: "Chest",
                sets: [{ setNumber: 1, weightKg: 60, reps: 8 }],
                bestE1rm: 76,
                tonnageKg: 480,
              },
            ],
          },
        ],
      },
      "2026-12-01": {
        ...createEmptyDay("2026-12-01"),
        scaleWeightKg: 113.3,
        samsungSteps: 6420,
        sleepHours: 6.5,
        dinnerSkipped: false,
        foods: [
          { id: "f2", timeIso: "2026-12-01T19:00:00+05:30", label: "BBQ Nation", kcal: 2200, proteinG: 180, carbsG: 120, fatG: 80, multiplier: 1 },
        ],
      },
      "2026-12-02": {
        ...createEmptyDay("2026-12-02"),
        scaleWeightKg: 113.8,
        samsungSteps: 7200,
        sleepHours: 7.5,
        dinnerSkipped: true,
        movements: [
          { id: "m1", timeIso: "2026-12-02T20:00:00+05:30", kind: "badminton_1h", label: "1h Badminton", verticalGainM: 65, grantsFlex: true, xpAwarded: 45 },
        ],
        foods: [
          { id: "f3", timeIso: "2026-12-02T14:00:00+05:30", label: "OMAD", kcal: 1750, proteinG: 155, carbsG: 85, fatG: 55, multiplier: 1 },
        ],
        readingLogs: [
          { id: "r2", timeIso: "2026-12-02T22:00:00+05:30", bookId: "b1", bookTitle: "Test", fromPage: 8, toPage: 15, pagesDelta: 7 },
        ],
      },
      "2026-12-03": {
        ...createEmptyDay("2026-12-03"),
        scaleWeightKg: 113.0,
        samsungSteps: 9000,
        sleepHours: 7.0,
        dinnerSkipped: true,
        foods: [
          { id: "f4", timeIso: "2026-12-03T14:00:00+05:30", label: "Hebe's", kcal: 1600, proteinG: 170, carbsG: 70, fatG: 45, multiplier: 1 },
        ],
      },
    };

    // Clamped to Nov 30 .. Dec 3 = 4 days
    const adh = compute14DayAdherence(days, 1800, 165, 12000, dec3);
    expect(adh.windowDays).toBe(4);
    expect(adh.workoutsCount).toBe(1);
    expect(adh.proteinHitDays).toBe(4); // 165, 180, 155, 170 all >= 150 floor
    expect(adh.proteinHitRatePct).toBe(100);
    expect(adh.omadSealedDays).toBe(2);
    expect(adh.omadSealRatePct).toBe(50);
    expect(adh.avgKcalLogged).toBe(1800);
    expect(adh.avgRawSteps).toBe(8280);
    expect(adh.avgEffectiveSteps).toBe(9780); // +6000 badminton across 4 days = +1500/day
    expect(adh.avgSleepHours).toBe(7);
    expect(adh.readingHitDays).toBe(2);

    const testState = {
      ...baseState,
      legacyXp: 0,
      earnedXp: 650,
      rawWeight: 113.0,
      weightEma: 114.2,
      bodyFatPct: 31.2,
      kcalTarget: 1800,
      proteinTargetG: 165,
      stepTarget: 12000,
      days,
    };

    const brief = buildAiCoachBrief(testState, "2026-12-03");
    expect(brief).toContain("# MONARCH AI COACH BRIEF (2026-12-03)");
    expect(brief).toContain("Adaptive TDEE Verdict");
    expect(brief).toContain("BF: 31.2%");
    expect(brief).toContain("Weekly Muscle Volume");
    expect(brief).toContain("Flat Barbell Bench Press (Strength): 60 kg x 8");
    expect(brief).toContain("Data Quality Flags");
    expect(brief).toContain("Iron Trials & Top Stall Watch");
    expect(brief).toContain('"omadSealedDays":2');
    // Guardrail: zero Unicode em-dashes or arrows
    expect(brief).not.toMatch(/[\u2014\u2192\u2190]/);

    // Trailing JSON digest must parse cleanly
    const jsonMatch = brief.match(/```json\n([\s\S]*?)\n```/);
    expect(jsonMatch).toBeTruthy();
    const parsed = JSON.parse(jsonMatch![1]);
    expect(parsed.date).toBe("2026-12-03");
    expect(parsed.adherence14d.windowDays).toBe(4);
    expect(parsed.weight.bodyFatPct).toBe(31.2);
  });
});

describe("Monarch v2.8 Gamification Engine", () => {
  it("triggers Penalty Quest only when Igris Shield was already burned earlier in the week and restores streak on clear", () => {
    const dec5 = new Date(2026, 11, 5, 9, 0, 0); // 2026-12-05
    const daysNoPriorMiss: Record<string, DayRecord> = {
      "2026-12-02": { ...createEmptyDay("2026-12-02"), survivalFloorCleared: true },
      "2026-12-03": { ...createEmptyDay("2026-12-03"), survivalFloorCleared: true },
      // 2026-12-04 missed -> covered by Igris Shield
    };
    const igrisCovered = computePenaltyQuestStatus(daysNoPriorMiss, dec5);
    expect(igrisCovered.active).toBe(false);
    expect(igrisCovered.missedDateKey).toBeNull();

    // Now Dec 2 was ALSO missed (burned Igris Shield between Dec 1 and Dec 3), and Dec 4 was missed
    const daysBurnedIgris: Record<string, DayRecord> = {
      "2026-11-30": { ...createEmptyDay("2026-11-30"), survivalFloorCleared: true },
      "2026-12-01": { ...createEmptyDay("2026-12-01"), survivalFloorCleared: true },
      // 2026-12-02 missed (Igris Shield spent here)
      "2026-12-03": { ...createEmptyDay("2026-12-03"), survivalFloorCleared: true },
      // 2026-12-04 missed (Penalty Quest required on Dec 5)
    };
    const penaltyBefore = computePenaltyQuestStatus(daysBurnedIgris, dec5);
    expect(penaltyBefore.active).toBe(true);
    expect(penaltyBefore.clearedToday).toBe(false);
    expect(penaltyBefore.missedDateKey).toBe("2026-12-04");

    // Before clearing Penalty Quest, streak is broken at Dec 2 (only Dec 3 counts = 1)
    const streakBefore = computeStreakAndCombo(daysBurnedIgris, dec5);
    expect(streakBefore.activeStreak).toBe(1);

    // Run store action clearPenaltyQuest with fake timer pinned to 2026-12-05
    vi.useFakeTimers();
    try {
      vi.setSystemTime(dec5);
      const prev = useMonarchStore.getState();
      useMonarchStore.setState({
        ...prev,
        earnedXp: 0,
        days: daysBurnedIgris,
      });

      const res = useMonarchStore.getState().clearPenaltyQuest("walk_10m");
      expect(res.alreadyCleared).toBe(false);
      expect(res.xpAwarded).toBe(40); // 40 * 1.0x combo

      const afterState = useMonarchStore.getState();
      expect(afterState.days["2026-12-05"]?.penaltyQuestCleared).toBe(true);
      expect(afterState.days["2026-12-05"]?.penaltyQuestChoice).toBe("walk_10m");
      expect(afterState.days["2026-12-05"]?.movements).toHaveLength(1);

      const penaltyAfter = computePenaltyQuestStatus(afterState.days, dec5);
      expect(penaltyAfter.active).toBe(false);
      expect(penaltyAfter.clearedToday).toBe(true);
      expect(penaltyAfter.missedDateKey).toBe("2026-12-04");

      // Streak restored across Dec 5 (today) + Dec 3 + Dec 1 + Nov 30 = 4 (with Dec 4 bridged by Penalty Quest & Dec 2 by Igris)
      const streakAfter = computeStreakAndCombo(afterState.days, dec5);
      expect(streakAfter.activeStreak).toBe(4);
      expect(streakAfter.igrisShieldedThisWeek).toBe(true);

      // Idempotent on repeat clear
      const repeat = useMonarchStore.getState().clearPenaltyQuest("pushups_20");
      expect(repeat.alreadyCleared).toBe(true);
      expect(repeat.xpAwarded).toBe(0);

      // Verify hydration_4l and pushups_20 choices on separate days
      vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 0));
      useMonarchStore.getState().clearPenaltyQuest("hydration_4l");
      const dec6 = useMonarchStore.getState().days["2026-12-06"];
      expect(dec6?.waterLiters).toBe(4);
      expect(dec6?.waterDone).toBe(true);
      expect(isRealActivityDay(dec6)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("allocates and resets level-up stat points into computeMonarchStats", () => {
    const prev = useMonarchStore.getState();
    // 410 XP -> Level 3 (150 + 255 = 405 XP) -> 3 * 3 = 9 distributable stat points
    useMonarchStore.setState({
      ...prev,
      legacyXp: 0,
      earnedXp: 410,
      statAllocations: {},
      days: {},
    });

    const baseAvailable = getAvailableStatPoints(useMonarchStore.getState());
    expect(baseAvailable).toBe(9);
    const baseStats = computeMonarchStats(useMonarchStore.getState());

    const alloc1 = useMonarchStore.getState().allocateStatPoint("STR");
    const alloc2 = useMonarchStore.getState().allocateStatPoint("STR");
    const alloc3 = useMonarchStore.getState().allocateStatPoint("VIT");
    expect(alloc1).toEqual({ ok: true, remaining: 8 });
    expect(alloc2).toEqual({ ok: true, remaining: 7 });
    expect(alloc3).toEqual({ ok: true, remaining: 6 });

    const boostedStats = computeMonarchStats(useMonarchStore.getState());
    expect(boostedStats.STR).toBe(baseStats.STR + 2);
    expect(boostedStats.VIT).toBe(baseStats.VIT + 1);
    expect(getAvailableStatPoints(useMonarchStore.getState())).toBe(6);

    // Exhaust remaining 6 points and ensure extra allocation is blocked
    for (let i = 0; i < 6; i++) {
      expect(useMonarchStore.getState().allocateStatPoint("DSC").ok).toBe(true);
    }
    expect(useMonarchStore.getState().allocateStatPoint("DSC")).toEqual({
      ok: false,
      remaining: 0,
    });

    useMonarchStore.getState().resetStatAllocations();
    expect(getAvailableStatPoints(useMonarchStore.getState())).toBe(9);
    expect(computeMonarchStats(useMonarchStore.getState()).STR).toBe(baseStats.STR);
  });

  it("evaluates and claims boss-linked shadow extractions idempotently", () => {
    expect(SHADOW_EXTRACTION_RULES.map((r) => r.id)).toEqual([
      "iron",
      "greed",
      "kaisel",
      "vulcan",
      "bellion",
    ]);

    const prev = useMonarchStore.getState();
    useMonarchStore.setState({
      ...prev,
      legacyXp: 0,
      earnedXp: 0,
      legacyWorkouts: 0,
      weightEma: 114.8,
      lateNightsSaved: 2,
      benchBest: { weightKg: 50, reps: 15, e1rm: 75 },
      exerciseLogs: {},
      days: {},
      extractedShadowIds: ["igris"],
    });

    const initialEval = evaluateShadowExtractions(useMonarchStore.getState());
    expect(initialEval.extractedIds).toEqual(["igris"]);
    expect(initialEval.newlyUnlocked).toEqual([]);

    // Unlock Iron (weightEma <= 110), Greed (lateNightsSaved >= 7), Kaisel (8+ cardio/sport sessions), Vulcan (bench >= 80)
    const cardioDays: Record<string, DayRecord> = {};
    for (let i = 0; i < 8; i++) {
      const dt = `2026-12-${String(10 + i).padStart(2, "0")}`;
      cardioDays[dt] = {
        ...createEmptyDay(dt),
        movements: [
          {
            id: `mv_c_${i}`,
            timeIso: `${dt}T19:00:00+05:30`,
            kind: "badminton_1h",
            label: "1h Badminton",
            grantsFlex: true,
            xpAwarded: 45,
          },
        ],
      };
    }

    useMonarchStore.setState({
      weightEma: 109.8,
      lateNightsSaved: 7,
      days: cardioDays,
      benchBest: { weightKg: 70, reps: 6, e1rm: 84 },
    });

    const pendingEval = evaluateShadowExtractions(useMonarchStore.getState());
    expect(pendingEval.newlyUnlocked.map((s) => s.id)).toEqual([
      "iron",
      "greed",
      "kaisel",
      "vulcan",
    ]);

    const claimedFirst = useMonarchStore.getState().claimShadowExtractions();
    expect(claimedFirst.map((s) => s.id)).toEqual(["iron", "greed", "kaisel", "vulcan"]);
    expect(useMonarchStore.getState().extractedShadowIds).toEqual([
      "igris",
      "iron",
      "greed",
      "kaisel",
      "vulcan",
    ]);

    // Idempotent second claim
    expect(useMonarchStore.getState().claimShadowExtractions()).toEqual([]);

    // Unlock Bellion at < 100 kg
    useMonarchStore.setState({ weightEma: 99.5 });
    const bellionClaim = useMonarchStore.getState().claimShadowExtractions();
    expect(bellionClaim.map((s) => s.id)).toEqual(["bellion"]);
    expect(useMonarchStore.getState().claimShadowExtractions()).toEqual([]);
  });

  it("extracts shadows atomically under synchronous store subscribers and dismisses/clears ariseQueue cleanly", () => {
    useMonarchStore.setState({
      hasHydrated: true,
      extractedShadowIds: ["igris"],
      ariseQueue: [],
      legacyWorkouts: 10,
      lateNightsSaved: 0,
      weightEma: 112,
      benchBest: { weightKg: 50, reps: 10, e1rm: 67 },
    });

    // Mirror SystemFxOverlay synchronous subscriber that claims newly unlocked shadows on any store update
    let subscriberCalls = 0;
    const unsub = useMonarchStore.subscribe((state) => {
      subscriberCalls += 1;
      const evaluation = evaluateShadowExtractions(state);
      if (evaluation.newlyUnlocked.length > 0) {
        useMonarchStore.getState().claimShadowExtractions();
      }
    });

    try {
      // Trigger extraction (10+ workouts -> iron) while subscriber is active; must not recurse or duplicate
      useMonarchStore.setState({ lateNightsSaved: 1 });

      const after = useMonarchStore.getState();
      expect(subscriberCalls).toBeLessThan(10);
      expect(after.extractedShadowIds).toContain("iron");
      expect(after.ariseQueue?.filter((item) => item.id === "iron")).toHaveLength(1);

      // enqueueArise deduplicates repeated shadow IDs
      after.enqueueArise({
        id: "iron",
        name: "IRON",
        title: "2nd Shadow · Ironclad Shield",
        subtitle: "Duplicate push should be ignored",
      });
      expect(useMonarchStore.getState().ariseQueue?.filter((item) => item.id === "iron")).toHaveLength(1);

      // dismissAriseById removes all matching entries atomically without re-triggering extraction
      useMonarchStore.setState({
        ariseQueue: [
          { id: "iron", name: "IRON", title: "2nd Shadow", subtitle: "dup 1" },
          { id: "iron", name: "IRON", title: "2nd Shadow", subtitle: "dup 2" },
          { id: "greed", name: "GREED", title: "3rd Shadow", subtitle: "next" },
        ],
      });
      useMonarchStore.getState().dismissAriseById("iron");
      expect(useMonarchStore.getState().ariseQueue?.map((item) => item.id)).toEqual(["greed"]);

      // clearAriseQueue empties the persisted queue atomically
      useMonarchStore.getState().clearAriseQueue();
      expect(useMonarchStore.getState().ariseQueue).toEqual([]);
    } finally {
      unsub();
    }
  });

  it("computes Weekly Sovereign Debrief metrics, banner prompt windows, and dismissal", () => {
    const prev = useMonarchStore.getState();
    const days: Record<string, DayRecord> = {
      // Prior week (2026-11-30..2026-12-06)
      "2026-11-30": {
        ...createEmptyDay("2026-11-30"),
        scaleWeightKg: 114.8,
        workouts: [
          {
            id: "w_prev",
            timeIso: "2026-11-30T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 12,
            verticalGainM: 45,
            xpAwarded: 100,
            tonnageKg: 3000,
          },
        ],
      },
      // Target week (2026-12-07..2026-12-13)
      "2026-12-07": {
        ...createEmptyDay("2026-12-07"),
        scaleWeightKg: 113.4,
        dinnerSkipped: true,
        foods: [
          {
            id: "f1",
            timeIso: "2026-12-07T14:00:00+05:30",
            label: "OMAD Plate 1",
            kcal: 1700,
            proteinG: 165,
            multiplier: 1,
          },
        ],
        readingLogs: [
          {
            id: "r1",
            timeIso: "2026-12-07T22:00:00+05:30",
            bookId: "b1",
            bookTitle: "Book",
            fromPage: 0,
            toPage: 12,
            pagesDelta: 12,
          },
        ],
        workouts: [
          {
            id: "w_cur1",
            timeIso: "2026-12-07T10:00:00+05:30",
            split: "ul_combo_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 21,
            verticalGainM: 75,
            xpAwarded: 150,
            tonnageKg: 4200,
            prsHit: 2,
          },
        ],
      },
      "2026-12-09": {
        ...createEmptyDay("2026-12-09"),
        scaleWeightKg: 112.6,
        dinnerSkipped: true,
        foods: [
          {
            id: "f2",
            timeIso: "2026-12-09T14:00:00+05:30",
            label: "OMAD Plate 2",
            kcal: 1900,
            proteinG: 175,
            multiplier: 1,
          },
        ],
        movements: [
          {
            id: "m1",
            timeIso: "2026-12-09T19:00:00+05:30",
            kind: "pack_incline",
            label: "45m Loaded Pack Incline",
            verticalGainM: 110,
            grantsFlex: true,
            xpAwarded: 55,
          },
        ],
        workouts: [
          {
            id: "w_cur2",
            timeIso: "2026-12-09T10:00:00+05:30",
            split: "upper_b",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 14,
            verticalGainM: 45,
            xpAwarded: 100,
            tonnageKg: 1500,
          },
        ],
      },
    };

    const state = {
      ...prev,
      lastDebriefWeekKey: undefined,
      days,
    };

    // Wednesday afternoon: banner should NOT prompt
    const wedAfternoon = new Date(2026, 11, 9, 15, 0, 0);
    const midWeekDebrief = computeWeeklyDebrief(state, wedAfternoon);
    expect(midWeekDebrief.shouldPromptBanner).toBe(false);

    // Sunday 19:00: banner SHOULD prompt for 2026-12-07..2026-12-13
    const sunEvening = new Date(2026, 11, 13, 19, 0, 0);
    const sunDebrief = computeWeeklyDebrief(state, sunEvening);
    expect(sunDebrief.weekKey).toBe("2026-12-07");
    expect(sunDebrief.weekStart).toBe("2026-12-07");
    expect(sunDebrief.weekEnd).toBe("2026-12-13");
    expect(sunDebrief.coreGatesCleared).toBe(3); // ul_combo_a (upper_a + lower_a) + upper_b
    expect(sunDebrief.totalWorkouts).toBe(2);
    expect(sunDebrief.totalTonnageKg).toBe(5700);
    expect(sunDebrief.prevWeekTonnageKg).toBe(3000);
    expect(sunDebrief.tonnageDeltaKg).toBe(2700);
    expect(sunDebrief.prsThisWeek).toBe(2);
    expect(sunDebrief.avgKcal7d).toBe(1800);
    expect(sunDebrief.avgProtein7d).toBe(170);
    expect(sunDebrief.omadSeals7d).toBe(2);
    expect(sunDebrief.swiggySavedRs).toBe(900);
    expect(sunDebrief.zone2Min7d).toBe(45);
    expect(sunDebrief.zone2TargetMin).toBe(150);
    expect(sunDebrief.readingPages7d).toBe(12);
    expect(sunDebrief.weightDelta7dKg).toBeLessThan(0);
    expect(sunDebrief.shouldPromptBanner).toBe(true);

    // Monday 10:00 next morning also carries over prompt for 2026-12-07
    const monMorning = new Date(2026, 11, 14, 10, 0, 0);
    const monDebrief = computeWeeklyDebrief(state, monMorning);
    expect(monDebrief.weekKey).toBe("2026-12-07");
    expect(monDebrief.shouldPromptBanner).toBe(true);

    // Dismissing weekKey suppresses both Sun evening and Mon morning prompts
    useMonarchStore.setState({ ...state });
    useMonarchStore.getState().dismissWeeklyDebrief("2026-12-07");
    expect(computeWeeklyDebrief(useMonarchStore.getState(), sunEvening).shouldPromptBanner).toBe(
      false
    );
    expect(computeWeeklyDebrief(useMonarchStore.getState(), monMorning).shouldPromptBanner).toBe(
      false
    );
  });
});

describe("Monarch v2.9 Polish Engine", () => {
  it("cascades Set 1 weight to unchecked Sets 2..N while preserving already-checked sets", () => {
    const todayKey = getTodayKey();
    const prev = useMonarchStore.getState();
    useMonarchStore.setState({
      ...prev,
      activeSession: {
        date: todayKey,
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        completedSets: {
          cg_bench_heavy: [false, true, false], // Set 2 already checked
        },
        setLogs: {
          cg_bench_heavy: [
            { weightKg: 60, reps: 8, done: false },
            { weightKg: 60, reps: 8, done: true },
            { weightKg: 60, reps: 6, done: false },
          ],
        },
        benchWeight: 60,
        benchReps: 8,
        lastSetAtMs: null,
      },
    });

    // Change Set 1 weight to 65 with cascadeUnchecked: true
    useMonarchStore
      .getState()
      .setActiveSetLog("cg_bench_heavy", 0, 3, 65, 8, {
        exId: "cg_bench_heavy",
        cascadeUnchecked: true,
      });

    const logs = useMonarchStore.getState().activeSession?.setLogs?.cg_bench_heavy;
    expect(logs).toHaveLength(3);
    expect(logs?.[0].weightKg).toBe(65);
    expect(logs?.[1].weightKg).toBe(60); // Set 2 was checked -> preserved!
    expect(logs?.[2].weightKg).toBe(65); // Set 3 was unchecked -> cascaded!
    expect(logs?.[2].reps).toBe(6); // Existing Set 3 reps preserved
  });

  it("persists and clears per-exercise notes via setExerciseNote and JSON export/import", () => {
    const prev = useMonarchStore.getState();
    useMonarchStore.setState({ ...prev, exerciseNotes: {} });

    useMonarchStore.getState().setExerciseNote("cg_bench_heavy", "  left shoulder tight  ");
    expect(useMonarchStore.getState().exerciseNotes?.cg_bench_heavy).toBe("left shoulder tight");

    // Roundtrip export/import preserves exerciseNotes
    const raw = useMonarchStore.getState().exportJson();
    useMonarchStore.setState({ exerciseNotes: {} });
    const imported = useMonarchStore.getState().importJson(raw);
    expect(imported.ok).toBe(true);
    expect(useMonarchStore.getState().exerciseNotes?.cg_bench_heavy).toBe("left shoulder tight");

    // Clearing with whitespace deletes the key
    useMonarchStore.getState().setExerciseNote("cg_bench_heavy", "   ");
    expect(useMonarchStore.getState().exerciseNotes?.cg_bench_heavy).toBeUndefined();
    expect("cg_bench_heavy" in (useMonarchStore.getState().exerciseNotes ?? {})).toBe(false);
  });

  it("validates logWaistCm (50..180 or null) and computes waist trend cleanly", () => {
    const prev = useMonarchStore.getState();
    useMonarchStore.setState({
      ...prev,
      latestWaistCm: null,
      days: {},
      pendingSyncDates: [],
    });

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 10, 0, 0));

      // Reject out-of-bounds
      const badLow = useMonarchStore.getState().logWaistCm(42, "2026-12-01");
      const badHigh = useMonarchStore.getState().logWaistCm(195, "2026-12-01");
      expect(badLow.ok).toBe(false);
      expect(badHigh.ok).toBe(false);

      // Valid logs across two dates
      const r1 = useMonarchStore.getState().logWaistCm(104.5, "2026-12-01");
      expect(r1.ok).toBe(true);
      expect(r1.waistCm).toBe(104.5);
      expect(useMonarchStore.getState().latestWaistCm).toBe(104.5);

      const t1 = computeWaistTrend(useMonarchStore.getState().days);
      expect(t1).toEqual({
        latestCm: 104.5,
        firstCm: 104.5,
        deltaCm: null,
        count: 1,
        latestDate: "2026-12-01",
      });

      const r2 = useMonarchStore.getState().logWaistCm(102.5, "2026-12-15");
      expect(r2.ok).toBe(true);
      expect(useMonarchStore.getState().latestWaistCm).toBe(102.5);

      const t2 = computeWaistTrend(useMonarchStore.getState().days);
      expect(t2).toEqual({
        latestCm: 102.5,
        firstCm: 104.5,
        deltaCm: -2.0,
        count: 2,
        latestDate: "2026-12-15",
      });

      // Clearing latest entry falls back to previous valid entry
      const cleared = useMonarchStore.getState().logWaistCm(null, "2026-12-15");
      expect(cleared.ok).toBe(true);
      expect(cleared.latestWaistCm).toBe(104.5);
      expect(useMonarchStore.getState().days["2026-12-15"]?.waistCm).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("adjusts active exercise sets clamped to [1, 6] and resizes setLogs and completedSets", () => {
    const todayKey = getTodayKey();
    const prev = useMonarchStore.getState();
    useMonarchStore.setState({
      ...prev,
      activeSession: {
        date: todayKey,
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        completedSets: {
          cg_bench_heavy: [true, false, false],
        },
        setLogs: {
          cg_bench_heavy: [
            { weightKg: 65, reps: 6, done: false },
            { weightKg: 65, reps: 6, done: false },
            { weightKg: 62.5, reps: 8, done: false },
          ],
        },
        benchWeight: 65,
        benchReps: 6,
        lastSetAtMs: null,
      },
    });

    // +1 -> 4 sets (copies last set load 62.5x8)
    useMonarchStore
      .getState()
      .adjustActiveExerciseSets("cg_bench_heavy", "cg_bench_heavy", 3, 1, 60, 8);
    let sess = useMonarchStore.getState().activeSession!;
    expect(sess.extraSetsByEx?.cg_bench_heavy).toBe(1);
    expect(sess.setLogs?.cg_bench_heavy).toHaveLength(4);
    expect(sess.setLogs?.cg_bench_heavy?.[3]).toEqual({ weightKg: 62.5, reps: 8, done: false });
    expect(sess.completedSets.cg_bench_heavy).toEqual([true, false, false, false]);

    // +10 -> clamped at 6 sets (extraSetsByEx = +3)
    useMonarchStore
      .getState()
      .adjustActiveExerciseSets("cg_bench_heavy", "cg_bench_heavy", 3, 10, 60, 8);
    sess = useMonarchStore.getState().activeSession!;
    expect(sess.extraSetsByEx?.cg_bench_heavy).toBe(3);
    expect(sess.setLogs?.cg_bench_heavy).toHaveLength(6);
    expect(sess.completedSets.cg_bench_heavy).toHaveLength(6);

    // -10 -> clamped at 1 set (extraSetsByEx = -2)
    useMonarchStore
      .getState()
      .adjustActiveExerciseSets("cg_bench_heavy", "cg_bench_heavy", 3, -10, 60, 8);
    sess = useMonarchStore.getState().activeSession!;
    expect(sess.extraSetsByEx?.cg_bench_heavy).toBe(-2);
    expect(sess.setLogs?.cg_bench_heavy).toHaveLength(1);
    expect(sess.completedSets.cg_bench_heavy).toEqual([true]);
  });

  it("adds bonus exercises, tracks rest timer on set completion, and archives completed sets into WorkoutLogSummary.exercises[]", () => {
    const todayKey = getTodayKey();
    const prev = useMonarchStore.getState();
    useMonarchStore.setState({
      ...prev,
      earnedXp: 0,
      activeSession: null,
      days: { [todayKey]: createEmptyDay(todayKey) },
    });

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 10, 0, 0));
      const tKey = getTodayKey();

      const bonusId = useMonarchStore.getState().addBonusExercise({
        name: "Cable Lateral Raise",
        muscleGroup: "Shoulders",
        sets: 3,
        weightKg: 10,
        reps: 15,
      });

      const removableId = useMonarchStore.getState().addBonusExercise({
        name: "Temp Curl",
        muscleGroup: "Arms",
        sets: 2,
        weightKg: 12.5,
        reps: 10,
      });
      useMonarchStore.getState().removeBonusExercise(removableId);
      expect(useMonarchStore.getState().activeSession?.bonusExercises).toHaveLength(1);

      // Complete Set 1 at t=0
      const res1 = useMonarchStore
        .getState()
        .updateBonusExerciseSet(bonusId, 0, { done: true });
      expect(res1.turnedOn).toBe(true);
      expect(useMonarchStore.getState().activeSession?.lastSetAtMs).not.toBeNull();

      // Advance 75s, edit weight & complete Set 2 -> records 75s rest
      vi.advanceTimersByTime(75_000);
      useMonarchStore
        .getState()
        .updateBonusExerciseSet(bonusId, 1, { weightKg: 12.5, reps: 12, done: true });

      const sess = useMonarchStore.getState().activeSession!;
      expect(sess.restDurationsSec).toEqual([75]);
      expect(sess.restAfterSetSec?.[bonusId]?.[0]).toBe(75);

      // Finish workout directly via completeGateWorkout -> completed bonus sets archive cleanly (Set 3 unchecked skipped)
      useMonarchStore.getState().completeGateWorkout({
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        setsCompleted: 2,
      });

      const workouts = useMonarchStore.getState().days[tKey]?.workouts ?? [];
      expect(workouts).toHaveLength(1);
      const archived = workouts[0].exercises ?? [];
      expect(archived).toHaveLength(1);
      expect(archived[0].name).toBe("Cable Lateral Raise");
      expect(archived[0].muscleGroup).toBe("Shoulders");
      expect(archived[0].sets).toEqual([
        { setNumber: 1, weightKg: 10, reps: 15, restAfterSec: 75 },
        { setNumber: 2, weightKg: 12.5, reps: 12 },
      ]);
      expect(archived[0].tonnageKg).toBe(300); // 10*15 + 12.5*12 = 150 + 150
      expect(workouts[0].tonnageKg).toBe(300);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Monarch v3.5 Store Integrity, Streaks, Stat Math & Combat Regressions (B-P3-07)", () => {
  it("keeps Penalty Quest streak bridge alive on day +2 and later without burning Igris Shield", () => {
    const days: Record<string, DayRecord> = {
      "2026-12-01": { ...createEmptyDay("2026-12-01"), survivalFloorCleared: true },
      "2026-12-02": { ...createEmptyDay("2026-12-02"), survivalFloorCleared: true },
      // 2026-12-03: MISSED
      "2026-12-04": { ...createEmptyDay("2026-12-04"), penaltyQuestCleared: true },
      "2026-12-05": { ...createEmptyDay("2026-12-05"), survivalFloorCleared: true },
      "2026-12-06": { ...createEmptyDay("2026-12-06"), survivalFloorCleared: true },
    };

    // On Dec 4 (day 0 of clearing penalty)
    const onPenaltyDay = computeStreakAndCombo(days, new Date(2026, 11, 4, 15, 0, 0));
    expect(onPenaltyDay.activeStreak).toBe(3);
    expect(onPenaltyDay.igrisShieldedThisWeek).toBe(false);

    // On Dec 5 (day +1 after penalty)
    const nextDay = computeStreakAndCombo(days, new Date(2026, 11, 5, 15, 0, 0));
    expect(nextDay.activeStreak).toBe(4);
    expect(nextDay.igrisShieldedThisWeek).toBe(false);

    // On Dec 6 (day +2 after penalty)
    const dayPlus2 = computeStreakAndCombo(days, new Date(2026, 11, 6, 15, 0, 0));
    expect(dayPlus2.activeStreak).toBe(5);
    expect(dayPlus2.igrisShieldedThisWeek).toBe(false);
  });

  it("does not double-count lateNightsSaved + dinnerSkipped for VIT omadSeals", () => {
    const base = useMonarchStore.getState();
    const res = computeMonarchStatBreakdown({
      ...base,
      lateNightsSaved: 5,
      statAllocations: {},
      legacyWorkouts: 0,
      totalPrs: 0,
      weightEma: 114.8,
      books: [],
      bestActiveStreak: 0,
      days: {
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          dinnerSkipped: true,
          foods: [
            {
              id: "fd_vit_1",
              timeIso: "2026-12-01T14:00:00+05:30",
              label: "OMAD",
              kcal: 1550,
              proteinG: 100,
              fatG: 55,
              multiplier: 1,
            },
          ],
        },
        "2026-12-02": {
          ...createEmptyDay("2026-12-02"),
          dinnerSkipped: true,
          foods: [
            {
              id: "fd_vit_2",
              timeIso: "2026-12-02T14:00:00+05:30",
              label: "OMAD",
              kcal: 1550,
              proteinG: 100,
              fatG: 55,
              multiplier: 1,
            },
          ],
        },
        "2026-12-03": { ...createEmptyDay("2026-12-03"), dinnerSkipped: false },
      },
    });
    const omadSource = res.breakdown.VIT.sources.find((s) => s.label === "OMAD Seals");
    expect(omadSource?.value).toBe(1);
    expect(res.totals.VIT).toBe(1);
  });

  it("computes minimum earnedXp floor matching logged activities", () => {
    const days: Record<string, DayRecord> = {
      "2026-12-01": {
        ...createEmptyDay("2026-12-01"),
        workouts: [
          {
            id: "w1",
            timeIso: "2026-12-01T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 15,
            xpAwarded: 120,
          },
        ],
        survivalFloorCleared: true, // ignored since workouts.length > 0
        foods: [
          {
            id: "f1",
            timeIso: "2026-12-01T14:00:00+05:30",
            label: "OMAD",
            kcal: 1500,
            proteinG: 150,
            multiplier: 1,
          },
        ],
        earlySealXpAwarded: true, // +30
        readingFloorXpAwarded: true, // +20
        ritualXpAwarded: { water: true, electrolytes: true, creatine: false }, // +20 (15+5)
      },
      "2026-12-02": {
        ...createEmptyDay("2026-12-02"),
        survivalFloorCleared: true, // +35 since workouts.length === 0
        samsungSteps: 15500, // +30 + 15 = +45
        movements: [
          {
            id: "m1",
            timeIso: "2026-12-02T19:00:00+05:30",
            kind: "badminton_1h",
            label: "1h Badminton",
            grantsFlex: true,
            xpAwarded: 45,
          },
        ],
      },
    };
    // Day 1: 120 + 20 + 30 + 20 + 20 = 210
    // Day 2: 35 + 45 + 30 + 15 = 125
    // Total: 335
    expect(computeMinimumEarnedXpFromDays(days)).toBe(335);
  });

  it("removes a logged workout cleanly via removeWorkoutEntry and clamps earnedXp safely", () => {
    const prev = useMonarchStore.getState();
    const dayKey = "2026-12-05";
    useMonarchStore.setState({
      ...prev,
      earnedXp: 200,
      totalPrs: 2,
      pendingSyncDates: [],
      days: {
        [dayKey]: {
          ...createEmptyDay(dayKey),
          survivalFloorCleared: true,
          workouts: [
            {
              id: "wo_keep",
              timeIso: "2026-12-05T09:00:00+05:30",
              split: "upper_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 12,
              xpAwarded: 100,
              prsHit: 1,
            },
            {
              id: "wo_drop",
              timeIso: "2026-12-05T18:00:00+05:30",
              split: "lower_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 12,
              xpAwarded: 100,
              prsHit: 1,
            },
          ],
        },
      },
    });

    useMonarchStore.getState().removeWorkoutEntry(dayKey, "wo_drop");
    const afterOne = useMonarchStore.getState();
    expect(afterOne.days[dayKey]?.workouts).toHaveLength(1);
    expect(afterOne.days[dayKey]?.workouts[0].id).toBe("wo_keep");
    expect(afterOne.earnedXp).toBe(100);
    expect(afterOne.totalPrs).toBe(1);
    expect(afterOne.pendingSyncDates).toContain(dayKey);

    // Removing the last workout clears survivalFloorCleared so floor XP doesn't linger
    useMonarchStore.getState().removeWorkoutEntry(dayKey, "wo_keep");
    const afterTwo = useMonarchStore.getState();
    expect(afterTwo.days[dayKey]?.workouts).toHaveLength(0);
    expect(afterTwo.days[dayKey]?.survivalFloorCleared).toBe(false);
    expect(afterTwo.earnedXp).toBe(0);
    expect(afterTwo.totalPrs).toBe(0);
  });

  it("handles storage envelopes, midnight active session survival, Set 1 rep cascade, and 1/day non-step boss dmg cap", () => {
    // Storage envelope encode/decode + legacy compatibility
    const encoded = encodeStorageEnvelope('{"earnedXp":500}', 123456);
    expect(decodeStorageEnvelope(encoded)).toEqual({
      savedAtMs: 123456,
      raw: '{"earnedXp":500}',
    });
    expect(decodeStorageEnvelope('{"earnedXp":400}')).toEqual({
      savedAtMs: 0,
      raw: '{"earnedXp":400}',
    });

    // Midnight active session survival (<12h with checked sets survives; >=12h or 0 progress expires)
    const startMs = new Date(2026, 11, 5, 23, 30, 0).getTime();
    const midnightSession: ActiveWorkoutSession = {
      date: "2026-12-05",
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      completedSets: { cg_bench: [true, false, false] },
      benchWeight: 60,
      benchReps: 8,
      startedAtMs: startMs,
      lastSetAtMs: null,
    };
    expect(
      isActiveSessionAliveForDate(midnightSession, "2026-12-06", startMs + 2 * 3600 * 1000)
    ).toBe(true);
    expect(
      isActiveSessionAliveForDate(midnightSession, "2026-12-06", startMs + 13 * 3600 * 1000)
    ).toBe(false);

    // Set 1 rep cascade updates uncustomized unchecked sets even after Set 1 weight edit
    const todayKey = getTodayKey();
    useMonarchStore.setState({
      activeSession: {
        date: todayKey,
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        completedSets: { cg_bench: [false, false, false] },
        setLogs: {
          cg_bench_heavy: [
            { weightKg: 60, reps: 8, done: false },
            { weightKg: 60, reps: 8, done: false },
            { weightKg: 60, reps: 8, done: false },
          ],
        },
        benchWeight: 60,
        benchReps: 8,
        lastSetAtMs: null,
      },
    });
    // Customize Set 3 reps explicitly
    useMonarchStore.getState().setActiveSetLog("cg_bench_heavy", 2, 3, 60, 6);
    // Change Set 1 weight (does not block later rep cascade on Set 2)
    useMonarchStore
      .getState()
      .setActiveSetLog("cg_bench_heavy", 0, 3, 65, 8, {
        exId: "cg_bench",
        cascadeUnchecked: true,
      });
    // Change Set 1 reps from 8 -> 10: Set 2 cascades to 10, Set 3 stays 6!
    useMonarchStore
      .getState()
      .setActiveSetLog("cg_bench_heavy", 0, 3, 65, 10, {
        exId: "cg_bench",
        cascadeUnchecked: true,
      });
    const logs = useMonarchStore.getState().activeSession?.setLogs?.cg_bench_heavy;
    expect(logs?.[0].reps).toBe(10);
    expect(logs?.[1].reps).toBe(10);
    expect(logs?.[2].reps).toBe(6);

    // Boss damage caps non-step quick-movements to max 1 per day
    const spamDays: Record<string, DayRecord> = {
      "2026-12-05": {
        ...createEmptyDay("2026-12-05"),
        movements: [
          {
            id: "m1",
            timeIso: "2026-12-05T10:00:00+05:30",
            kind: "zone2_jog",
            label: "Jog 1",
            grantsFlex: true,
            xpAwarded: 45,
          },
          {
            id: "m2",
            timeIso: "2026-12-05T11:00:00+05:30",
            kind: "zone2_jog",
            label: "Jog 2",
            grantsFlex: true,
            xpAwarded: 45,
          },
          {
            id: "m3",
            timeIso: "2026-12-05T12:00:00+05:30",
            kind: "badminton_1h", // 3500 > 3000 jog
            label: "Badminton",
            grantsFlex: true,
            xpAwarded: 45,
          },
        ],
      },
    };
    const raid = computeDungeonRaidState(spamDays, "2026-12-05");
    expect(raid.todayDamageDealt).toBe(3500);
  });

  it("applyHealthConnectSync merges vitals/sports idempotently without double-counting XP or Flex", () => {
    const baseState = useMonarchStore.getState();
    useMonarchStore.setState({
      days: {
        "2026-12-03": {
          ...createEmptyDay("2026-12-03"),
          scaleWeightKg: 112.0, // existing manual weigh-in should not be overwritten
        },
      },
      earnedXp: 100,
      rawWeight: 112.0,
      weightEma: 112.0,
      bodyFatPct: null,
      lastHcSyncAt: null,
      lastHcSyncSummary: null,
    });

    const errRes = useMonarchStore.getState().applyHealthConnectSync({
      ok: false,
      error: "Health Connect permission denied",
    });
    expect(errRes.ok).toBe(false);
    expect(useMonarchStore.getState().earnedXp).toBe(100);

    const payload = {
      ok: true,
      syncedAt: "2026-12-04T08:00:00Z",
      days: [
        {
          date: "2026-11-29", // before epoch, ignored
          steps: 9000,
          weightKg: 115.0,
          bodyFatPct: 30,
          sleepHours: 7,
          swimSportMin: 0,
          sports: [],
        },
        {
          date: "2026-12-03",
          steps: 11200,
          weightKg: 113.5, // should preserve existing 112.0
          bodyFatPct: 28.4,
          sleepHours: 7.2,
          swimSportMin: 0,
          sports: [
            {
              id: "hc_badminton_01",
              kind: "badminton_1h" as const,
              label: "1h Badminton",
              durationMin: 60,
              startIso: "2026-12-03T18:00:00+05:30",
            },
          ],
        },
        {
          date: "2026-12-04",
          steps: 5400,
          weightKg: 35.0, // invalid (<40), ignored
          bodyFatPct: null,
          sleepHours: 6.5,
          swimSportMin: 30,
          sports: [],
        },
        {
          date: "2026-12-05",
          steps: 4200,
          weightKg: 111.6,
          bodyFatPct: 28.1,
          sleepHours: 7.8,
          swimSportMin: 0,
          sports: [],
        },
      ],
    };

    const first = useMonarchStore.getState().applyHealthConnectSync(payload);
    expect(first.ok).toBe(true);
    expect(first.sportsAdded).toBe(1);
    expect(first.daysUpdated).toBe(3);

    const afterFirst = useMonarchStore.getState();
    expect(afterFirst.days["2026-11-29"]).toBeUndefined();
    expect(afterFirst.days["2026-12-03"].samsungSteps).toBe(11200);
    expect(afterFirst.days["2026-12-03"].steps10kAwarded).toBe(true);
    expect(afterFirst.days["2026-12-03"].scaleWeightKg).toBe(112.0);
    expect(afterFirst.days["2026-12-03"].bodyFatPct).toBe(28.4);
    expect(afterFirst.days["2026-12-03"].sleepHours).toBe(7.2);
    expect(afterFirst.days["2026-12-03"].activeFlexKcal).toBeGreaterThanOrEqual(220);
    expect(afterFirst.days["2026-12-03"].movements).toHaveLength(1);
    expect(afterFirst.days["2026-12-03"].movements[0].id).toBe("hc_badminton_01");
    expect(afterFirst.days["2026-12-04"].scaleWeightKg).toBeNull();
    expect(afterFirst.days["2026-12-04"].swimSportMin).toBe(30);
    expect(afterFirst.days["2026-12-05"].scaleWeightKg).toBe(111.6);
    expect(afterFirst.rawWeight).toBe(111.6);
    expect(afterFirst.bodyFatPct).toBe(28.1);

    const xpAfterFirst = afterFirst.earnedXp;
    expect(xpAfterFirst).toBeGreaterThan(100);

    // Second sync with the exact same payload must NOT double-count sports or XP
    const second = useMonarchStore.getState().applyHealthConnectSync(payload);
    expect(second.ok).toBe(true);
    expect(second.sportsAdded).toBe(0);
    expect(second.daysUpdated).toBe(0);

    const afterSecond = useMonarchStore.getState();
    expect(afterSecond.days["2026-12-03"].movements).toHaveLength(1);
    expect(afterSecond.earnedXp).toBe(xpAfterFirst);

    useMonarchStore.setState({
      days: baseState.days,
      earnedXp: baseState.earnedXp,
      rawWeight: baseState.rawWeight,
      weightEma: baseState.weightEma,
      bodyFatPct: baseState.bodyFatPct,
    });
  });

  it("restores State_Backup history cleanly, strips pre-Nov30 dummy weight rows, and preserves today Health Connect logs", async () => {
    const baseState = useMonarchStore.getState();
    const todayKey = getTodayKey();

    // Local store on a fresh APK already synced today's Health Connect steps + lunch before cloud restore finishes
    useMonarchStore.setState({
      webhookUrl: "https://example.invalid/exec",
      ledgerSheetId: "sheet-123",
      syncToken: "test-secret-token",
      earnedXp: 30,
      lastHcSyncAt: `${todayKey}T09:00:00Z`,
      days: {
        [todayKey]: {
          ...createEmptyDay(todayKey),
          samsungSteps: 4321,
          hcStepsLive: true,
          foods: [
            {
              id: "fd_today_fresh",
              timeIso: `${todayKey}T13:15:00+05:30`,
              label: "Hebe's Dbl-Chicken Bowl",
              spot: "Hebe's Cafe, HSR Sec 3",
              kcal: 520,
              proteinG: 50,
              multiplier: 1,
              slot: "lunch",
            },
          ],
        },
      },
      exerciseLogs: {},
    });

    const cloudBackupSnapshot = {
      epochResetVersion: baseState.epochResetVersion,
      backfilledDec1BbqNation: true,
      backfilledDec2Badminton: true,
      earnedXp: 698,
      weightEma: 109.6, // inflated/deflated earlier by legacy 75.4/75.5 dummy rows
      rawWeight: 113.3,
      benchBest: { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-11-30" },
      totalPrs: 4,
      books: [
        {
          id: "bk_1d0ffbb1",
          title: "Great Expectations",
          author: "Charles Dickens",
          currentPage: 70,
          totalPages: 443,
          status: "reading",
          startedAtIso: "2026-11-30T16:39:19.462Z",
        },
      ],
      exerciseLogs: {
        cg_bench_heavy: {
          exerciseId: "cg_bench_heavy",
          lastWeightKg: 60,
          lastReps: 8,
          bestWeightKg: 60,
          bestReps: 8,
          bestE1rm: 76,
          lastDate: "2026-11-30",
          sessionsCount: 1,
        },
        cg_leg_press: {
          exerciseId: "cg_leg_press",
          lastWeightKg: 100,
          lastReps: 15,
          bestWeightKg: 100,
          bestReps: 15,
          bestE1rm: 150,
          lastDate: "2026-12-02",
          sessionsCount: 1,
        },
      },
      days: {
        "2026-11-25": { ...createEmptyDay("2026-11-25"), scaleWeightKg: 75.4 },
        "2026-11-26": { ...createEmptyDay("2026-11-26"), scaleWeightKg: 75.5 },
        "2026-11-30": {
          ...createEmptyDay("2026-11-30"),
          scaleWeightKg: 114.8,
          bodyFatPct: 35.3,
          samsungSteps: 18193,
          workouts: [
            {
              id: "wo_94290b99",
              timeIso: "2026-11-30T15:34:48.135Z",
              split: "upper_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 21,
              benchWeightKg: 60,
              benchReps: 8,
              e1rm: 76,
              verticalGainM: 45,
              xpAwarded: 175,
            },
          ],
        },
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          scaleWeightKg: 113.3,
          bodyFatPct: 34.9,
          samsungSteps: 8821,
        },
        "2026-12-02": {
          ...createEmptyDay("2026-12-02"),
          samsungSteps: 2338,
          workouts: [
            {
              id: "wo_937884ab",
              timeIso: "2026-12-02T15:06:39.616Z",
              split: "lower_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 18,
              verticalGainM: 45,
              xpAwarded: 120,
              durationMin: 115,
            },
          ],
        },
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        backedUpAt: "2026-12-03T02:02:39+05:30",
        snapshotJson: JSON.stringify(cloudBackupSnapshot),
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const res = await useMonarchStore.getState().restoreSnapshotFromLedger();
      expect(res.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}"));
      expect(sentBody.action).toBe("restore_snapshot");
      expect(sentBody.token).toBe("test-secret-token");

      const after = useMonarchStore.getState();
      // Pre-Nov 30 dummy weight rows were stripped, so weightEma stays realistic (> 113 kg, not 109.6 kg)
      expect(after.days["2026-11-25"]).toBeUndefined();
      expect(after.days["2026-11-26"]).toBeUndefined();
      expect(after.weightEma).toBeGreaterThan(113);
      expect(after.rawWeight).toBe(113.3);
      expect(after.days["2026-11-30"].workouts).toHaveLength(1);
      expect(after.days["2026-12-02"].workouts).toHaveLength(1);
      expect(after.exerciseLogs["cg_bench_heavy"].bestWeightKg).toBe(60);
      expect(after.exerciseLogs["cg_leg_press"].bestWeightKg).toBe(100);
      expect(after.books[0].title).toBe("Great Expectations");
      // Today's local Health Connect steps & meal captured before restore are preserved
      expect(after.days[todayKey].samsungSteps).toBe(4321);
      expect(after.days[todayKey].foods.some((f) => f.id === "fd_today_fresh")).toBe(true);
      expect(after.lastHcSyncAt).toBe(`${todayKey}T09:00:00Z`);
    } finally {
      vi.unstubAllGlobals();
      useMonarchStore.setState({
        days: baseState.days,
        earnedXp: baseState.earnedXp,
        rawWeight: baseState.rawWeight,
        weightEma: baseState.weightEma,
        bodyFatPct: baseState.bodyFatPct,
        exerciseLogs: baseState.exerciseLogs,
        books: baseState.books,
        webhookUrl: baseState.webhookUrl,
        ledgerSheetId: baseState.ledgerSheetId,
        syncToken: baseState.syncToken,
        lastHcSyncAt: baseState.lastHcSyncAt,
        totalPrs: baseState.totalPrs,
        benchBest: baseState.benchBest,
        backfilledNov30Dec2History: baseState.backfilledNov30Dec2History,
      });
    }
  });

  it("backfills Nov 30 - Dec 2 progression idempotently and unlocks non-zero 5-stat radar + Iron Trials", () => {
    const base = useMonarchStore.getState();
    const emptyPersisted = {
      ...base,
      backfilledDec1BbqNation: false,
      backfilledDec2Badminton: false,
      backfilledNov30Dec2History: false,
      earnedXp: 0,
      legacyXp: 0,
      legacyWorkouts: 0,
      totalPrs: 0,
      weightEma: EPOCH_BASELINE_KG,
      rawWeight: EPOCH_BASELINE_KG,
      bestWeightEma: EPOCH_BASELINE_KG,
      bodyFatPct: null,
      benchBest: { weightKg: 50, reps: 15, e1rm: 75, updatedAt: EPOCH_START_DATE },
      exerciseLogs: {},
      books: [],
      savedFoods: [],
      statAllocations: {},
      days: {},
    };

    const dec3Date = new Date(2026, 11, 3, 9, 45, 0);
    const once = applyNov30Dec2HistoryBackfill(
      applyDec2BadmintonBackfill(
        applyDec1BbqBackfill(emptyPersisted),
        dec3Date
      )
    );

    expect(once.backfilledNov30Dec2History).toBe(true);
    expect(once.days["2026-11-30"]?.scaleWeightKg).toBe(114.8);
    expect(once.days["2026-11-30"]?.samsungSteps).toBe(18193);
    expect(once.days["2026-11-30"]?.workouts).toHaveLength(1);
    expect(once.days["2026-12-01"]?.scaleWeightKg).toBe(113.3);
    expect(once.days["2026-12-01"]?.foods.length).toBeGreaterThanOrEqual(5);
    expect(once.days["2026-12-02"]?.workouts).toHaveLength(1);
    expect(once.days["2026-12-02"]?.movements).toHaveLength(1);
    expect(Object.keys(once.exerciseLogs)).toHaveLength(12);
    expect(once.benchBest.e1rm).toBe(76);
    expect(once.totalPrs).toBeGreaterThanOrEqual(4);
    expect(once.bodyFatPct).toBe(34.9);
    expect(once.rawWeight).toBe(113.3);
    expect(once.weightEma).toBeGreaterThan(114);
    expect(once.weightEma).toBeLessThan(114.8);
    expect(once.books.some((b) => b.title === "Great Expectations" && b.currentPage === 70)).toBe(true);

    const breakdown = computeMonarchStatBreakdown(once);
    expect(breakdown.totals.STR).toBeGreaterThanOrEqual(8);
    expect(breakdown.totals.AGI).toBeGreaterThanOrEqual(2);
    expect(breakdown.totals.VIT).toBeGreaterThanOrEqual(2);
    expect(breakdown.totals.INT).toBeGreaterThanOrEqual(3);
    expect(breakdown.totals.DSC).toBeGreaterThanOrEqual(2);

    const trials = computeIronTrials(once);
    expect(trials.every((t) => t.currentKg > 0)).toBe(true);

    // Running backfill a second time must be 100% idempotent
    const twice = applyNov30Dec2HistoryBackfill(once);
    expect(twice.earnedXp).toBe(once.earnedXp);
    expect(twice.days["2026-11-30"]?.workouts).toHaveLength(1);
    expect(twice.days["2026-12-02"]?.workouts).toHaveLength(1);
    expect(twice.days["2026-11-30"]?.foods).toHaveLength(once.days["2026-11-30"]?.foods.length);
  });

  it("syncWithLedger pushes past logged days within 14d (e.g. Dec 3 on Dec 4) while skipping empty past days", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T01:15:00+05:30"));
    const baseState = useMonarchStore.getState();

    useMonarchStore.setState({
      webhookUrl: "https://example.invalid/exec",
      ledgerSheetId: "sheet-123",
      syncToken: "test-secret-token",
      pendingSyncDates: [],
      lastSyncError: "Previous error",
      days: {
        "2026-12-02": {
          ...createEmptyDay("2026-12-02"),
          samsungSteps: 2338,
        },
        "2026-12-03": {
          ...createEmptyDay("2026-12-03"),
          scaleWeightKg: 112.8,
          samsungSteps: 3207,
          workouts: [
            {
              id: "wo_dec3_upper_b",
              timeIso: "2026-12-03T18:30:00+05:30",
              split: "upper_b",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 18,
              verticalGainM: 45,
              xpAwarded: 150,
            },
          ],
          foods: [
            {
              id: "fd_dec3_abs",
              timeIso: "2026-12-03T21:30:00+05:30",
              label: "Absolute Barbecues",
              spot: "Absolute Barbecues",
              kcal: 1890,
              proteinG: 165,
              multiplier: 1,
              slot: "dinner",
            },
          ],
        },
        "2026-12-04": {
          ...createEmptyDay("2026-12-04"),
          samsungSteps: 8,
        },
      },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        syncedAt: "2026-12-04T01:15:01+05:30",
        todayMetrics: { date: "2026-12-04", samsungSteps: 8, hcStepsLive: true },
        recentMetrics: [],
      }),
    });
    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", fetchMock);

    try {
      const res = await useMonarchStore.getState().syncWithLedger();
      expect(res.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}"));
      const pushedDates = (sentBody.days as Array<{ date: string }>).map((d) => d.date);
      expect(pushedDates).toContain("2026-12-03");
      expect(pushedDates).toContain("2026-12-04");
      expect(pushedDates).not.toContain("2026-12-02");
      expect(sentBody.mealEvents).toHaveLength(1);
      expect(sentBody.mealEvents[0].mealId).toBe("fd_dec3_abs");
      expect(useMonarchStore.getState().lastSyncError).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
      useMonarchStore.setState({
        days: baseState.days,
        pendingSyncDates: baseState.pendingSyncDates,
        webhookUrl: baseState.webhookUrl,
        ledgerSheetId: baseState.ledgerSheetId,
        syncToken: baseState.syncToken,
        lastSyncedAt: baseState.lastSyncedAt,
        lastSyncError: baseState.lastSyncError,
      });
    }
  });

  it("syncWithLedger in native APK mode keeps higher local Health Connect steps over stale sheet hcStepsLive", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T10:00:00+05:30"));
    const baseState = useMonarchStore.getState();

    useMonarchStore.setState({
      webhookUrl: "https://example.invalid/exec",
      syncToken: "test-secret-token",
      days: {
        "2026-12-04": {
          ...createEmptyDay("2026-12-04"),
          samsungSteps: 6500,
          hcStepsLive: true,
          scaleWeightKg: 112.4,
        },
      },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        syncedAt: "2026-12-04T10:00:01+05:30",
        todayMetrics: {
          date: "2026-12-04",
          samsungSteps: 1200,
          hcStepsLive: true,
          rawWeightKg: 113.1,
        },
        recentMetrics: [],
      }),
    });
    vi.stubGlobal("window", {
      MonarchNative: {
        getAppInfo: () => JSON.stringify({ versionName: "3.6.4", versionCode: 30604 }),
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const res = await useMonarchStore.getState().syncWithLedger();
      expect(res.ok).toBe(true);
      const day = useMonarchStore.getState().days["2026-12-04"];
      expect(day?.samsungSteps).toBe(6500);
      expect(day?.scaleWeightKg).toBe(112.4);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
      useMonarchStore.setState({
        days: baseState.days,
        webhookUrl: baseState.webhookUrl,
        syncToken: baseState.syncToken,
        lastSyncedAt: baseState.lastSyncedAt,
        lastSyncError: baseState.lastSyncError,
      });
    }
  });

  it("restoreSnapshotFromLedger preserves Dec 3 local workouts and foods when executed on Dec 4", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T01:15:00+05:30"));
    const baseState = useMonarchStore.getState();

    useMonarchStore.setState({
      webhookUrl: "https://example.invalid/exec",
      syncToken: "test-secret-token",
      days: {
        "2026-12-03": {
          ...createEmptyDay("2026-12-03"),
          workouts: [
            {
              id: "wo_dec3_local",
              timeIso: "2026-12-03T18:30:00+05:30",
              split: "upper_b",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 18,
              verticalGainM: 45,
              xpAwarded: 150,
            },
          ],
          foods: [
            {
              id: "fd_dec3_local",
              timeIso: "2026-12-03T21:30:00+05:30",
              label: "Absolute Barbecues",
              kcal: 1890,
              proteinG: 165,
              multiplier: 1,
              slot: "dinner",
            },
          ],
        },
      },
      exerciseLogs: {
        cg_ohp_db: {
          exerciseId: "cg_ohp_db",
          lastWeightKg: 20,
          lastReps: 10,
          bestWeightKg: 20,
          bestReps: 10,
          bestE1rm: 26.7,
          lastDate: "2026-12-03",
          sessionsCount: 1,
        },
      },
    });

    const staleBackup = {
      epochResetVersion: baseState.epochResetVersion,
      backfilledDec1BbqNation: true,
      backfilledDec2Badminton: true,
      backfilledNov30Dec2History: true,
      earnedXp: 698,
      weightEma: 114.1,
      rawWeight: 112.8,
      benchBest: { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-11-30" },
      exerciseLogs: {},
      days: {
        "2026-12-02": { ...createEmptyDay("2026-12-02"), samsungSteps: 2338 },
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        backedUpAt: "2026-12-03T02:02:39+05:30",
        snapshotJson: JSON.stringify(staleBackup),
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const res = await useMonarchStore.getState().restoreSnapshotFromLedger();
      expect(res.ok).toBe(true);
      const after = useMonarchStore.getState();
      expect(after.days["2026-12-03"]?.workouts.some((w) => w.id === "wo_dec3_local")).toBe(true);
      expect(after.days["2026-12-03"]?.foods.some((f) => f.id === "fd_dec3_local")).toBe(true);
      expect(after.exerciseLogs["cg_ohp_db"]?.lastDate).toBe("2026-12-03");
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
      useMonarchStore.setState({
        days: baseState.days,
        exerciseLogs: baseState.exerciseLogs,
        earnedXp: baseState.earnedXp,
        webhookUrl: baseState.webhookUrl,
        syncToken: baseState.syncToken,
        benchBest: baseState.benchBest,
      });
    }
  });

  it("syncWithLedger and backupSnapshotToLedger record lastSyncError on Unauthorized and clear it on success", async () => {
    const baseState = useMonarchStore.getState();
    useMonarchStore.setState({
      webhookUrl: "https://example.invalid/exec",
      syncToken: "bad-token",
      lastSyncError: null,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false, error: "Unauthorized" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          syncedAt: "2026-12-04T01:20:00+05:30",
          recentMetrics: [],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false, error: "Unauthorized" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true, chunks: 1 }),
      });

    vi.stubGlobal("window", {});
    vi.stubGlobal("fetch", fetchMock);

    try {
      const syncFail = await useMonarchStore.getState().syncWithLedger();
      expect(syncFail.ok).toBe(false);
      expect(useMonarchStore.getState().lastSyncError).toBe("Unauthorized");

      const syncOk = await useMonarchStore.getState().syncWithLedger();
      expect(syncOk.ok).toBe(true);
      expect(useMonarchStore.getState().lastSyncError).toBeNull();

      const backupFail = await useMonarchStore.getState().backupSnapshotToLedger();
      expect(backupFail.ok).toBe(false);
      expect(useMonarchStore.getState().lastSyncError).toBe("Unauthorized");

      const backupOk = await useMonarchStore.getState().backupSnapshotToLedger();
      expect(backupOk.ok).toBe(true);
      expect(useMonarchStore.getState().lastSyncError).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      useMonarchStore.setState({
        webhookUrl: baseState.webhookUrl,
        syncToken: baseState.syncToken,
        lastSyncError: baseState.lastSyncError,
        lastSyncedAt: baseState.lastSyncedAt,
        lastCloudBackupAt: baseState.lastCloudBackupAt,
      });
    }
  });
});
