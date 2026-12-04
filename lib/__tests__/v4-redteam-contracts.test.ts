import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeAuthoritativeReadinessAndFatigue,
  computeIronTrials,
  computePlayerIdentity,
  computeWorkoutBossDamage,
  formatWeaknessTag,
} from "../boss-engine";
import { HUNTER_RANKS, rankAuraRgb } from "../ranks";
import {
  SHADOW_PASSIVES,
  getAllWorkoutCatalogSpecs,
} from "../monarch-catalog";
import {
  DEC1_BBQ_NATION_DATE,
  DEC2_BADMINTON_DATE,
  applyDec1BbqBackfill,
  applyDec2BadmintonBackfill,
  applyNov30Dec2HistoryBackfill,
  computeDailyQuestStatus,
  computeMovementStepEquiv,
  computeV4LevelMigrationDelta,
  createEmptyDay,
  effectiveCrashFloor,
  evaluateShadowExtractions,
  getAmbientShadow,
  getDailyTotals,
  getDistributablePoints,
  getFloorRankBadge,
  getTodayKey,
  isOmadWindowAdhered,
  levelFromMonarchXp,
  migrateV364ToV40,
  questFloorProteinG,
  recomputeExerciseRecordsFromDays,
  useMonarchStore,
  type DayRecord,
  type MonarchPersistedState,
} from "../monarch-store";
import { VOICE_BANNED_PATTERNS, containsBannedVoicePattern } from "../lore-voice";
import { GATE_RANKS } from "../catalog/workouts";
import { compute14DayAdherence, computeSystemTacticalDirective } from "../analytics-engine";
import { resetMonarchPersistence } from "../store/idb-storage";
import {
  STAT_COLORS,
  computeBestHistoricalStreaks,
  computeConsecutiveGoodWeeks,
  computeMonarchStatBreakdown,
  levelFromMonarchXpV3,
  summarizeIntakeWindow,
} from "../store/selectors";

const RESET_BASE = useMonarchStore.getState();

describe("Monarch v4.0 Red-Team Contracts & Data-Safety Suite", () => {
  beforeEach(() => {
    useMonarchStore.setState({
      ...RESET_BASE,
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
      benchBest: { weightKg: 0, reps: 0, e1rm: 0, updatedAt: "2026-11-30" },
      exerciseLogs: {},
      books: [],
      lateNightsSaved: 0,
      statAllocations: {},
      bodyFatPct: null,
      backfilledDec1BbqNation: false,
      backfilledDec2Badminton: false,
      backfilledNov30Dec2History: false,
      shadowStateResetV1: false,
      v4LedgerMigrated: true,
      xpCurveMigratedV4: true,
      extractedShadowIds: ["igris"],
      shadowGrades: { igris: 1 },
      goldSpent: 0,
      goldDebt: 0,
      storePurchases: [],
      consumableWhetstoneCount: 0,
      consumableShadowBannerCount: 0,
      consumableRedGateKeyCount: 0,
      amnestyBlocks: 2,
      breathGuard: { active: false },
      kcalTarget: 1800,
      proteinTargetG: 165,
      stepTarget: 12000,
      readingMinPages: 5,
      days: {},
    });
  });

  it("Contract 1 (B-P1-07): complete delete/undo reverts across workout, food, movement, reading, OMAD, rituals, scale & goldDebt", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0));
      const todayKey = getTodayKey();

      // 1) Toggle daily rituals on -> then off -> exact XP reverted (unified 15 XP flat for water)
      const rW = useMonarchStore.getState().toggleDailyRitual("water");
      expect(rW.done).toBe(true);
      expect(rW.xpAwarded).toBe(15);
      expect(useMonarchStore.getState().earnedXp).toBe(15);
      const rWUndo = useMonarchStore.getState().toggleDailyRitual("water");
      expect(rWUndo.done).toBe(false);
      expect(useMonarchStore.getState().earnedXp).toBe(0);

      // 2) Step water 4/4 (+15 XP) -> step back to 0 (0 XP)
      for (let i = 0; i < 4; i++) useMonarchStore.getState().stepWaterLiters(1);
      expect(useMonarchStore.getState().earnedXp).toBe(15);
      useMonarchStore.getState().stepWaterLiters(1); // cycles 4 -> 0
      expect(useMonarchStore.getState().earnedXp).toBe(0);

      // 3) Scale weight log (+15 XP) -> removeScaleWeight reverts XP & weight
      useMonarchStore.getState().logScaleWeight(112.2, 31.5, null, todayKey);
      expect(useMonarchStore.getState().days[todayKey].scaleWeightKg).toBe(112.2);
      expect(useMonarchStore.getState().earnedXp).toBe(15);
      useMonarchStore.getState().removeScaleWeight(todayKey);
      expect(useMonarchStore.getState().days[todayKey].scaleWeightKg).toBeNull();
      expect(useMonarchStore.getState().earnedXp).toBe(0);

      // 4) Log food + reading + workout + steps + seal OMAD -> claim Daily Quest Sweep
      const bk = useMonarchStore.getState().addBook({
        title: "Clean Code",
        currentPage: 0,
        totalPages: 200,
      });
      useMonarchStore.getState().logBookPage(bk.id, 10);
      useMonarchStore.getState().logCustomFood("OMAD Bowl", 1650, 165, "lunch", todayKey, { fatG: 58 });
      useMonarchStore.getState().logQuickMovement("steps_15k", todayKey);
      useMonarchStore.getState().lockDinnerSkip();
      const woRes = useMonarchStore.getState().completeGateWorkout({
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        setsCompleted: 18,
        spotterConfirmed: true,
        loggedExercises: [
          { key: "cg_bench_heavy", weightKg: 65, reps: 8, isBench: true },
          { key: "hm_pushup", weightKg: 0, reps: 20, isBench: false },
        ],
        exerciseDetails: [
          {
            key: "cg_bench_heavy",
            name: "Flat Barbell Bench Press",
            muscleGroup: "Chest",
            sets: [{ setNumber: 1, weightKg: 65, reps: 8 }],
            bestE1rm: 82.3,
            tonnageKg: 520,
          },
          {
            key: "hm_pushup",
            name: "Countertop Deficit Push-Up",
            muscleGroup: "Chest",
            sets: [{ setNumber: 1, weightKg: 0, reps: 20 }],
            bestE1rm: 20,
            tonnageKg: 0,
          },
        ],
      });
      expect(useMonarchStore.getState().benchBest.e1rm).toBeCloseTo(82.3, 1);
      expect(useMonarchStore.getState().exerciseLogs.hm_pushup.bestWeightKg).toBe(0);
      expect(useMonarchStore.getState().exerciseLogs.hm_pushup.bestReps).toBe(20);

      const sweep = useMonarchStore.getState().claimDailyQuestSweep();
      expect(sweep.xpAwarded).toBeGreaterThanOrEqual(50);

      // Spend gold BEFORE deleting food -> forces goldDebt accrual on food deletion (375 earned -> 305 after del)
      useMonarchStore.setState({ goldSpent: 340 });

      // Delete food -> revokes OMAD seal (drops below floor), revokes Daily Quest Sweep, accrues goldDebt
      const foodId = useMonarchStore.getState().days[todayKey].foods[0].id;
      useMonarchStore.getState().removeFoodEntry(todayKey, foodId);
      const afterFoodDel = useMonarchStore.getState();
      expect(afterFoodDel.days[todayKey].foods).toHaveLength(0);
      expect(afterFoodDel.days[todayKey].dinnerSkipped).toBe(false);
      expect(afterFoodDel.days[todayKey].dailyQuestSweepXpAwarded).toBe(false);
      expect(afterFoodDel.goldDebt).toBeGreaterThan(0);

      // Delete movement steps_15k -> reverts step flags, sets pendingStepReset, & reverts XP
      const mvId = afterFoodDel.days[todayKey].movements[0].id;
      useMonarchStore.getState().removeMovementEntry(todayKey, mvId);
      expect(useMonarchStore.getState().days[todayKey].steps15kAwarded).toBe(false);
      expect(useMonarchStore.getState().days[todayKey].pendingStepReset).toBe(true);

      // Delete reading entry -> reverts book page & readingFloorXpAwarded
      const rdId = useMonarchStore.getState().days[todayKey].readingLogs![0].id;
      useMonarchStore.getState().removeReadingEntry(todayKey, rdId);
      expect(useMonarchStore.getState().books[0].currentPage).toBe(0);
      expect(useMonarchStore.getState().days[todayKey].readingFloorXpAwarded).toBe(false);

      // Delete workout -> clears benchBest & exerciseLogs back to empty
      useMonarchStore.getState().removeWorkoutEntry(todayKey, woRes.workoutId);
      expect(useMonarchStore.getState().benchBest.e1rm).toBe(0);
      expect(useMonarchStore.getState().exerciseLogs.cg_bench_heavy).toBeUndefined();

      // Re-earning gold clears goldDebt cleanly without double-penalizing goldBalance
      useMonarchStore.setState({ goldSpent: 120, goldDebt: 120 });
      useMonarchStore.getState().logCustomFood("Recovery OMAD", 1650, 165, "lunch", todayKey, { fatG: 58 });
      useMonarchStore.getState().lockDinnerSkip();
      useMonarchStore.getState().completeGateWorkout({
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        setsCompleted: 12,
        spotterConfirmed: true,
        loggedExercises: [{ key: "cg_bench_heavy", weightKg: 60, reps: 8, isBench: true }],
      });
      const afterReEarn = useMonarchStore.getState();
      const reEarnId = computePlayerIdentity(afterReEarn);
      expect(reEarnId.totalGoldEarned).toBeGreaterThanOrEqual(120);
      expect(afterReEarn.goldDebt).toBe(0);
      expect(reEarnId.goldBalance).toBe(
        Math.max(0, reEarnId.totalGoldEarned - (afterReEarn.goldSpent ?? 0))
      );

      // setTodayDinnerOutMode(true) & unsealOmad revert earlySealXpAwarded, omadSealedAtIso & lateNightsSaved cleanly
      useMonarchStore.getState().setTodayDinnerOutMode(true);
      const afterDinnerOut = useMonarchStore.getState();
      expect(afterDinnerOut.days[todayKey].dinnerOutMode).toBe(true);
      expect(afterDinnerOut.days[todayKey].dinnerSkipped).toBe(false);
      expect(afterDinnerOut.days[todayKey].earlySealXpAwarded).toBe(false);
      expect(afterDinnerOut.days[todayKey].omadSealedAtIso).toBeUndefined();
      expect(afterDinnerOut.lateNightsSaved).toBe(0);

      useMonarchStore.getState().setTodayDinnerOutMode(false);
      useMonarchStore.getState().lockDinnerSkip();
      expect(useMonarchStore.getState().days[todayKey].dinnerSkipped).toBe(true);
      useMonarchStore.getState().unsealOmad(todayKey);
      expect(useMonarchStore.getState().days[todayKey].dinnerSkipped).toBe(false);
      expect(useMonarchStore.getState().lateNightsSaved).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Contract 2: Nov 30 & Dec 2 backfill & migrateV364ToV40 preserve all 12 lifts while resetting synthetic 50x15=75", () => {
    // Case A: Synthetic 50x15=75 with ZERO epoch bench workouts -> reset to 0
    const syntheticV3: MonarchPersistedState = {
      ...RESET_BASE,
      v4LedgerMigrated: false,
      xpCurveMigratedV4: false,
      kcalTarget: 1450,
      extractedShadowIds: ["igris", "tank", "iron"],
      benchBest: { weightKg: 50, reps: 15, e1rm: 75, updatedAt: "2026-11-30" },
      exerciseLogs: {},
      days: {},
    };
    const migratedA = migrateV364ToV40(syntheticV3);
    expect(migratedA.benchBest.e1rm).toBe(0);
    expect(migratedA.kcalTarget).toBe(1650);
    expect(migratedA.extractedShadowIds).toEqual(["igris", "iron"]);
    expect(SHADOW_PASSIVES.some((s) => (s.id as string) === "tank")).toBe(false);

    // Case B: v3.6.4 snapshot with wo_94290b99 & wo_937884ab missing exercises[] -> backfills 12 lifts & keeps 60x8=76
    const legacySnapshot: MonarchPersistedState = {
      ...RESET_BASE,
      v4LedgerMigrated: false,
      xpCurveMigratedV4: false,
      benchBest: { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-11-30" },
      exerciseLogs: {},
      days: {
        "2026-11-30": {
          ...createEmptyDay("2026-11-30"),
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
              xpAwarded: 175,
            },
          ],
        },
        "2026-12-02": {
          ...createEmptyDay("2026-12-02"),
          workouts: [
            {
              id: "wo_937884ab",
              timeIso: "2026-12-02T15:06:39.616Z",
              split: "lower_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 18,
              xpAwarded: 120,
            },
          ],
        },
      },
    };
    const migratedB = migrateV364ToV40(legacySnapshot);
    expect(migratedB.days["2026-11-30"].workouts[0].exercises).toHaveLength(7);
    expect(migratedB.days["2026-12-02"].workouts[0].exercises).toHaveLength(5);
    const recomputed = recomputeExerciseRecordsFromDays(migratedB.days);
    expect(Object.keys(recomputed.exerciseLogs)).toHaveLength(12);
    expect(recomputed.benchBest.e1rm).toBe(76);
  });

  it("Contract 3: xpCurveMigratedV4 preserves exact level & progress % proportionally into legacyXp without double-applying", () => {
    const oldXp = 2368;
    const v3Info = levelFromMonarchXpV3(oldXp);
    const v3Pct = (v3Info.xpIntoLevel / v3Info.currentLevelXp) * 100;
    const delta = computeV4LevelMigrationDelta(oldXp);
    const migratedTotal = oldXp + delta;
    const v4Info = levelFromMonarchXp(migratedTotal);
    expect(v4Info.level).toBe(v3Info.level);
    expect(Math.abs(v4Info.progress - v3Pct)).toBeLessThanOrEqual(2);
    expect(getDistributablePoints(v4Info.level, 0)).toBe(v4Info.level * 3);

    const stateOnce = migrateV364ToV40({
      ...RESET_BASE,
      v4LedgerMigrated: false,
      xpCurveMigratedV4: undefined as unknown as boolean,
      legacyXp: 0,
      earnedXp: oldXp,
      days: {},
    });
    expect(stateOnce.xpCurveMigratedV4).toBe(true);
    expect(stateOnce.legacyXp).toBe(delta);

    const stateTwice = migrateV364ToV40(stateOnce);
    expect(stateTwice.legacyXp).toBe(delta);

    // Real Zustand persist merge on a raw persisted v3.6.4 snapshot omitting xpCurveMigratedV4
    const persistOpts = useMonarchStore.persist.getOptions();
    const rawV364Persisted = {
      legacyXp: 0,
      earnedXp: oldXp,
      days: {},
    } as Partial<MonarchPersistedState>;
    const mergedState = persistOpts.merge!(rawV364Persisted, RESET_BASE);
    expect(mergedState.xpCurveMigratedV4).toBe(false);
    useMonarchStore.setState(mergedState);
    useMonarchStore.getState().applyMigrationsIfNeeded();
    expect(useMonarchStore.getState().xpCurveMigratedV4).toBe(true);
    expect(useMonarchStore.getState().legacyXp).toBe(delta);
  });

  it("Contract 4: Spotter gate (>= 80 kg || >= 85% e1RM) & Whetstone 4-gate atomicity", () => {
    useMonarchStore.setState({
      benchBest: { weightKg: 0, reps: 0, e1rm: 0, updatedAt: "2026-11-30" },
      consumableWhetstoneCount: 1,
    });

    // Bench 80kg x 5 WITHOUT spotterConfirmed -> blocks PR badge, benchBest, Iron Trials, Vulcan shadow & Iron Fanged Striker
    const soloHeavy = useMonarchStore.getState().completeGateWorkout({
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 18,
      effort: "grinder",
      useWhetstone: true,
      loggedExercises: [{ key: "cg_bench_heavy", weightKg: 80, reps: 5, isBench: true }],
    });
    expect(soloHeavy.isPr).toBe(false);
    const soloState = useMonarchStore.getState();
    expect(soloState.benchBest.e1rm).toBe(0);
    expect(soloState.exerciseLogs.cg_bench_heavy.spotterConfirmed).toBe(false);
    expect(soloState.exerciseLogs.cg_bench_heavy.bestWeightKg).toBe(0);
    expect(soloState.consumableWhetstoneCount).toBe(1);
    expect(computeIronTrials(soloState)[0].currentKg).toBe(0);
    expect(computePlayerIdentity(soloState).unlockedTitleIds).not.toContain("iron_fanged_striker");
    expect(evaluateShadowExtractions(soloState).extractedIds).not.toContain("vulcan");

    // Seed verified 60x8=76 then test >=85% e1RM WITH spotterConfirmed & fatigued Whetstone gate block
    useMonarchStore.setState({
      benchBest: { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-11-30" },
      consumableWhetstoneCount: 1,
    });
    const fatiguedHeavy = useMonarchStore.getState().completeGateWorkout({
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 3,
      effort: "fatigued",
      spotterConfirmed: true,
      useWhetstone: true,
      loggedExercises: [{ key: "cg_bench_heavy", weightKg: 67.5, reps: 6, isBench: true }],
    });
    expect(fatiguedHeavy.isPr).toBe(true);
    expect(useMonarchStore.getState().consumableWhetstoneCount).toBe(1);

    // Clean 4-gate on fresh day (>= 4 sets, non-fatigued, non-CRITICAL readiness, spotterConfirmed) consumes Whetstone (+15%)
    useMonarchStore.setState({
      days: {},
      benchBest: { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-11-30" },
      consumableWhetstoneCount: 1,
    });
    const spottedClean = useMonarchStore.getState().completeGateWorkout({
      split: "upper_a",
      arena: "cg_gym",
      gateRank: "regular",
      setsCompleted: 18,
      effort: "solid",
      spotterConfirmed: true,
      useWhetstone: true,
      loggedExercises: [{ key: "cg_bench_heavy", weightKg: 80, reps: 5, isBench: true }],
    });
    expect(spottedClean.isPr).toBe(true);
    expect(useMonarchStore.getState().benchBest.e1rm).toBe(93.3);
    expect(useMonarchStore.getState().consumableWhetstoneCount).toBe(0);
  });

  it("Contract 5: Armor Break, OMAD Seal, D-Rank Floor badge & Calorie Bank enforce nutrition science floors", () => {
    const todayKey = getTodayKey();
    useMonarchStore.setState({
      days: {
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          foods: [
            {
              id: "f_crash",
              timeIso: "2026-12-01T14:00:00+05:30",
              label: "Ultra-low PSMF",
              kcal: 1200, // below 1500 effectiveCrashFloor
              proteinG: 165,
              fatG: 55,
              multiplier: 1,
            },
          ],
          dinnerSkipped: true,
        },
        [todayKey]: {
          ...createEmptyDay(todayKey),
          activeFlexKcal: 250, // activeFlex 250 raises effectiveCrashFloor = 1500 + 150 = 1650
          foods: [
            {
              id: "f_lowfat",
              timeIso: `${todayKey}T14:00:00+05:30`,
              label: "Zero Fat Meal",
              kcal: 1550, // below 1650 effectiveCrashFloor AND fat < 50g
              proteinG: 165,
              fatG: 20,
              multiplier: 1,
            },
          ],
        },
      },
    });

    const crashDay = useMonarchStore.getState().days["2026-12-01"];
    expect(effectiveCrashFloor(crashDay)).toBe(1500);
    expect(effectiveCrashFloor(useMonarchStore.getState().days[todayKey])).toBe(1650);
    expect(isOmadWindowAdhered(crashDay, 1800)).toBe(false);

    // lockDinnerSkip blocked below debloat floor / <50g fat
    const blockedLock = useMonarchStore.getState().lockDinnerSkip();
    expect(blockedLock.xpAwarded).toBe(0);
    expect(useMonarchStore.getState().days[todayKey].dinnerSkipped).toBe(false);

    // Armor break locked strictly at INTACT when meal is below effectiveCrashFloor (even if protein >= 140g)
    const dmg = computeWorkoutBossDamage(
      {
        id: "wo_c",
        timeIso: `${todayKey}T10:00:00+05:30`,
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        setsCompleted: 18,
        tonnageKg: 6000,
        xpAwarded: 120,
      },
      { day: crashDay, kcalTarget: 1800, proteinTargetG: 165 }
    );
    expect(dmg.armorTier).toBe("INTACT");
    expect(dmg.armorBroken).toBe(false);

    // Quest protein floor & Floor Rank Badge & Closed-Day Bank checks
    expect(questFloorProteinG(165)).toBe(150);
    expect(getFloorRankBadge(15, 0).label).toBe("D-RANK");
    expect(getFloorRankBadge(100, 2).label).toBe("ARCHITECT · CYCLE 2");
    const bank = summarizeIntakeWindow(
      {
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          foods: [{ id: "fb1", timeIso: "2026-12-01T14:00:00Z", label: "Low", kcal: 900, proteinG: 90, multiplier: 1 }],
        },
      },
      "2026-12-05",
      7,
      1800
    );
    expect(bank.carryoverCreditKcal).toBeLessThanOrEqual(350);
  });

  it("Contract 6: Authoritative Readiness smooth rest recovery (-1.5/d), cold-start (90/10), & low_mana_rir2 1.0x DMG", () => {
    // Cold start -> 90/10 FRESH
    const cold = computeAuthoritativeReadinessAndFatigue({ days: {} }, new Date(2026, 11, 5, 12, 0, 0));
    expect(cold.readinessScore).toBe(90);
    expect(cold.fatigueScore).toBe(10);
    expect(cold.fatigueBand).toBe("FRESH");

    // High ACWR + sleep debt + restDay -> restDay only decays smoothly (-1.5/d), NEVER wipes fatigue to 0
    const taxedDays: Record<string, DayRecord> = {
      "2026-12-01": {
        ...createEmptyDay("2026-12-01"),
        sleepHours: 4.5,
        workouts: [{ id: "w1", timeIso: "2026-12-01T10:00:00Z", split: "upper_a", arena: "cg_gym", gateRank: "regular", setsCompleted: 24, effort: "fatigued", xpAwarded: 120 }],
      },
      "2026-12-02": {
        ...createEmptyDay("2026-12-02"),
        restDay: true,
        sleepHours: 5.0,
      },
    };
    const taxed = computeAuthoritativeReadinessAndFatigue({ days: taxedDays }, new Date(2026, 11, 2, 12, 0, 0));
    expect(taxed.fatigueScore).toBeGreaterThan(20);

    // low_mana_rir2 ignores CRITICAL 0.75x penalty and earns 1.0x normalized damage
    const deloadDmg = computeWorkoutBossDamage(
      {
        id: "wd",
        timeIso: "2026-12-02T10:00:00Z",
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "low_mana_rir2",
        setsCompleted: 8,
        tonnageKg: 4000,
        xpAwarded: 90,
      },
      { fatigueBand: "CRITICAL", extractedShadowIds: [] }
    );
    expect(deloadDmg.meta.fatigueMult).toBe(1);
    expect(deloadDmg.meta.overloadMult).toBe(1);
    expect(deloadDmg.damage).toBe(Math.round((4000 + 8 * 150) * 1.22));
  });

  it("Contract 8: Loop 4 Scoped XP, Bellion PR Slice, Food/Cardio Caps, Independent Floor & Shadow Guard Night Lock", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 23, 30, 0));
      const todayKey = getTodayKey();

      // Build an active streak for >1.0x comboMultiplier
      const streakDays: Record<string, DayRecord> = {};
      for (let d = 5; d <= 9; d++) {
        const dk = `2026-12-0${d}`;
        streakDays[dk] = {
          ...createEmptyDay(dk),
          survivalFloorCleared: true,
        };
      }
      streakDays[todayKey] = createEmptyDay(todayKey);
      useMonarchStore.setState({
        days: streakDays,
        earnedXp: 175, // matches 5 prior streak days * 35 floor XP in minXp floor
        weightEma: 96, // unlocks Bellion (< 100 kg)
        bestWeightEma: 96,
        extractedShadowIds: ["igris", "bellion"],
        exerciseLogs: {
          cg_inc_curl: {
            exerciseId: "cg_inc_curl",
            lastWeightKg: 10,
            lastReps: 10,
            bestWeightKg: 10,
            bestReps: 10,
            bestE1rm: 13.3,
            lastDate: "2026-12-08",
            sessionsCount: 1,
          },
          cg_bench_heavy: {
            exerciseId: "cg_bench_heavy",
            lastWeightKg: 60,
            lastReps: 8,
            bestWeightKg: 60,
            bestReps: 8,
            bestE1rm: 76,
            spotterConfirmed: true,
            lastDate: "2026-12-08",
            sessionsCount: 1,
          },
          cg_leg_press: {
            exerciseId: "cg_leg_press",
            lastWeightKg: 100,
            lastReps: 10,
            bestWeightKg: 100,
            bestReps: 10,
            bestE1rm: 133.3,
            lastDate: "2026-12-08",
            sessionsCount: 1,
          },
          cg_bb_row: {
            exerciseId: "cg_bb_row",
            lastWeightKg: 60,
            lastReps: 8,
            bestWeightKg: 60,
            bestReps: 8,
            bestE1rm: 76,
            lastDate: "2026-12-08",
            sessionsCount: 1,
          },
        },
        benchBest: { weightKg: 60, reps: 8, e1rm: 76, updatedAt: "2026-12-08" },
      });

      // Micro-actions must remain FLAT (no combo multiplier) + 60 XP/day food slot cap + 50 XP Abs Raid once/day
      const bBefore = useMonarchStore.getState().earnedXp;
      const w4 = useMonarchStore.getState().stepWaterLiters(4);
      expect(w4.xpAwarded).toBe(15);
      const bk = useMonarchStore.getState().addBook({ title: "DDIA", currentPage: 0 });
      const rd = useMonarchStore.getState().logBookPage(bk.id, 6);
      expect(rd.xpAwarded).toBe(25);
      const f1 = useMonarchStore.getState().logCustomFood("Meal 1", 400, 40, "lunch", todayKey);
      const f2 = useMonarchStore.getState().logCustomFood("Meal 2", 400, 40, "lunch", todayKey);
      const f3 = useMonarchStore.getState().logCustomFood("Meal 3", 400, 40, "dinner", todayKey);
      const f4 = useMonarchStore.getState().logCustomFood("Meal 4", 200, 20, "seal", todayKey);
      expect([f1.xpAwarded, f2.xpAwarded, f3.xpAwarded, f4.xpAwarded]).toEqual([20, 20, 20, 0]);
      const absRes = useMonarchStore.getState().logFoodPreset("abs_omad_raid", 1, "seal", todayKey);
      expect(absRes.xpAwarded).toBe(50);
      expect(useMonarchStore.getState().days[todayKey].gluttonyRaidAwarded).toBe(true);

      // Removing last isAbsRaid clears gluttonyRaidAwarded & dinnerSkipped even if other meals remain
      useMonarchStore.setState((s) => ({
        days: {
          ...s.days,
          [todayKey]: {
            ...s.days[todayKey],
            dinnerSkipped: true,
            earlySealXpAwarded: false,
          },
        },
      }));
      const absFoodId = useMonarchStore.getState().days[todayKey].foods.find((f) => f.isAbsRaid)!.id;
      useMonarchStore.getState().removeFoodEntry(todayKey, absFoodId);
      expect(useMonarchStore.getState().days[todayKey].gluttonyRaidAwarded).toBe(false);
      expect(useMonarchStore.getState().days[todayKey].dinnerSkipped).toBe(false);

      // Non-step cardio daily bestCardioXp cap
      const mv1 = useMonarchStore.getState().logQuickMovement("badminton_1h", todayKey);
      const mv2 = useMonarchStore.getState().logQuickMovement("badminton_2h", todayKey);
      expect(mv1.xpAwarded).toBeGreaterThan(0);
      expect(mv2.xpAwarded).toBeGreaterThan(0);
      const xpAfterCardio = useMonarchStore.getState().earnedXp;
      expect(xpAfterCardio - bBefore).toBe(15 + 25 + 60 + mv1.xpAwarded + mv2.xpAwarded);

      // Independent Survival Floor survives workout log + delete on same day
      const sf = useMonarchStore.getState().clearSurvivalFloor();
      expect(sf.xpAwarded).toBeGreaterThanOrEqual(50);
      expect(useMonarchStore.getState().days[todayKey].independentSurvivalFloor).toBe(true);

      // Bellion 2x doubles ONLY PR XP slice, caps <= 2 PRs, rejects accessory / >12-rep / micro-gain / weightKg=0 PRs
      const prSession = useMonarchStore.getState().completeGateWorkout({
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        setsCompleted: 12,
        spotterConfirmed: true,
        loggedExercises: [
          { key: "cg_inc_curl", weightKg: 15, reps: 10 }, // accessory -> NO PR
          { key: "cg_bench_heavy", weightKg: 60.25, reps: 8, isBench: true }, // < 1% gain -> NO PR
          { key: "cg_bench_heavy", weightKg: 67.5, reps: 6, isBench: true }, // valid bench PR (+75 * 2 * combo)
          { key: "cg_leg_press", weightKg: 110, reps: 10 }, // valid primary compound PR (+25 * 2 * combo)
          { key: "cg_bb_row", weightKg: 70, reps: 8 }, // 3rd PR capped out at <= 2
          { key: "hm_pushup", weightKg: 0, reps: 25 }, // weightKg=0 -> NO PR
        ],
      });
      expect(prSession.prsHit).toBe(2);
      expect(prSession.xpAwarded).toBeLessThan(Math.round((100 + 100) * 1.25 * 2));

      // Removing workout preserves independentSurvivalFloor
      useMonarchStore.getState().removeWorkoutEntry(todayKey, prSession.workoutId);
      expect(useMonarchStore.getState().days[todayKey].survivalFloorCleared).toBe(true);

      // Shadow Guard stays active 22:00-03:59 even when OMAD sealed; Protein Floor includes " · Floor OK"
      const sealedNightDay: DayRecord = {
        ...createEmptyDay(todayKey),
        dinnerSkipped: true,
        foods: [
          {
            id: "f_s",
            timeIso: `${todayKey}T14:00:00+05:30`,
            label: "OMAD",
            kcal: 1650,
            proteinG: 165,
            fatG: 55,
            multiplier: 1,
          },
        ],
      };
      const ambientNight = getAmbientShadow(
        {
          ...useMonarchStore.getState(),
          days: { [todayKey]: sealedNightDay },
        },
        new Date(2026, 11, 10, 23, 30, 0)
      );
      expect(ambientNight?.title).toMatch(/shadow guard/i);

      const protStatus = computeDailyQuestStatus(
        sealedNightDay,
        getDailyTotals(sealedNightDay, 1800, 165),
        5,
        12000
      );
      expect(protStatus.items.find((q) => q.id === "protein")?.progress).toContain("· Floor OK");

      // Class A walk does not double-count sportStepEquiv when pedometer is active
      const classADay: DayRecord = {
        ...createEmptyDay(todayKey),
        samsungSteps: 9000,
        movements: [
          {
            id: "mv_w",
            timeIso: `${todayKey}T07:00:00+05:30`,
            kind: "brisk_walk",
            label: "Brisk Walk",
            grantsFlex: false,
            xpAwarded: 20,
          },
        ],
      };
      expect(computeMovementStepEquiv(classADay).sportStepEquiv).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Contract 7: Hardware Truth + Zero banned Unicode (U+2014/U+2013/U+2190..2194) & Zero AI-slop voice patterns", () => {
    const cgSpecs = getAllWorkoutCatalogSpecs().filter((s) => s.arena === "cg_gym");
    expect(cgSpecs.length).toBeGreaterThan(20);
    expect(cgSpecs.some((e) => /pec\s*deck|incline barbell|deficit push/i.test(e.ex.name))).toBe(false);
    expect(VOICE_BANNED_PATTERNS.length).toBeGreaterThanOrEqual(5);
    expect(containsBannedVoicePattern("No guilt here, push Tank today!")).toBe(true);

    const rootDir = path.resolve(__dirname, "../..");
    const filesToScan = [
      "lib/store/types.ts",
      "lib/store/idb-storage.ts",
      "lib/store/ledger-sync.ts",
      "lib/store/hc-sync.ts",
      "lib/store/selectors.ts",
      "lib/boss-engine.ts",
      "lib/weight-engine.ts",
      "lib/analytics-engine.ts",
      "lib/catalog/workouts.ts",
      "lib/catalog/foods.ts",
      "lib/catalog/lore.ts",
      "lib/monarch-catalog.ts",
      "lib/monarch-store.ts",
      "lib/lore-voice.ts",
      "lib/ranks.ts",
      "lib/vfx-bus.ts",
      "lib/use-today-key.ts",
      "lib/native-bridge.ts",
      "lib/sounds.ts",
      "components/vfx/vfx-types.ts",
      "components/vfx/MonarchVfxCanvas.tsx",
      "components/vfx/BossAuraCanvas.tsx",
    ];

    const forbiddenUnicode = /[\u2014\u2013\u2190\u2192\u2194]/;
    for (const rel of filesToScan) {
      const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
      expect(content, `${rel} contains banned Unicode punctuation`).not.toMatch(forbiddenUnicode);
    }
  });

  it("Contract 9: Loop 5 Red-Team regression suite (ranks, AGI step-filter, >12w cap, bestActiveStreak, backfill fatG, targetDateKey backfill, persistence wipe, weakness tags)", async () => {
    // 1. rankAuraRgb resolves BOTH rank titles ("D-Rank") and glow keys ("teal") without hitting E-Rank fallback
    expect(rankAuraRgb("D-Rank")).toBe(rankAuraRgb("teal"));
    expect(rankAuraRgb("C-Rank")).toBe(rankAuraRgb("blue"));
    expect(rankAuraRgb("Shadow Monarch")).toBe(rankAuraRgb("purple"));
    expect(HUNTER_RANKS.some((r) => /#4A5568|#463671/i.test(r.color))).toBe(false);
    expect(HUNTER_RANKS.map((r) => r.benefit).join(" ")).not.toMatch(
      /Phoenix Protocol|Monarch Weekly Debrief|Grade IV|Emergency Gate/i
    );

    // 2. STAT_COLORS keeps high-contrast accessible hues
    expect(STAT_COLORS.INT).toBe("#60A5FA");
    expect(STAT_COLORS.STR).toBe("#F87171");
    expect(STAT_COLORS.DSC).toBe("#C084FC");

    // 3. AGI excludes steps_10k / steps_15k from Badminton & Cardio qualifying sessions
    const stepOnlyStats = computeMonarchStatBreakdown({
      ...useMonarchStore.getState(),
      days: {
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          movements: [
            {
              id: "m_step1",
              timeIso: "2026-12-01T18:00:00+05:30",
              kind: "steps_10k",
              label: "10k Steps",
              grantsFlex: false,
              xpAwarded: 20,
            },
            {
              id: "m_step2",
              timeIso: "2026-12-01T21:00:00+05:30",
              kind: "steps_15k",
              label: "15k Steps",
              grantsFlex: true,
              xpAwarded: 40,
            },
          ],
        },
      },
    });
    expect(
      stepOnlyStats.breakdown.AGI.sources.find((s) => s.label === "Badminton & Cardio")
    ).toBeUndefined();

    // 4. computeConsecutiveGoodWeeks is NOT capped at w < 12 (verify 15 consecutive Mondays)
    const manyWeeksDays: Record<string, DayRecord> = {};
    const startMon = new Date("2026-08-24T12:00:00+05:30");
    for (let w = 0; w < 15; w++) {
      for (let d = 0; d < 3; d++) {
        const dt = new Date(startMon.getTime() + (w * 7 + d) * 86400_000);
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, "0");
        const day = String(dt.getDate()).padStart(2, "0");
        const key = `${y}-${m}-${day}`;
        manyWeeksDays[key] = {
          ...createEmptyDay(key),
          survivalFloorCleared: true,
          samsungSteps: 10000,
          foods: [
            {
              id: `f_${key}`,
              timeIso: `${key}T14:00:00+05:30`,
              label: "OMAD",
              kcal: 1650,
              proteinG: 150,
              fatG: 55,
              multiplier: 1,
            },
          ],
        };
      }
    }
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-05T12:00:00+05:30"));
      expect(computeConsecutiveGoodWeeks(manyWeeksDays)).toBe(15);

      // 5. bestActiveStreak scans epoch history cleanly on Dec 5 when Nov 30 - Dec 2 were active
      const seeded = applyNov30Dec2HistoryBackfill(
        applyDec2BadmintonBackfill(
          applyDec1BbqBackfill({
            ...useMonarchStore.getState(),
            backfilledDec1BbqNation: false,
            backfilledDec2Badminton: false,
            backfilledNov30Dec2History: false,
            bestActiveStreak: 0,
            days: {},
          }),
          new Date("2026-12-03T09:00:00+05:30")
        )
      );
      expect(computeBestHistoricalStreaks(seeded.days).bestActiveStreak).toBe(3);
      expect(seeded.bestActiveStreak).toBeGreaterThanOrEqual(3);
      expect(
        (seeded.days[DEC1_BBQ_NATION_DATE]?.foods ?? []).every((f) => (f.fatG ?? 0) > 0)
      ).toBe(true);
      expect(
        (seeded.days[DEC2_BADMINTON_DATE]?.foods ?? []).some((f) => (f.fatG ?? 0) > 0)
      ).toBe(true);

      // 6. Backfill Reading into pastDateKey: flat +25 XP, preserveCurrentPage, removeReadingEntry clears readingFocusPrimed
      useMonarchStore.setState({
        ...useMonarchStore.getState(),
        earnedXp: 0,
        goldDebt: 0,
        readingMinPages: 5,
        books: [
          {
            id: "bk_test",
            title: "Test Tome",
            currentPage: 50,
            totalPages: 300,
            status: "reading",
            startedAtIso: "2026-11-30T10:00:00Z",
          },
        ],
        days: {
          "2026-12-03": createEmptyDay("2026-12-03"),
          "2026-12-04": createEmptyDay("2026-12-04"),
        },
      });
      const readRes = useMonarchStore.getState().logBookPagesDelta("bk_test", 10, "2026-12-03", {
        preserveCurrentPage: true,
      });
      expect(readRes.xpAwarded).toBe(25);
      expect(useMonarchStore.getState().books[0]?.currentPage).toBe(50);
      expect(useMonarchStore.getState().days["2026-12-03"]?.readingFocusPrimed).toBe(true);
      const entryId = useMonarchStore.getState().days["2026-12-03"]?.readingLogs?.[0]?.id;
      expect(entryId).toBeTruthy();
      useMonarchStore.getState().removeReadingEntry("2026-12-03", entryId!);
      expect(useMonarchStore.getState().days["2026-12-03"]?.readingFocusPrimed).toBe(false);
      // B-P1-07: Undoing a preserveCurrentPage backfill MUST NOT shift book.currentPage backward
      expect(useMonarchStore.getState().books[0]?.currentPage).toBe(50);

      // Even on a finished tome, undoing a preserved backfill must preserve 300/300 & finished status
      useMonarchStore.setState({
        books: useMonarchStore.getState().books.map((b) =>
          b.id === "bk_test" ? { ...b, currentPage: 300, status: "finished" } : b
        ),
      });
      useMonarchStore.getState().logBookPagesDelta("bk_test", 12, "2026-12-03", {
        preserveCurrentPage: true,
      });
      const finEntryId = useMonarchStore.getState().days["2026-12-03"]?.readingLogs?.[0]?.id;
      expect(finEntryId).toBeTruthy();
      useMonarchStore.getState().removeReadingEntry("2026-12-03", finEntryId!);
      expect(useMonarchStore.getState().books[0]?.currentPage).toBe(300);
      expect(useMonarchStore.getState().books[0]?.status).toBe("finished");

      // 7. repeatYesterdayMeals(targetDateKey) + logCustomFood + clearPenaltyQuest goldDebt sync
      useMonarchStore
        .getState()
        .logCustomFood("Dec 3 Feast", 1600, 155, "lunch", "2026-12-03", { fatG: 55 });
      const rep = useMonarchStore.getState().repeatYesterdayMeals("2026-12-04");
      expect(rep.count).toBe(1);
      expect(useMonarchStore.getState().days["2026-12-04"]?.foods).toHaveLength(1);
      expect(useMonarchStore.getState().goldDebt).toBeGreaterThanOrEqual(0);

      // 7b. VIT registers 1st valid OMAD Seal & Protein Floor day, normalizedTotals scales cleanly,
      // compute14DayAdherence enforces isOmadWindowAdhered, & backdated logs sync bestActiveStreak
      const earlyBreakdown = computeMonarchStatBreakdown(seeded);
      expect(earlyBreakdown.totals.VIT).toBeGreaterThanOrEqual(2);
      expect(earlyBreakdown.normalizedTotals.STR).toBeGreaterThanOrEqual(60);

      const earlyAdh = compute14DayAdherence(seeded.days, 1800, 165, 12000, new Date("2026-12-05T12:00:00+05:30"));
      expect(earlyAdh.omadSealedDays).toBe(1);

      useMonarchStore.setState({
        ...useMonarchStore.getState(),
        bestActiveStreak: 0,
        days: {
          "2026-11-30": { ...createEmptyDay("2026-11-30"), survivalFloorCleared: true },
          "2026-12-01": { ...createEmptyDay("2026-12-01"), survivalFloorCleared: true },
          "2026-12-04": createEmptyDay("2026-12-04"),
          "2026-12-05": createEmptyDay("2026-12-05"),
        },
      });
      useMonarchStore.getState().logNightBridge("2026-12-02");
      expect(useMonarchStore.getState().bestActiveStreak).toBeGreaterThanOrEqual(3);

      // 7c. GATE_RANKS concise label & IGRIS Shadow Guard copy fit mobile viewport without ellipsis
      expect(GATE_RANKS.every((rk) => rk.label.length <= 18)).toBe(true);
      vi.setSystemTime(new Date("2026-12-05T23:00:00+05:30"));
      const nightDir = computeSystemTacticalDirective(useMonarchStore.getState(), new Date());
      expect(nightDir?.id).toBe("shadow_guard");
      expect((nightDir?.body ?? "").length).toBeLessThanOrEqual(68);
    } finally {
      vi.useRealTimers();
    }

    // 8. formatWeaknessTag humanizes every snake_case weakness tag
    expect(formatWeaknessTag("split_weakness")).toBe("Upper A / U+L A");
    expect(formatWeaknessTag("omad_weakness")).toBe("OMAD Window");
    expect(formatWeaknessTag("forge_compound")).toBe("Bench / Heavy Row");
    expect(formatWeaknessTag("jeju_precision")).toBe("Cardio / RDL / Thrust");

    // 9. computeIronTrials applies 85% running e1RM spotter gate on unspotted sets below 80kg when peak ~80
    const benchTrial = computeIronTrials({
      exerciseLogs: {},
      days: {
        "2026-12-01": {
          ...createEmptyDay("2026-12-01"),
          workouts: [
            {
              id: "w_unspotted_85",
              timeIso: "2026-12-01T10:00:00+05:30",
              split: "upper_a",
              arena: "cg_gym",
              gateRank: "regular",
              setsCompleted: 3,
              benchWeightKg: 72.5,
              benchReps: 5,
              e1rm: 84.6,
              exercises: [
                {
                  key: "cg_bench_heavy",
                  name: "Heavy Bench Press",
                  muscleGroup: "Chest",
                  sets: [{ setNumber: 1, weightKg: 72.5, reps: 5 }],
                  bestE1rm: 84.6,
                  tonnageKg: 362.5,
                },
              ],
              spotterConfirmed: false,
              xpAwarded: 120,
            },
          ],
        },
      },
      benchBest: { weightKg: 65, reps: 5, e1rm: 75.8, updatedAt: "2026-11-30" },
    }).find((t) => t.id === "vulcan_push");
    expect(benchTrial?.spotterLocked).toBe(true);
    expect(benchTrial?.currentRollingKg).toBe(75.8);

    // 10. resetMonarchPersistence clears monarch-v2-state and deletes monarch-system-v2
    const removedKeys: string[] = [];
    const deletedDbs: string[] = [];
    const origWindow = (globalThis as { window?: unknown }).window;
    const origIdb = (globalThis as { indexedDB?: unknown }).indexedDB;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          removeItem: (k: string) => removedKeys.push(k),
        },
      },
    });
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      value: {
        deleteDatabase: (name: string) => {
          deletedDbs.push(name);
          const req: { onsuccess?: () => void } = {};
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
      },
    });
    try {
      await resetMonarchPersistence();
      expect(removedKeys).toContain("monarch-v2-state");
      expect(deletedDbs).toContain("monarch-system-v2");
    } finally {
      Object.defineProperty(globalThis, "window", { configurable: true, value: origWindow });
      Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: origIdb });
    }
  });
});
