import { beforeEach, describe, expect, it, vi } from "vitest";
import { FOOD_PRESETS, resolveHebeOrderPresets } from "../catalog/foods";
import { parseFoodInput } from "../food-parser";
import { computeSystemTacticalDirective } from "../analytics-engine";
import {
  computeDailyQuestStatus,
  getDailyTotals,
  getTodayKey,
  summarizeIntakeWindow,
} from "../store/selectors";
import { useMonarchStore } from "../monarch-store";

const BASE_STATE = useMonarchStore.getState();

describe("Monarch v4.2.0 Real-World Food System, Protein Bridge & Party Mode", () => {
  beforeEach(() => {
    useMonarchStore.setState({
      ...BASE_STATE,
      legacyXp: 0,
      legacyWorkouts: 0,
      earnedXp: 0,
      goldSpent: 0,
      goldDebt: 0,
      lateNightsSaved: 0,
      pendingSyncDates: [],
      days: {},
    });
  });

  it("1. parseFoodInput handles real Sunday, Hebe's & party multi-item strings accurately", () => {
    // 350g chicken gravy + 1 cup rice -> ~812 kcal, ~85g P
    const sunRaw = parseFoodInput("350g chicken gravy + 1 cup rice");
    expect(sunRaw.items.length).toBe(2);
    expect(sunRaw.unmatched).toEqual([]);
    expect(sunRaw.totals.kcal).toBeGreaterThanOrEqual(790);
    expect(sunRaw.totals.kcal).toBeLessThanOrEqual(840);
    expect(sunRaw.totals.proteinG).toBeGreaterThanOrEqual(80);
    expect(sunRaw.totals.proteinG).toBeLessThanOrEqual(92);

    // Range + cooked + half cup rice -> higher cooked protein + ~105 kcal rice
    const sunCooked = parseFoodInput("350-400g cooked chicken gravy + half cup rice");
    expect(sunCooked.items.length).toBe(2);
    expect(sunCooked.totals.proteinG).toBeGreaterThan(sunRaw.totals.proteinG);
    expect(sunCooked.items[1].kcal).toBe(105);

    // Leon's Southwest Spicy Salad + 4 Peri-Peri Wings -> 662 kcal / 56g P
    const leons = parseFoodInput("southwest spicy salad + 4 peri peri wings");
    expect(leons.items.length).toBe(2);
    expect(leons.totals.kcal).toBe(662);
    expect(leons.totals.proteinG).toBe(56);

    // Party night: 2 whisky pegs + chicken tikka
    const party = parseFoodInput("2 whisky pegs + chicken tikka");
    expect(party.items.length).toBe(2);
    expect(party.totals.kcal).toBe(600);
    expect(party.totals.proteinG).toBe(44);

    // Exact 4 catalog items from Hebe's
    const hebe = parseFoodInput(
      "garlic chicken bowl + extra chicken + chicken omelette + banana almond shake"
    );
    expect(hebe.items.map((i) => i.presetId)).toEqual([
      "hebe_garlic_chicken_bowl",
      "hebe_addon_chicken",
      "hebe_chicken_omelette_toast",
      "hebe_banana_almond",
    ]);

    // Unmatched tokens surface explicitly instead of silent drop
    const partial = parseFoodInput("350g chicken gravy + mystery dessert");
    expect(partial.items.length).toBe(1);
    expect(partial.unmatched).toEqual(["mystery dessert"]);
  });

  it("2. needsProteinSeal fires at 119g P and clears at 150g P; Post-Lift Bridge fires at Priority 78", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 7, 17, 30, 0));
      const todayKey = getTodayKey();

      // 119g P -> should require protein bridge
      useMonarchStore
        .getState()
        .logCustomFood("Hebe's Lunch", 1285, 119, "lunch", todayKey, { fatG: 46 });
      const day119 = useMonarchStore.getState().days[todayKey];
      expect(getDailyTotals(day119, 1800, 165).needsProteinSeal).toBe(true);

      // Log workout -> computeSystemTacticalDirective emits Priority 78 POST-LIFT PROTEIN BRIDGE
      useMonarchStore.getState().completeGateWorkout({
        split: "upper_a",
        arena: "cg_gym",
        gateRank: "regular",
        setsCompleted: 14,
      });
      const dirAfternoon = computeSystemTacticalDirective(
        useMonarchStore.getState(),
        new Date(2026, 11, 7, 17, 30, 0)
      );
      expect(dirAfternoon?.id).toBe("post_lift_protein_bridge");
      expect(dirAfternoon?.actionKind).toBe("open_fuel");

      // Late-night post-lift <140g P -> shadow_guard allows lean protein top-up
      const dirNight = computeSystemTacticalDirective(
        useMonarchStore.getState(),
        new Date(2026, 11, 7, 22, 30, 0)
      );
      expect(dirNight?.id).toBe("shadow_guard");
      expect(dirNight?.body).toContain("119g P");

      // Clearing >=150g P resolves needsProteinSeal
      useMonarchStore
        .getState()
        .logCustomFood("Extra Chicken Top-Up", 180, 35, "seal", todayKey, { fatG: 5 });
      const day154 = useMonarchStore.getState().days[todayKey];
      expect(getDailyTotals(day154, 1800, 165).needsProteinSeal).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("3. Party / Outing 2-Meal Flex seals with full +30 XP, lateNightsSaved, Weekly Bank & clean rollback", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 6, 21, 30, 0));
      const sunKey = getTodayKey();

      useMonarchStore.getState().setTodayDinnerOutMode(true, sunKey);
      useMonarchStore.getState().logFoodPreset("home_chicken_gravy_350g", 1, "lunch", sunKey);
      useMonarchStore.getState().logFoodPreset("cooked_rice_1_cup", 1, "lunch", sunKey);
      useMonarchStore.getState().logFoodPreset("leons_southwest_salad", 1, "dinner", sunKey);
      useMonarchStore.getState().logFoodPreset("leons_peri_wings_6", 1, "dinner", sunKey);

      const lockRes = useMonarchStore.getState().lockFuelWindow(sunKey);
      expect(lockRes.alreadyLocked).toBe(false);
      expect(lockRes.mode).toBe("flex");
      expect(lockRes.xpAwarded).toBe(30);

      const stateAfter = useMonarchStore.getState();
      const day = stateAfter.days[sunKey];
      expect(day.flexWindowSealed).toBe(true);
      expect(day.dinnerOutMode).toBe(true);
      expect(stateAfter.lateNightsSaved).toBe(1);

      const tot = getDailyTotals(day, 1800, 165);
      const quest = computeDailyQuestStatus(day, tot, 5, 12000);
      const omadQ = quest.items.find((i) => i.id === "omad");
      expect(omadQ?.done).toBe(true);
      expect(omadQ?.progress).toBe("2-MEAL SEALED");

      const bank = summarizeIntakeWindow(stateAfter.days, sunKey, 7, 1800);
      expect(bank.daysLogged).toBe(1);

      // Unlocking cleanly rolls back XP, lateNightsSaved & flexWindowSealed
      useMonarchStore.getState().unlockDinnerSkip(sunKey);
      const rolledBack = useMonarchStore.getState();
      expect(rolledBack.days[sunKey].flexWindowSealed).toBe(false);
      expect(rolledBack.lateNightsSaved).toBe(0);

      // Next day: toggling Dinner Out with explicit yesterdayKey modifies yesterday, NOT today
      vi.setSystemTime(new Date(2026, 11, 7, 9, 0, 0));
      const monKey = getTodayKey();
      useMonarchStore.getState().setTodayDinnerOutMode(false, monKey);
      useMonarchStore.getState().setTodayDinnerOutMode(true, sunKey);
      expect(useMonarchStore.getState().days[sunKey].dinnerOutMode).toBe(true);
      expect(Boolean(useMonarchStore.getState().days[monKey]?.dinnerOutMode)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("4. Hebe's fiberG patch, zero-sugar shake calibration & new Leon's/Home presets verified", () => {
    const hebeIds = [
      "hebe_paprika_chicken_bowl",
      "hebe_garlic_chicken_bowl",
      "hebe_salsa_toast",
      "hebe_salsa_solo",
      "hebe_chicken_omelette_toast",
      "hebe_chicken_omelette",
      "hebe_banana_almond",
    ];
    for (const id of hebeIds) {
      const p = FOOD_PRESETS.find((x) => x.id === id);
      expect(p).toBeDefined();
      expect(p?.fiberG ?? 0).toBeGreaterThan(0);
    }
    const shake = FOOD_PRESETS.find((x) => x.id === "hebe_banana_almond");
    expect(shake?.kcal).toBe(295);

    for (const id of [
      "leons_southwest_salad",
      "leons_peri_wings_4",
      "leons_peri_wings_6",
      "home_chicken_gravy_200g",
      "home_chicken_gravy_350g",
      "cooked_rice_half_cup",
      "cooked_rice_1_cup",
      "psyllium_husk_1tbsp",
    ]) {
      expect(FOOD_PRESETS.some((p) => p.id === id)).toBe(true);
    }

    const hebeResolved = resolveHebeOrderPresets({
      bowlId: "hebe_paprika_chicken_bowl",
      extraChickenQty: 1,
      eggSide: "omelette",
      holdBread: false,
      withShake: false,
    });
    expect(hebeResolved.kcal).toBe(1285);
    expect(hebeResolved.proteinG).toBe(119);
    expect(hebeResolved.fiberG).toBeGreaterThanOrEqual(9);
  });
});
