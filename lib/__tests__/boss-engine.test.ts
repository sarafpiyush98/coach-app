import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DUNGEON_BOSSES,
  SYSTEM_STORE_ITEMS,
  SYSTEM_TITLES,
  VESSEL_BOSSES,
  computeDungeonRaidState,
  computeIronTrials,
  computeMovementBossDamage,
  computePlayerIdentity,
  computeWorkoutBossDamage,
} from "../boss-engine";
import {
  computeMonarchStatBreakdown,
  computeMonarchStats,
  createEmptyDay,
  evaluateShadowExtractions,
  getTodayKey,
  useMonarchStore,
  type DayRecord,
  type WorkoutLogSummary,
} from "../monarch-store";

describe("Monarch v3.1 Boss Combat, Iron Trials, Identity & Store Engine", () => {
  beforeEach(() => {
    const base = useMonarchStore.getState();
    useMonarchStore.setState({
      ...base,
      legacyXp: 0,
      legacyWorkouts: 0,
      earnedXp: 0,
      totalPrs: 0,
      weightEma: 114.8,
      rawWeight: 114.8,
      bestWeightEma: 114.8,
      slainBossIds: [],
      lowMana: false,
      debloatMode: false,
      benchBest: { weightKg: 50, reps: 15, e1rm: 75, updatedAt: "2026-11-30" },
      exerciseLogs: {},
      books: [],
      lateNightsSaved: 0,
      statAllocations: {},
      bodyFatPct: null,
      backfilledNov30Dec2History: false,
      bestActiveStreak: 0,
      bestFastingStreak: 0,
      bestCombo: 0,
      extractedShadowIds: ["igris"],
      equippedTitleId: "awakened_hunter",
      activeThemeId: "monarch_cyan",
      unlockedThemeIds: ["monarch_cyan"],
      goldSpent: 0,
      storePurchases: [],
      days: {},
    });
  });

  it("computes workout boss damage with v4 shadow/armor tiers, PR flat cap, 18.5k cap & Kaisel movement rules", () => {
    const baseWo: WorkoutLogSummary = {
      id: "wo_1",
      timeIso: "2026-12-03T10:00:00+05:30",
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 18,
      tonnageKg: 4200,
      xpAwarded: 100,
    };

    // Default starter Igris Grade 1 (+5%) + Awakened Hunter (+5%): base 6900 * 1.10 = 7590
    const rawDefaultShadow = computeWorkoutBossDamage(baseWo, { extractedShadowIds: [] });
    expect(rawDefaultShadow.damage).toBe(7590);
    expect(rawDefaultShadow.isCrit).toBe(false);
    expect(rawDefaultShadow.armorBroken).toBe(false);
    expect(rawDefaultShadow.armorTier).toBe("INTACT");

    // Default Igris (+5%) + Awakened Hunter (+5%): Math.round(6900 * 1.10) = 7590
    const withDefaultIgris = computeWorkoutBossDamage(baseWo, false);
    expect(withDefaultIgris.damage).toBe(7590);
    expect(withDefaultIgris.armorTier).toBe("INTACT");

    // Legacy CRACKED armor (+10%) + Igris (+5%) + Awakened Hunter (+5%) = +20%: Math.round(6900 * 1.20) = 8280
    const broken = computeWorkoutBossDamage(baseWo, true);
    expect(broken.damage).toBe(8280);
    expect(broken.armorBroken).toBe(true);
    expect(broken.armorTier).toBe("CRACKED");

    // PR crit (2 PRs -> +2000 flat, +25% prCritPct) + Igris (+5%) + Awakened (+5%) = +35%: Math.round(8900 * 1.35) = 12015
    const critWo: WorkoutLogSummary = { ...baseWo, prsHit: 2 };
    const critNormal = computeWorkoutBossDamage(critWo, false);
    expect(critNormal.damage).toBe(12015);
    expect(critNormal.isCrit).toBe(true);

    // Light tonnage floors at 2500 -> * 1.10 * 0.75 (4 sets overloadMult) = 2063
    const lightWo: WorkoutLogSummary = {
      ...baseWo,
      setsCompleted: 4,
      tonnageKg: 0,
    };
    expect(computeWorkoutBossDamage(lightWo, false).damage).toBe(
      Math.round(2500 * 1.1 * 0.75)
    );

    // Whetstone (+15%) + Execution (+15%) + Bellion PR (+37% prCrit) + Title/Shadows clamp safely at <= 0.65 pctBonus cap
    const maxCapWo: WorkoutLogSummary = { ...baseWo, prsHit: 2, effort: "solid" };
    const cappedStrike = computeWorkoutBossDamage(maxCapWo, {
      bossHpPct: 20,
      useWhetstone: true,
      useShadowBanner: true,
      fatigueBand: "FRESH",
      equippedTitleId: "monarch_of_shadows",
      extractedShadowIds: ["igris", "iron", "bellion"],
      shadowGrades: { igris: 4, iron: 4, bellion: 4 },
      day: {
        ...createEmptyDay("2026-12-03"),
        readingFocusPrimed: true,
      },
      completedTrialSplits: ["upper_a"],
      abyssalCyclesCleared: 3,
    });
    expect(cappedStrike.meta.whetstoneConsumed).toBe(true);
    expect(cappedStrike.damage).toBe(Math.round((6900 + 2000 + 250) * 1.65));

    // Movement damage lookup (raw without Kaisel vs with Kaisel + suppressed on Swim-Before-Lift)
    expect(computeMovementBossDamage("badminton_1h", { extractedShadowIds: [] })).toBe(3500);
    expect(computeMovementBossDamage("badminton_2h", { extractedShadowIds: [] })).toBe(4000);
    expect(computeMovementBossDamage("sunrise_trek", { extractedShadowIds: [] })).toBe(4000);
    expect(computeMovementBossDamage("steps_15k")).toBe(3200);
    expect(computeMovementBossDamage("badminton_1h", { extractedShadowIds: ["kaisel"] })).toBe(3900);
    expect(
      computeMovementBossDamage("badminton_1h", {
        extractedShadowIds: ["kaisel"],
        swimBeforeLiftViolation: true,
      })
    ).toBe(0);
  });

  it("drains 9 canon dungeon bosses with 24k daily cap, max 1 slay/day spillover, and SHATTERED armor", () => {
    expect(DUNGEON_BOSSES).toHaveLength(9);
    expect(VESSEL_BOSSES).toHaveLength(6);

    // Empty days -> Floor 1, Blue Venom-Fanged Kasaka full HP
    const emptyRaid = computeDungeonRaidState({}, "2026-12-03");
    expect(emptyRaid.totalDamageDealt).toBe(0);
    expect(emptyRaid.currentBoss.id).toBe("kasaka_dungeon");
    expect(emptyRaid.currentBossHpRemaining).toBe(25000);
    expect(emptyRaid.currentBossHpPct).toBe(100);
    expect(emptyRaid.demonCastleFloor).toBe(1);
    expect(emptyRaid.slainBosses).toHaveLength(0);
    expect(emptyRaid.bossSlayGoldTotal).toBe(0);
    expect(emptyRaid.nextBoss?.id).toBe("cerberus");

    // Pre-epoch ignored; Dec 1..3 drain Kasaka (25,000) and damage Cerberus (45,000)
    const days: Record<string, DayRecord> = {
      "2026-11-29": {
        ...createEmptyDay("2026-11-29"),
        dinnerSkipped: true,
        survivalFloorCleared: true,
      },
      "2026-12-01": {
        ...createEmptyDay("2026-12-01"),
        dinnerSkipped: true,
        foods: [
          {
            id: "f0",
            timeIso: "2026-12-01T14:00:00+05:30",
            label: "High Protein OMAD",
            kcal: 1650,
            proteinG: 160,
            fatG: 55,
            multiplier: 1,
          },
        ],
        workouts: [
          {
            id: "w1",
            timeIso: "2026-12-01T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 20,
            tonnageKg: 10000,
            xpAwarded: 120,
          },
        ],
      },
      "2026-12-02": {
        ...createEmptyDay("2026-12-02"),
        dinnerSkipped: true,
        foods: [
          {
            id: "f1",
            timeIso: "2026-12-02T14:00:00+05:30",
            label: "High Protein OMAD",
            kcal: 1700,
            proteinG: 155,
            fatG: 55,
            multiplier: 1,
          },
        ],
        workouts: [
          {
            id: "w2",
            timeIso: "2026-12-02T10:00:00+05:30",
            split: "lower_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            tonnageKg: 8000,
            xpAwarded: 120,
          },
        ],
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
      "2026-12-03": {
        ...createEmptyDay("2026-12-03"),
        survivalFloorCleared: true,
      },
    };

    const raid = computeDungeonRaidState(days, "2026-12-03");
    expect(raid.totalDamageDealt).toBeGreaterThan(34000);
    expect(raid.todayDamageDealt).toBe(1800);
    expect(raid.slainBosses.map((b) => b.id)).toEqual(["kasaka_dungeon"]);
    expect(raid.bossSlayGoldTotal).toBe(250);
    expect(raid.currentBoss.id).toBe("cerberus");
    expect(raid.currentBossHpRemaining).toBeLessThan(36000);
    expect(raid.demonCastleFloor).toBeGreaterThanOrEqual(10);
    expect(raid.demonCastleFloor).toBeLessThan(25);
    expect(raid.floorRankBadge.label).toBe("E-RANK");
    expect(raid.nextBoss?.id).toBe("igris_trial");

    // 1 single mega day enforces 18.5k workout / 24k daily cap; 2 days trigger max 1 slay/day spillover guard
    const totalAllBossHp = DUNGEON_BOSSES.reduce((s, b) => s + b.hpMax, 0);
    const megaDay: Record<string, DayRecord> = {
      "2026-12-05": {
        ...createEmptyDay("2026-12-05"),
        workouts: [
          {
            id: "w_mega_1",
            timeIso: "2026-12-05T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 10,
            tonnageKg: totalAllBossHp + 50000,
            xpAwarded: 200,
          },
        ],
        movements: [
          {
            id: "mv_mega_1",
            timeIso: "2026-12-05T18:00:00+05:30",
            kind: "sunrise_trek",
            label: "Sunrise Trek",
            grantsFlex: true,
            xpAwarded: 50,
          },
        ],
      },
      "2026-12-06": {
        ...createEmptyDay("2026-12-06"),
        workouts: [
          {
            id: "w_mega_2",
            timeIso: "2026-12-06T10:00:00+05:30",
            split: "lower_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 10,
            tonnageKg: totalAllBossHp + 50000,
            xpAwarded: 200,
          },
        ],
      },
    };
    const cappedMega = computeDungeonRaidState(megaDay, "2026-12-06");
    expect(cappedMega.slainBosses.map((b) => b.id)).toEqual(["kasaka_dungeon"]);
    expect(cappedMega.todayDamageDealt).toBeLessThanOrEqual(24000);

    // Multi-day 65-day siege with 7.5h sleep + treks defeats all 9 bosses and enters Abyssal Cycle 1+
    const marathonDays: Record<string, DayRecord> = {};
    for (let i = 0; i < 65; i++) {
      const mDate = new Date(Date.UTC(2026, 11, 1 + i));
      const dt = mDate.toISOString().slice(0, 10);
      marathonDays[dt] = {
        ...createEmptyDay(dt),
        sleepHours: 7.5,
        dinnerSkipped: true,
        foods: [
          {
            id: `fm_${i}`,
            timeIso: `${dt}T14:00:00+05:30`,
            label: "OMAD",
            kcal: 1650,
            proteinG: 165,
            fatG: 55,
            multiplier: 1,
          },
        ],
        workouts: [
          {
            id: `wm_${i}`,
            timeIso: `${dt}T10:00:00+05:30`,
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 20,
            tonnageKg: 20000,
            xpAwarded: 120,
          },
        ],
        movements: [
          {
            id: `mvm_${i}`,
            timeIso: `${dt}T18:00:00+05:30`,
            kind: "sunrise_trek",
            label: "Sunrise Trek",
            grantsFlex: true,
            xpAwarded: 50,
          },
        ],
      };
    }
    const marathon = computeDungeonRaidState(marathonDays, "2027-02-05");
    expect(marathon.slainBosses.length).toBe(9);
    expect(marathon.abyssalCycle).toBeGreaterThanOrEqual(1);
    expect(marathon.floorRankBadge.label).toContain("ARCHITECT");
  });

  it("computes all 4 Multi-Lift Iron Trials accurately", () => {
    const base = useMonarchStore.getState();
    // Un-spotted >= 80kg bench stays spotterLocked at verified benchBest (87.5)
    const unspottedTrials = computeIronTrials({
      ...base,
      benchBest: { weightKg: 75, reps: 5, e1rm: 87.5 },
      exerciseLogs: {
        cg_bench_heavy: {
          exerciseId: "cg_bench_heavy",
          lastWeightKg: 80,
          lastReps: 4,
          bestWeightKg: 80,
          bestReps: 4,
          bestE1rm: 90.7,
          spotterConfirmed: false,
          lastDate: "2026-12-05",
          sessionsCount: 3,
        },
      },
    });
    expect(unspottedTrials[0].name).toBe("Cartenon Stone Sentinel");
    expect(unspottedTrials[0].spotterLocked).toBe(true);
    expect(unspottedTrials[0].currentKg).toBe(87.5);

    const state = {
      ...base,
      benchBest: { weightKg: 75, reps: 5, e1rm: 87.5 },
      exerciseLogs: {
        cg_bench_heavy: {
          exerciseId: "cg_bench_heavy",
          lastWeightKg: 80,
          lastReps: 4,
          bestWeightKg: 80,
          bestReps: 4,
          bestE1rm: 90.7,
          spotterConfirmed: true,
          lastDate: "2026-12-05",
          sessionsCount: 3,
        },
        cg_bb_rdl: {
          exerciseId: "cg_bb_rdl",
          lastWeightKg: 80,
          lastReps: 8,
          bestWeightKg: 80,
          bestReps: 8,
          bestE1rm: 101.3,
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
        cg_bench_hip_thrust: {
          exerciseId: "cg_bench_hip_thrust",
          lastWeightKg: 90,
          lastReps: 8,
          bestWeightKg: 90,
          bestReps: 8,
          bestE1rm: 114,
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
        cg_lat_pd_wide: {
          exerciseId: "cg_lat_pd_wide",
          lastWeightKg: 60,
          lastReps: 10,
          bestWeightKg: 60,
          bestReps: 10,
          bestE1rm: 80,
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
        cg_lat_pd_close: {
          exerciseId: "cg_lat_pd_close",
          lastWeightKg: 66,
          lastReps: 10,
          bestWeightKg: 66,
          bestReps: 10,
          bestE1rm: 88, // max(80, 88) = 88
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
        cg_cable_row: {
          exerciseId: "cg_cable_row",
          lastWeightKg: 60,
          lastReps: 10,
          bestWeightKg: 60,
          bestReps: 10,
          bestE1rm: 80,
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
        cg_leg_press: {
          exerciseId: "cg_leg_press",
          lastWeightKg: 132,
          lastReps: 10,
          bestWeightKg: 132,
          bestReps: 10,
          bestE1rm: 176,
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
        cg_sumo_squat: {
          exerciseId: "cg_sumo_squat",
          lastWeightKg: 25,
          lastReps: 15,
          bestWeightKg: 25,
          bestReps: 15,
          bestE1rm: 37.5,
          lastDate: "2026-12-05",
          sessionsCount: 2,
        },
      },
    };

    const trials = computeIronTrials(state);
    expect(trials.map((t) => t.id)).toEqual([
      "vulcan_push",
      "tusk_hinge",
      "metus_pull",
      "titan_lower",
    ]);

    expect(trials[0].name).toBe("Cartenon Stone Sentinel");
    expect(trials[0].currentKg).toBe(90.7);
    expect(trials[0].spotterLocked).toBe(false);
    expect(trials[0].waves.map((w) => w.cleared)).toEqual([true, true, false, false]);

    expect(trials[1].currentKg).toBe(215.3);
    expect(trials[1].waves.map((w) => w.cleared)).toEqual([true, true, true, false]);

    expect(trials[2].currentKg).toBe(128); // 88 + 80 * 0.5 pulley factor
    expect(trials[2].waves.map((w) => w.cleared)).toEqual([true, true, false, false]);
    expect(trials[1].name).toContain("Kargalgan");
    expect(trials[2].name).toContain("Ice Bear");
    expect(trials[3].name).toContain("Supergiant");

    expect(trials[3].currentKg).toBe(213.5); // 176 + 37.5
    expect(trials[3].waves.map((w) => w.cleared)).toEqual([true, true, true, false]);

    // Single-lift 1.75x fallback on swap day when secondary paired lift is missing
    const singleHingeTrials = computeIronTrials({
      ...base,
      benchBest: { weightKg: 0, reps: 0, e1rm: 0 },
      exerciseLogs: {
        cg_bb_rdl: state.exerciseLogs.cg_bb_rdl,
      },
    });
    expect(singleHingeTrials[1].currentKg).toBe(Math.round(101.3 * 1.75));
  });

  it("computes job class evolution, fatigue meter (0..100), titles, and system gold", () => {
    const today = new Date(2026, 11, 6, 12, 0, 0); // 2026-12-06
    const base = useMonarchStore.getState();

    // Fresh awakened player
    const fresh = computePlayerIdentity(base, today);
    expect(fresh.jobClass).toBe("Awakened Player");
    expect(fresh.fatigueBand).toBe("FRESH");
    expect(fresh.fatigueScore).toBeLessThan(25);
    expect(fresh.unlockedTitleIds).toEqual(["awakened_hunter"]);
    expect(fresh.equippedTitle.id).toBe("awakened_hunter");
    expect(fresh.goldBalance).toBe(0);

    const makeOmadFood = (id: string, dt: string) => ({
      id,
      timeIso: `${dt}T14:00:00+05:30`,
      label: "OMAD Feast",
      kcal: 1650,
      proteinG: 165,
      fatG: 55,
      multiplier: 1,
    });

    // High-fatigue consecutive lifting + short sleep + grinder effort -> CRITICAL
    const strainedDays: Record<string, DayRecord> = {
      "2026-12-03": {
        ...createEmptyDay("2026-12-03"),
        dinnerSkipped: true,
        foods: [makeOmadFood("sf1", "2026-12-03")],
        workouts: [
          {
            id: "w1",
            timeIso: "2026-12-03T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            tonnageKg: 5000,
            effort: "solid",
            xpAwarded: 100,
          },
        ],
      },
      "2026-12-04": {
        ...createEmptyDay("2026-12-04"),
        dinnerSkipped: true,
        foods: [makeOmadFood("sf2", "2026-12-04")],
        workouts: [
          {
            id: "w2",
            timeIso: "2026-12-04T10:00:00+05:30",
            split: "lower_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            tonnageKg: 6000,
            effort: "grinder",
            xpAwarded: 100,
          },
        ],
      },
      "2026-12-05": {
        ...createEmptyDay("2026-12-05"),
        dinnerSkipped: true,
        foods: [makeOmadFood("sf3", "2026-12-05")],
        workouts: [
          {
            id: "w3",
            timeIso: "2026-12-05T10:00:00+05:30",
            split: "upper_b",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            tonnageKg: 6000,
            effort: "grinder",
            xpAwarded: 100,
          },
        ],
      },
      "2026-12-06": {
        ...createEmptyDay("2026-12-06"),
        sleepHours: 4.5,
        dinnerSkipped: true,
        foods: [makeOmadFood("sf4", "2026-12-06")],
        workouts: [
          {
            id: "w4",
            timeIso: "2026-12-06T10:00:00+05:30",
            split: "lower_b",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 20,
            tonnageKg: 8000,
            effort: "fatigued",
            prsHit: 1,
            xpAwarded: 150,
          },
        ],
        movements: [
          {
            id: "m1",
            timeIso: "2026-12-06T18:00:00+05:30",
            kind: "badminton_1h",
            label: "1h Badminton",
            grantsFlex: true,
            xpAwarded: 45,
          },
        ],
      },
    };

    const evolvedState = {
      ...base,
      earnedXp: 13000, // Level 15+ in v4 XP curve -> Shadow Vanguard
      totalPrs: 3,
      days: strainedDays,
    };
    const evolved = computePlayerIdentity(evolvedState, today);
    expect(evolved.jobClass).toBe("Shadow Vanguard");
    expect(evolved.fatigueScore).toBeGreaterThanOrEqual(75);
    expect(evolved.fatigueBand).toBe("CRITICAL");
    expect(evolved.consecutiveLiftDays).toBe(4);
    expect(evolved.unlockedTitleIds).toContain("wolf_slayer");
    expect(evolved.unlockedTitleIds).toContain("iron_fanged_striker");
    expect(evolved.totalGoldEarned).toBeGreaterThanOrEqual(800);
    expect(evolved.goldBalance).toBe(evolved.totalGoldEarned);

    // Necromancer at Lv.25+ and Shadow Monarch at Lv.40+
    const necro = computePlayerIdentity({ ...evolvedState, earnedXp: 36000 }, today);
    expect(necro.jobClass).toBe("Necromancer");
    const monarch = computePlayerIdentity({ ...evolvedState, earnedXp: 90000 }, today);
    expect(monarch.jobClass).toBe("Shadow Monarch");
    expect(monarch.unlockedTitleIds).toContain("monarch_of_shadows");
  });

  it("handles equipTitle, setSystemTheme, purchaseStoreItem, gold guards, and Kaisel cumulative steps", () => {
    const omadMeal = (id: string, dt: string) => ({
      id,
      timeIso: `${dt}T14:00:00+05:30`,
      label: "OMAD Plate",
      kcal: 1650,
      proteinG: 165,
      fatG: 55,
      multiplier: 1,
    });
    // Give enough activity to earn ~600-750 Gold (enough for Blood-Red Igris 500g, NOT Shadow Violet 900g)
    useMonarchStore.setState({
      earnedXp: 13000,
      totalPrs: 1,
      benchBest: { weightKg: 75, reps: 5, e1rm: 87.5, updatedAt: "2026-12-03" },
      days: {
        "2026-12-03": {
          ...createEmptyDay("2026-12-03"),
          dinnerSkipped: true,
          foods: [omadMeal("gm1", "2026-12-03")],
          workouts: [
            {
              id: "w1",
              timeIso: "2026-12-03T10:00:00+05:30",
              split: "upper_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 20,
              tonnageKg: 25000, // slays Kasaka -> +250g
              xpAwarded: 100,
            },
          ],
        },
        "2026-12-04": {
          ...createEmptyDay("2026-12-04"),
          samsungSteps: 45000,
          workouts: [
            {
              id: "w2",
              timeIso: "2026-12-04T10:00:00+05:30",
              split: "lower_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 18,
              tonnageKg: 5000,
              xpAwarded: 100,
            },
          ],
        },
        "2026-12-05": {
          ...createEmptyDay("2026-12-05"),
          samsungSteps: 40000,
          workouts: [
            {
              id: "w3",
              timeIso: "2026-12-05T10:00:00+05:30",
              split: "upper_b",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 18,
              tonnageKg: 5000,
              xpAwarded: 100,
            },
          ],
        },
      },
    });

    // Kaisel unlocks via >= 80,000 cumulative effective steps too
    const shadowStatus = evaluateShadowExtractions(useMonarchStore.getState());
    expect(shadowStatus.extractedIds).toContain("kaisel");

    const store = useMonarchStore.getState();
    expect(SYSTEM_TITLES).toHaveLength(8);
    expect(SYSTEM_STORE_ITEMS).toHaveLength(7); // 4 themes (incl default) + 3 science-safe consumables

    // Equip locked title fails
    const badTitle = store.equipTitle("monarch_of_shadows");
    expect(badTitle.ok).toBe(false);

    // Equip unlocked title succeeds
    const goodTitle = store.equipTitle("iron_fanged_striker");
    expect(goodTitle.ok).toBe(true);
    expect(useMonarchStore.getState().equippedTitleId).toBe("iron_fanged_striker");

    // Setting locked theme fails
    const lockedTheme = useMonarchStore.getState().setSystemTheme("blood_igris");
    expect(lockedTheme.ok).toBe(false);
    expect(useMonarchStore.getState().activeThemeId).toBe("monarch_cyan");

    // Purchasing Shadow Violet (900g) fails (insufficient gold guard)
    const tooExpensive = useMonarchStore.getState().purchaseStoreItem("theme_shadow_violet");
    expect(tooExpensive.ok).toBe(false);
    expect(useMonarchStore.getState().goldSpent).toBe(0);

    // Purchasing Blood-Red Igris (500g) succeeds, unlocks & equips theme, and deducts gold
    const balBefore = computePlayerIdentity(useMonarchStore.getState()).goldBalance;
    const buyIgris = useMonarchStore.getState().purchaseStoreItem("theme_blood_igris");
    expect(buyIgris.ok).toBe(true);
    expect(buyIgris.goldBalance).toBe(balBefore - 500);
    expect(useMonarchStore.getState().goldSpent).toBe(500);
    expect(useMonarchStore.getState().unlockedThemeIds).toContain("blood_igris");
    expect(useMonarchStore.getState().activeThemeId).toBe("blood_igris");

    // Duplicate theme purchase blocked cleanly without charging gold
    const dupBuy = useMonarchStore.getState().purchaseStoreItem("theme_blood_igris");
    expect(dupBuy.ok).toBe(false);
    expect(useMonarchStore.getState().goldSpent).toBe(500);

    // Switch back to default theme cleanly
    expect(useMonarchStore.getState().setSystemTheme("monarch_cyan").ok).toBe(true);
    expect(useMonarchStore.getState().activeThemeId).toBe("monarch_cyan");

    // Roundtrip export/import preserves equippedTitleId, themes, goldSpent, storePurchases
    const exported = useMonarchStore.getState().exportJson();
    useMonarchStore.setState({
      equippedTitleId: "awakened_hunter",
      activeThemeId: "monarch_cyan",
      unlockedThemeIds: ["monarch_cyan"],
      goldSpent: 0,
      storePurchases: [],
    });
    expect(useMonarchStore.getState().importJson(exported).ok).toBe(true);
    expect(useMonarchStore.getState().equippedTitleId).toBe("iron_fanged_striker");
    expect(useMonarchStore.getState().unlockedThemeIds).toContain("blood_igris");
    expect(useMonarchStore.getState().goldSpent).toBe(500);
    expect(useMonarchStore.getState().storePurchases).toHaveLength(1);
  });

  it("stacks STR/AGI/VIT/INT/DSC from multi-source habits and stat allocations via computeMonarchStatBreakdown", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 9, 12, 0, 0));
      const base = useMonarchStore.getState();

    // Empty state -> all 0 totals and empty source arrays
    const emptyRes = computeMonarchStatBreakdown(base);
    expect(emptyRes.totals).toEqual({ STR: 0, AGI: 0, VIT: 0, INT: 0, DSC: 0 });
    for (const k of ["STR", "AGI", "VIT", "INT", "DSC"] as const) {
      expect(emptyRes.breakdown[k].sources).toEqual([]);
      expect(emptyRes.breakdown[k].total).toBe(0);
    }

    // Build rich 3-day window (Mon 2026-12-07 .. Wed 2026-12-09) covering every stat source
    const days: Record<string, DayRecord> = {
      "2026-12-07": {
        ...createEmptyDay("2026-12-07"),
        dinnerSkipped: true,
        dailyQuestSweepXpAwarded: true,
        waterDone: true,
        electrolytesDone: true,
        creatineDone: true,
        sleepHours: 7.2, // 4 recovery signals
        samsungSteps: 13000,
        foods: [
          {
            id: "f1",
            timeIso: "2026-12-07T14:00:00+05:30",
            label: "OMAD Feast",
            kcal: 1750, // <= 1800 + 150
            proteinG: 165, // >= 140
            fatG: 55, // >= 50g floor
            multiplier: 1,
          },
        ],
        readingLogs: [
          {
            id: "r1",
            timeIso: "2026-12-07T22:00:00+05:30",
            bookId: "b1",
            bookTitle: "Book 1",
            fromPage: 0,
            toPage: 20,
            pagesDelta: 20,
          },
        ],
        workouts: [
          {
            id: "w1",
            timeIso: "2026-12-07T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            tonnageKg: 12000,
            xpAwarded: 120,
          },
        ],
        movements: [
          {
            id: "m1",
            timeIso: "2026-12-07T19:00:00+05:30",
            kind: "badminton_1h", // +6000 stepEquiv
            label: "1h Badminton",
            grantsFlex: true,
            xpAwarded: 45,
          },
        ],
      },
      "2026-12-08": {
        ...createEmptyDay("2026-12-08"),
        dinnerSkipped: true,
        penaltyQuestCleared: true,
        waterDone: true,
        sleepHours: 7.0, // 2 more recovery signals -> total 6 -> floor(6 * 0.5) = 3
        samsungSteps: 10000,
        foods: [
          {
            id: "f2",
            timeIso: "2026-12-08T14:00:00+05:30",
            label: "OMAD Plate",
            kcal: 1900, // <= 1950
            proteinG: 150, // >= 140
            fatG: 55,
            multiplier: 1,
          },
        ],
        readingLogs: [
          {
            id: "r2",
            timeIso: "2026-12-08T22:00:00+05:30",
            bookId: "b1",
            bookTitle: "Book 1",
            fromPage: 20,
            toPage: 35,
            pagesDelta: 15, // total pages = 35 -> floor(35/15) = 2
          },
        ],
        workouts: [
          {
            id: "w2",
            timeIso: "2026-12-08T10:00:00+05:30",
            split: "lower_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 18,
            tonnageKg: 10000, // total tonnage = 22000 -> floor(22000/10000) = 2
            xpAwarded: 120,
          },
        ],
      },
      "2026-12-09": {
        ...createEmptyDay("2026-12-09"),
        survivalFloorCleared: true, // counts in totalWorkouts (Lifts = 4) but NOT Core Consistency (3)
        samsungSteps: 10000,
        workouts: [
          {
            id: "w3",
            timeIso: "2026-12-09T10:00:00+05:30",
            split: "cardio_pool",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 1,
            tonnageKg: 0, // fallback 1*350 = 350 -> total 22350 -> floor = 2
            xpAwarded: 65,
          },
        ],
        movements: [
          {
            id: "m2",
            timeIso: "2026-12-09T18:00:00+05:30",
            kind: "badminton_2h", // +12000 stepEquiv; total steps = 13k+6k + 10k + 10k+12k = 51000 -> floor(51k/25k) = 2
            label: "Sun 2h Badminton",
            grantsFlex: true,
            xpAwarded: 60,
          },
        ],
      },
    };

    const richState = {
      ...base,
      legacyWorkouts: 1,
      totalPrs: 2,
      benchBest: { weightKg: 70, reps: 5, e1rm: 81.7 }, // floor((81.7 - 75)/2.5) = 2 -> PRs & Bench = 2*3 + 2 = 8
      weightEma: 112.3, // (114.8 - 112.3)*2 = 5
      lateNightsSaved: 3, // OMAD Seals = 3 + 2 = 5
      bestActiveStreak: 6,
      kcalTarget: 1800,
      books: [
        {
          id: "b1",
          title: "Book 1",
          currentPage: 200,
          totalPages: 200,
          status: "finished" as const,
          startedAtIso: "2026-11-30T10:00:00Z",
          finishedAtIso: "2026-12-08T22:00:00Z",
        },
      ],
      statAllocations: { STR: 2, AGI: 1, VIT: 3, INT: 1, DSC: 4 },
      days,
    };

    const res = computeMonarchStatBreakdown(richState);
    expect(computeMonarchStats(richState)).toEqual(res.totals);

    // STR: Lifts (8) + Tonnage (floor(22350/20000)=1) + PRs & Bench (2*1 + 2 = 4) + Allocated (2) = 15
    expect(res.breakdown.STR.sources).toEqual([
      { label: "Lifts", value: 8 },
      { label: "Tonnage", value: 1 },
      { label: "PRs & Bench", value: 4 },
      { label: "Allocated", value: 2 },
    ]);
    expect(res.totals.STR).toBe(15);

    // AGI: Badminton & Cardio (4) + Steps (floor(51000/20000)=2) + Weight Lost (floor(2.5*1.5)=3) + Allocated (1) = 10
    expect(res.breakdown.AGI.sources).toEqual([
      { label: "Badminton & Cardio", value: 4 },
      { label: "Steps", value: 2 },
      { label: "Weight Lost", value: 3 },
      { label: "Allocated", value: 1 },
    ]);
    expect(res.totals.AGI).toBe(10);

    // VIT: OMAD Seals (floor(2*0.75)=1) + Protein Days (floor(2*0.75)=1) + Recovery (floor(6*0.25)=1) + Allocated (3) = 6
    expect(res.breakdown.VIT.sources).toEqual([
      { label: "OMAD Seals", value: 1 },
      { label: "Protein Days", value: 1 },
      { label: "Recovery", value: 1 },
      { label: "Allocated", value: 3 },
    ]);
    expect(res.totals.VIT).toBe(6);

    // INT: Reading (floor(35/6) + 1*4 = 9) + Macro Precision (floor(2*0.75)=1) + Good Weeks (1*3 = 3) + Allocated (1) = 14
    expect(res.breakdown.INT.sources).toEqual([
      { label: "Reading", value: 9 },
      { label: "Macro Precision", value: 1 },
      { label: "Good Weeks", value: 3 },
      { label: "Allocated", value: 1 },
    ]);
    expect(res.totals.INT).toBe(14);

    // DSC: Active Days (floor(3*0.75)=2) + Streak (floor(6/3)=2) + Sweeps & Recovery (floor(1+1.5)=2) + Allocated (4) = 10
    expect(res.breakdown.DSC.sources).toEqual([
      { label: "Active Days", value: 2 },
      { label: "Streak", value: 2 },
      { label: "Sweeps & Recovery", value: 2 },
      { label: "Allocated", value: 4 },
    ]);
    expect(res.totals.DSC).toBe(10);

      for (const k of ["STR", "AGI", "VIT", "INT", "DSC"] as const) {
        const sum = res.breakdown[k].sources.reduce((s, x) => s + x.value, 0);
        expect(res.breakdown[k].total).toBe(sum);
        expect(res.totals[k]).toBe(sum);
        expect(res.breakdown[k].sources.every((s) => s.value > 0)).toBe(true);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("purges pay-to-win nutrition/recovery passes and sells Whetstone, Shadow Banner & Red Gate Key consumables", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0));
      const todayKey = getTodayKey();
      useMonarchStore.setState({
        earnedXp: 15000,
        totalPrs: 20,
        days: {
          "2026-12-08": {
            ...createEmptyDay("2026-12-08"),
            dinnerSkipped: true,
            foods: [
              {
                id: "fd_pass_omad",
                timeIso: "2026-12-08T14:00:00+05:30",
                label: "OMAD Plate",
                kcal: 1650,
                proteinG: 165,
                fatG: 55,
                multiplier: 1,
              },
            ],
            workouts: [
              {
                id: "w_gold",
                timeIso: "2026-12-08T10:00:00+05:30",
                split: "upper_a",
                arena: "cg_gym",
                gateRank: "regular",
                setsCompleted: 20,
                tonnageKg: 80000,
                xpAwarded: 100,
              },
            ],
          },
          [todayKey]: {
            ...createEmptyDay(todayKey),
            dinnerSkipped: true,
            dinnerOutMode: false,
            restDay: false,
          },
        },
      });

      // Removed pay-to-win bypasses are rejected
      expect(useMonarchStore.getState().purchaseStoreItem("pass_guilt_free_feast").ok).toBe(false);
      expect(useMonarchStore.getState().purchaseStoreItem("pass_recovery_spa").ok).toBe(false);
      expect(useMonarchStore.getState().days[todayKey].dinnerOutMode).toBe(false);
      expect(useMonarchStore.getState().days[todayKey].restDay).toBe(false);

      // Science-safe consumables purchase & Red Gate Key activation
      expect(useMonarchStore.getState().purchaseStoreItem("consumable_whetstone").ok).toBe(true);
      expect(useMonarchStore.getState().purchaseStoreItem("consumable_shadow_banner").ok).toBe(true);
      expect(useMonarchStore.getState().purchaseStoreItem("consumable_red_gate_key").ok).toBe(true);

      const s = useMonarchStore.getState();
      expect(s.consumableWhetstoneCount).toBe(1);
      expect(s.consumableShadowBannerCount).toBe(1);
      expect(s.consumableRedGateKeyCount).toBe(1);

      const started = useMonarchStore.getState().startRedGateKeyChallenge();
      expect(started.ok).toBe(true);
      expect(useMonarchStore.getState().consumableRedGateKeyCount).toBe(0);
      expect(useMonarchStore.getState().activeRedGateKeyChallenge?.targetWeekKey).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
