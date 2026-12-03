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

  it("computes workout boss damage with tonnage floor, PR 1.5x crit, and +15% OMAD armor break", () => {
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

    // Normal: base 4200 + 18*150 (2700) = 6900
    const normal = computeWorkoutBossDamage(baseWo, false);
    expect(normal).toEqual({ damage: 6900, isCrit: false, armorBroken: false });

    // Armor broken (+15%): Math.round(6900 * 1.15) = 7935
    const broken = computeWorkoutBossDamage(baseWo, true);
    expect(broken).toEqual({ damage: 7935, isCrit: false, armorBroken: true });

    // PR crit (2 PRs): Math.round(6900 * 1.5 + 2 * 1500) = 13350
    const critWo: WorkoutLogSummary = { ...baseWo, prsHit: 2 };
    const critNormal = computeWorkoutBossDamage(critWo, false);
    expect(critNormal).toEqual({ damage: 13350, isCrit: true, armorBroken: false });

    // PR crit + armor break: Math.round(13350 * 1.15) = 15352
    const critBroken = computeWorkoutBossDamage(critWo, true);
    expect(critBroken).toEqual({ damage: 15352, isCrit: true, armorBroken: true });

    // Low-tonnage fallback floors at 2500 + sets*150
    const lightWo: WorkoutLogSummary = {
      ...baseWo,
      setsCompleted: 4,
      tonnageKg: 0,
    };
    expect(computeWorkoutBossDamage(lightWo, false).damage).toBe(2500 + 4 * 150);

    // Movement damage lookup
    expect(computeMovementBossDamage("badminton_1h")).toBe(3500);
    expect(computeMovementBossDamage("badminton_2h")).toBe(7000);
    expect(computeMovementBossDamage("sunrise_trek")).toBe(6000);
    expect(computeMovementBossDamage("steps_15k")).toBe(4000);
  });

  it("drains 9 canon dungeon bosses sequentially, interpolates floors 1..100, and banks boss slay gold", () => {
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

    // Pre-epoch days ignored; Dec 1..3 drain Kasaka (25,000) and damage Cerberus (45,000)
    const days: Record<string, DayRecord> = {
      "2026-11-29": {
        ...createEmptyDay("2026-11-29"),
        dinnerSkipped: true,
        survivalFloorCleared: true,
      },
      "2026-12-01": {
        ...createEmptyDay("2026-12-01"),
        dinnerSkipped: true, // armorBroken + 2000 poison
        workouts: [
          {
            id: "w1",
            timeIso: "2026-12-01T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 20, // +3000
            tonnageKg: 10000, // 13000 * 1.15 = 14950
            xpAwarded: 120,
          },
        ],
      },
      "2026-12-02": {
        ...createEmptyDay("2026-12-02"),
        foods: [
          {
            id: "f1",
            timeIso: "2026-12-02T14:00:00+05:30",
            label: "High Protein OMAD",
            kcal: 1700,
            proteinG: 155, // >= 140g triggers armorBroken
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
            setsCompleted: 18, // +2700
            tonnageKg: 8000, // 10700 * 1.15 = 12305
            xpAwarded: 120,
          },
        ],
        movements: [
          {
            id: "m1",
            timeIso: "2026-12-02T19:00:00+05:30",
            kind: "badminton_1h", // +3500
            label: "1h Badminton",
            grantsFlex: true,
            xpAwarded: 45,
          },
        ],
      },
      "2026-12-03": {
        ...createEmptyDay("2026-12-03"),
        survivalFloorCleared: true, // +1800 since workouts.length === 0
      },
    };

    // Day 1: 14950 + 2000 = 16950
    // Day 2: 12305 + 3500 = 15805
    // Day 3: 1800
    // Total = 34555 -> Kasaka (25000) slain (+250g), Cerberus takes 9555 / 45000
    const raid = computeDungeonRaidState(days, "2026-12-03");
    expect(raid.totalDamageDealt).toBe(34555);
    expect(raid.todayDamageDealt).toBe(1800);
    expect(raid.slainBosses.map((b) => b.id)).toEqual(["kasaka_dungeon"]);
    expect(raid.bossSlayGoldTotal).toBe(250);
    expect(raid.currentBoss.id).toBe("cerberus");
    expect(raid.currentBossDamageDealt).toBe(9555);
    expect(raid.currentBossHpRemaining).toBe(35445);
    expect(raid.demonCastleFloor).toBeGreaterThanOrEqual(10);
    expect(raid.demonCastleFloor).toBeLessThan(25);
    expect(raid.nextBoss?.id).toBe("igris_trial");

    // Slaying all 9 bosses caps at Statue of God with 0 HP remaining and Floor 100
    const totalAllBossHp = DUNGEON_BOSSES.reduce((s, b) => s + b.hpMax, 0);
    const megaDays: Record<string, DayRecord> = {
      "2026-12-05": {
        ...createEmptyDay("2026-12-05"),
        workouts: [
          {
            id: "w_mega",
            timeIso: "2026-12-05T10:00:00+05:30",
            split: "upper_a",
            arena: "cg_gym",
            gateRank: "regular",
            setsCompleted: 10,
            tonnageKg: totalAllBossHp + 50000,
            xpAwarded: 200,
          },
        ],
      },
    };
    const clearedAll = computeDungeonRaidState(megaDays, "2026-12-05");
    expect(clearedAll.slainBosses).toHaveLength(9);
    expect(clearedAll.currentBoss.id).toBe("statue_of_god");
    expect(clearedAll.currentBossHpRemaining).toBe(0);
    expect(clearedAll.currentBossHpPct).toBe(0);
    expect(clearedAll.nextBoss).toBeNull();
    expect(clearedAll.demonCastleFloor).toBe(100);
    expect(clearedAll.bossSlayGoldTotal).toBe(12650);
  });

  it("computes all 4 Multi-Lift Iron Trials accurately", () => {
    const base = useMonarchStore.getState();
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

    expect(trials[0].currentKg).toBe(90.7);
    expect(trials[0].waves.map((w) => w.cleared)).toEqual([true, true, false, false]);

    expect(trials[1].currentKg).toBe(215.3);
    expect(trials[1].waves.map((w) => w.cleared)).toEqual([true, true, true, false]);

    expect(trials[2].currentKg).toBe(168); // 88 + 80
    expect(trials[2].waves.map((w) => w.cleared)).toEqual([true, true, true, false]);

    expect(trials[3].currentKg).toBe(213.5); // 176 + 37.5
    expect(trials[3].waves.map((w) => w.cleared)).toEqual([true, true, true, false]);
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

    // High-fatigue consecutive lifting + short sleep + grinder effort -> CRITICAL
    const strainedDays: Record<string, DayRecord> = {
      "2026-12-03": {
        ...createEmptyDay("2026-12-03"),
        dinnerSkipped: true,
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
      earnedXp: 3500, // Level 15+
      totalPrs: 3,
      days: strainedDays,
    };
    const evolved = computePlayerIdentity(evolvedState, today);
    expect(evolved.jobClass).toBe("Knight Slayer");
    expect(evolved.fatigueScore).toBeGreaterThanOrEqual(75);
    expect(evolved.fatigueBand).toBe("CRITICAL");
    expect(evolved.consecutiveLiftDays).toBe(4);
    expect(evolved.unlockedTitleIds).toContain("wolf_slayer");
    expect(evolved.unlockedTitleIds).toContain("iron_fanged_striker");
    // Gold = bossSlay(250 for kasaka) + 4*50 + 4*40 + 3*60 + 1*25 = 250 + 200 + 160 + 180 + 25 = 815
    expect(evolved.totalGoldEarned).toBe(815);
    expect(evolved.goldBalance).toBe(815);

    // Necromancer at Lv.25+ and Shadow Monarch at Lv.40+
    const necro = computePlayerIdentity({ ...evolvedState, earnedXp: 9000 }, today);
    expect(necro.jobClass).toBe("Necromancer");
    const monarch = computePlayerIdentity({ ...evolvedState, earnedXp: 25000 }, today);
    expect(monarch.jobClass).toBe("Shadow Monarch");
    expect(monarch.unlockedTitleIds).toContain("monarch_of_shadows");
  });

  it("handles equipTitle, setSystemTheme, purchaseStoreItem, gold guards, and Kaisel cumulative steps", () => {
    // Give enough activity to earn 815 Gold (enough for Blood-Red Igris 500g, NOT Shadow Violet 900g)
    useMonarchStore.setState({
      earnedXp: 2800,
      totalPrs: 3,
      days: {
        "2026-12-03": {
          ...createEmptyDay("2026-12-03"),
          dinnerSkipped: true,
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
          dinnerSkipped: true,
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
          dinnerSkipped: true,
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
    expect(SYSTEM_STORE_ITEMS).toHaveLength(7);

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

    // Purchasing Shadow Violet (900g) with 700g fails (insufficient gold guard)
    const tooExpensive = useMonarchStore.getState().purchaseStoreItem("theme_shadow_violet");
    expect(tooExpensive.ok).toBe(false);
    expect(useMonarchStore.getState().goldSpent).toBe(0);

    // Purchasing Blood-Red Igris (500g) succeeds, unlocks & equips theme, and deducts gold
    const buyIgris = useMonarchStore.getState().purchaseStoreItem("theme_blood_igris");
    expect(buyIgris.ok).toBe(true);
    expect(buyIgris.goldBalance).toBe(200);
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

    // STR: Lifts (1 + 1 + 1 + 1 = 4) + Tonnage (2) + PRs & Bench (8) + Allocated (2) = 16
    expect(res.breakdown.STR.sources).toEqual([
      { label: "Lifts", value: 4 },
      { label: "Tonnage", value: 2 },
      { label: "PRs & Bench", value: 8 },
      { label: "Allocated", value: 2 },
    ]);
    expect(res.totals.STR).toBe(16);

    // AGI: Badminton & Cardio ((2 movements + 1 cardio_pool) * 2 = 6) + Steps (2) + Weight Lost (5) + Allocated (1) = 14
    expect(res.breakdown.AGI.sources).toEqual([
      { label: "Badminton & Cardio", value: 6 },
      { label: "Steps", value: 2 },
      { label: "Weight Lost", value: 5 },
      { label: "Allocated", value: 1 },
    ]);
    expect(res.totals.AGI).toBe(14);

    // VIT: OMAD Seals (2 days dinnerSkipped, not double-counted with lateNightsSaved=3) + Protein Days (2) + Recovery (3) + Allocated (3) = 10
    expect(res.breakdown.VIT.sources).toEqual([
      { label: "OMAD Seals", value: 2 },
      { label: "Protein Days", value: 2 },
      { label: "Recovery", value: 3 },
      { label: "Allocated", value: 3 },
    ]);
    expect(res.totals.VIT).toBe(10);

    // INT: Reading (floor(35/15) + 1*5 = 7) + Macro Precision (2) + Good Weeks (1*2 = 2) + Allocated (1) = 12
    expect(res.breakdown.INT.sources).toEqual([
      { label: "Reading", value: 7 },
      { label: "Macro Precision", value: 2 },
      { label: "Good Weeks", value: 2 },
      { label: "Allocated", value: 1 },
    ]);
    expect(res.totals.INT).toBe(12);

    // DSC: Streak (6) + Sweeps & Comebacks (1 + 1 = 2) + Core Consistency (1 legacy + w1 + w2 = 3) + Allocated (4) = 15
    expect(res.breakdown.DSC.sources).toEqual([
      { label: "Streak", value: 6 },
      { label: "Sweeps & Comebacks", value: 2 },
      { label: "Core Consistency", value: 3 },
      { label: "Allocated", value: 4 },
    ]);
    expect(res.totals.DSC).toBe(15);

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

  it("activates dinnerOutMode for Sovereign Feast Pass and restDay for Hunter Recovery Pass", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0));
      const todayKey = getTodayKey();
      useMonarchStore.setState({
        earnedXp: 6000,
        totalPrs: 20,
        days: {
          "2026-12-08": {
            ...createEmptyDay("2026-12-08"),
            dinnerSkipped: true,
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

      const feast = useMonarchStore.getState().purchaseStoreItem("pass_guilt_free_feast");
      expect(feast.ok).toBe(true);
      const afterFeast = useMonarchStore.getState().days[todayKey];
      expect(afterFeast.dinnerOutMode).toBe(true);
      expect(afterFeast.dinnerSkipped).toBe(false);

      const recovery = useMonarchStore.getState().purchaseStoreItem("pass_recovery_spa");
      expect(recovery.ok).toBe(true);
      const afterRecovery = useMonarchStore.getState().days[todayKey];
      expect(afterRecovery.restDay).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
