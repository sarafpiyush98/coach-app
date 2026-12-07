import type { ContextId } from "./workouts";
import type { HebeOrderPrefs } from "../store/types";

export const DEFAULT_HEBE_ORDER: HebeOrderPrefs = {
  bowlId: "hebe_paprika_chicken_bowl",
  extraChickenQty: 1,
  eggSide: "omelette",
  holdBread: false,
  withShake: false,
};

export function resolveHebeOrderPresets(prefs: HebeOrderPrefs): {
  presets: FoodPreset[];
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
} {
  const byId = new Map(FOOD_PRESETS.map((p) => [p.id, p]));
  const presets: FoodPreset[] = [];
  if (prefs.bowlId !== "none") {
    const bowl = byId.get(prefs.bowlId);
    if (bowl) presets.push(bowl);
  }
  const extraChkn = byId.get("hebe_addon_chicken");
  if (extraChkn && prefs.extraChickenQty > 0) {
    for (let i = 0; i < prefs.extraChickenQty; i++) {
      presets.push(extraChkn);
    }
  }
  if (prefs.eggSide === "omelette") {
    const egg = byId.get(prefs.holdBread ? "hebe_chicken_omelette" : "hebe_chicken_omelette_toast");
    if (egg) presets.push(egg);
  } else if (prefs.eggSide === "salsa") {
    const egg = byId.get(prefs.holdBread ? "hebe_salsa_solo" : "hebe_salsa_toast");
    if (egg) presets.push(egg);
  }
  if (prefs.withShake) {
    const shake = byId.get("hebe_banana_almond");
    if (shake) presets.push(shake);
  }
  const totals = presets.reduce(
    (acc, p) => ({
      kcal: acc.kcal + p.kcal,
      proteinG: acc.proteinG + p.proteinG,
      carbsG: acc.carbsG + (p.carbsG ?? 0),
      fatG: acc.fatG + (p.fatG ?? 0),
      fiberG: acc.fiberG + (p.fiberG ?? 0),
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 }
  );
  return { presets, ...totals };
}

export type FoodTag =
  | "high_protein"
  | "salsa_solo"
  | "seal"
  | "abs_raid"
  | "social"
  | "debloat"
  | "fiber_micro"
  | "healthy_fat"
  | "training_carb"
  | "alcohol";

export type MealSlot = "primer" | "lunch" | "seal" | "dinner";

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export const WEEKDAY_ORDER: { key: WeekdayKey; short: string; label: string }[] = [
  { key: "mon", short: "Mon", label: "Monday" },
  { key: "tue", short: "Tue", label: "Tuesday" },
  { key: "wed", short: "Wed", label: "Wednesday" },
  { key: "thu", short: "Thu", label: "Thursday" },
  { key: "fri", short: "Fri", label: "Friday" },
  { key: "sat", short: "Sat", label: "Saturday" },
  { key: "sun", short: "Sun", label: "Sunday" },
];

export interface FoodPreset {
  id: string;
  shortLabel: string;
  spot: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  macroSource?: "verified" | "estimated";
  portionNote?: string;
  contexts: ContextId[];
  note: string;
  tags: FoodTag[];
  category?: "spot" | "staple" | "dinner_dish";
  isModularBase?: boolean;
  addonGroup?: "hebe";
}

export type FoodTier = "S" | "A" | "B" | "C" | "M" | "F" | "X" | "0";

export interface FoodViability {
  tier: FoodTier;
  proteinPer100Kcal: number;
  proteinCalPct: number;
  label: string;
  verdict: string;
}

export function evaluateFoodViability(
  kcal: number,
  proteinG: number,
  tags?: FoodTag[]
): FoodViability {
  const safeKcal = Math.max(0, kcal);
  const safeProtein = Math.max(0, proteinG);

  if (safeKcal === 0) {
    if (safeProtein > 0) {
      return {
        tier: "S",
        proteinPer100Kcal: 25,
        proteinCalPct: 100,
        label: "S-Tier Pure P",
        verdict: "Zero-overhead protein anchor",
      };
    }
    return {
      tier: "0",
      proteinPer100Kcal: 0,
      proteinCalPct: 0,
      label: "0 kcal Buffer",
      verdict: "Zero-calorie mixer, black coffee, or hydration buffer",
    };
  }

  const proteinPer100Kcal = Math.round(((safeProtein * 100) / safeKcal) * 10) / 10;
  const proteinCalPct = Math.min(100, Math.round(((safeProtein * 4) / safeKcal) * 100));

  if (tags?.includes("alcohol")) {
    return {
      tier: "X",
      proteinPer100Kcal,
      proteinCalPct,
      label: "Alcohol",
      verdict: "Empty ethanol calories - log honestly & pre-buffer protein",
    };
  }
  if (tags?.includes("fiber_micro") && proteinPer100Kcal < 7) {
    return {
      tier: "M",
      proteinPer100Kcal,
      proteinCalPct,
      label: "Micro / Fiber",
      verdict: "Essential potassium, vitamins & fiber - protects digestion and deficit adherence",
    };
  }
  if (tags?.includes("healthy_fat") && proteinPer100Kcal < 7) {
    return {
      tier: "F",
      proteinPer100Kcal,
      proteinCalPct,
      label: "Healthy Fat",
      verdict: "Supports hormones, fat-soluble vitamins & gallbladder emptying on OMAD",
    };
  }

  if (proteinPer100Kcal >= 10) {
    return {
      tier: "S",
      proteinPer100Kcal,
      proteinCalPct,
      label: "S-Tier Cut Fuel",
      verdict: "Elite fat-loss density (>=10g P / 100 kcal) - spares muscle on a hard cut",
    };
  }
  if (proteinPer100Kcal >= 7) {
    return {
      tier: "A",
      proteinPer100Kcal,
      proteinCalPct,
      label: "A-Tier Balanced",
      verdict: "Solid macro ratio (7-9.9g P / 100 kcal) - fits cleanly inside daily ceiling",
    };
  }
  if (proteinPer100Kcal >= 4) {
    return {
      tier: "B",
      proteinPer100Kcal,
      proteinCalPct,
      label: "B-Tier Moderate",
      verdict: "Pair with 1-2x Whey or Skyr so daily protein stays above 165g",
    };
  }
  return {
    tier: "C",
    proteinPer100Kcal,
    proteinCalPct,
    label: "C-Tier Carb / Treat",
    verdict: "Carb or calorie-dense side - pair with S-tier protein or keep around training",
  };
}

export const FOOD_PRESETS: FoodPreset[] = [
  {
    id: "hebe_salsa_chicken",
    shortLabel: "Hebe's The Salsa Egg + Extra Chicken (No Bread)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 470,
    proteinG: 50,
    carbsG: 10,
    fatG: 24,
    fiberG: 3,
    macroSource: "estimated",
    portionNote: "3 scrambled eggs in tomato-jalapeno salsa + Extra Chicken add-on (skip flatbread)",
    contexts: ["hsr_office", "cg_home"],
    note: "10.6g P / 100 kcal - ask to hold the homemade flatbread to save ~170 kcal",
    tags: ["high_protein"],
    category: "spot",
    isModularBase: true,
  },
  {
    id: "hebe_salsa_shrimps",
    shortLabel: "Hebe's The Salsa Egg + Extra Shrimps (No Bread)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 420,
    proteinG: 42,
    carbsG: 9,
    fatG: 22,
    fiberG: 3,
    macroSource: "estimated",
    portionNote: "3 scrambled eggs in tomato-jalapeno salsa + Extra Shrimps add-on (flatbread skipped)",
    contexts: ["hsr_office", "cg_home"],
    note: "Ultra-clean 10g P / 100 kcal HSR office swap with lean prawns",
    tags: ["high_protein"],
    category: "spot",
    isModularBase: true,
  },
  {
    id: "hebe_chicken_bowl",
    shortLabel: "Hebe's Build Your Bowl - Chicken (Salsa / Yogurt)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 530,
    proteinG: 46,
    carbsG: 46,
    fatG: 16,
    macroSource: "estimated",
    portionNote: "Rs 305 dine-in / Rs 366 Zomato: Tandoori/Herb/Peri-Peri chicken, light rice, Salsa or Cucumber Yogurt, Pico/Lettuce/Cucumber",
    contexts: ["hsr_office"],
    note: "Pick Salsa or Cucumber Yogurt sauce (skip Hummus/Sour Cream) & Cilantro/Plain rice light",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "whey_skyr_seal",
    shortLabel: "5 PM Seal: 2x Whey + Skyr",
    spot: "Home / Office Bridge",
    kcal: 380,
    proteinG: 70,
    carbsG: 12,
    fatG: 4,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "Skyr casein slows digestion alongside whey - hits 165g+ protein cleanly",
    tags: ["seal", "high_protein"],
    category: "spot",
  },
  {
    id: "huel_black",
    shortLabel: "Huel Black Edition (2 scoops)",
    spot: "Office / Home Shake",
    kcal: 400,
    proteinG: 40,
    carbsG: 17,
    fatG: 18,
    macroSource: "verified",
    contexts: ["hsr_office", "cg_home", "travel"],
    note: "Complete 40g protein meal shake when busy at office or home",
    tags: ["high_protein", "seal"],
    category: "staple",
  },
  {
    id: "huel_white",
    shortLabel: "Huel Essential / White (2 scoops)",
    spot: "Office / Home Shake",
    kcal: 400,
    proteinG: 30,
    carbsG: 40,
    fatG: 13,
    macroSource: "verified",
    contexts: ["hsr_office", "cg_home", "travel"],
    note: "Balanced 400 kcal Huel shake (30g P)",
    tags: ["high_protein"],
    category: "staple",
  },
  {
    id: "hebe_chicken_omelette",
    shortLabel: "Hebe's Chicken Omelette (No Toast)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 410,
    proteinG: 41,
    carbsG: 7,
    fatG: 23,
    fiberG: 2,
    macroSource: "estimated",
    portionNote: "Rs 270: 3-egg omelette w/ garlic chicken, onion, tomato, bell pepper (toast skipped)",
    contexts: ["hsr_office"],
    note: "10g P / 100 kcal keto-friendly lunch; ask toast on side or skipped (-150 kcal)",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_chicken_omelette_toast",
    shortLabel: "Hebe's Chicken Omelette (w/ Toast)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 560,
    proteinG: 45,
    carbsG: 36,
    fatG: 25,
    fiberG: 4,
    macroSource: "estimated",
    portionNote: "Rs 270: 3-egg chicken omelette + homemade toast as served",
    contexts: ["hsr_office"],
    note: "Full plate w/ homemade toast; great around heavy lift days",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_egg_inside_egg",
    shortLabel: "Hebe's Egg Inside Egg Omelette (No Toast)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 450,
    proteinG: 34,
    carbsG: 8,
    fatG: 31,
    macroSource: "estimated",
    portionNote: "Rs 246: diced hard-boiled eggs, cheese, veggies wrapped in 3-egg omelette (toast skipped)",
    contexts: ["hsr_office"],
    note: "High-satiety ~4.5-5 egg plate for Rs 246; skip toast to stay ~450 kcal",
    tags: ["high_protein", "healthy_fat"],
    category: "spot",
  },
  {
    id: "hebe_salsa_toast",
    shortLabel: "Hebe's The Salsa Egg (w/ Flatbread)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 470,
    proteinG: 24,
    carbsG: 40,
    fatG: 22,
    fiberG: 4,
    macroSource: "estimated",
    portionNote: "Rs 222: 3 scrambled eggs in spicy tomato-jalapeno salsa + homemade flatbread",
    contexts: ["hsr_office"],
    note: "Add Extra Chicken (+Rs 65 dine-in / +Rs 78 Zomato) to push protein to ~54g",
    tags: ["salsa_solo"],
    category: "spot",
  },
  {
    id: "hebe_salsa_solo",
    shortLabel: "Hebe's The Salsa Egg (No Flatbread)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 300,
    proteinG: 20,
    carbsG: 8,
    fatG: 20,
    fiberG: 3,
    macroSource: "estimated",
    portionNote: "Rs 222: 3 scrambled eggs in tomato-jalapeno salsa (flatbread skipped)",
    contexts: ["hsr_office"],
    note: "Clean ~300 kcal base - pair with Extra Chicken add-on or evening protein hit",
    tags: ["salsa_solo"],
    category: "spot",
  },
  {
    id: "hebe_veggie_omelette",
    shortLabel: "Hebe's Mushroom Spinach / Mexican Omelette (w/ Toast)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 500,
    proteinG: 26,
    carbsG: 38,
    fatG: 26,
    macroSource: "estimated",
    portionNote: "Rs 246: 3-egg cheesy omelette w/ mushroom spinach OR black beans & corn + toast",
    contexts: ["hsr_office"],
    note: "Lower protein than Chicken Omelette; add Chicken/Boiled Egg or skip toast",
    tags: ["salsa_solo"],
    category: "spot",
  },
  {
    id: "hebe_paprika_chicken_bowl",
    shortLabel: "Hebe's Paprika Spinach Chicken Rice Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 560,
    proteinG: 44,
    carbsG: 54,
    fatG: 17,
    fiberG: 5,
    macroSource: "estimated",
    portionNote: "Rs 342 Zomato (Classic Bowls): paprika-spiced chicken, spinach & seasoned rice",
    contexts: ["hsr_office"],
    note: "Clean Classic Rice Bowl; add Extra Chicken (+30g P) + Chicken Omelette (+45g P)",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_garlic_chicken_bowl",
    shortLabel: "Hebe's Garlic Chicken Rice Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 570,
    proteinG: 44,
    carbsG: 54,
    fatG: 18,
    fiberG: 4,
    macroSource: "estimated",
    portionNote: "Rs 342 Zomato (Classic Bowls): garlic herb chicken + rice + veggies",
    contexts: ["hsr_office"],
    note: "Solid daily office lunch; add Extra Chicken (+30g P) or 2x Extra Chicken for 1-meal OMAD",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_chicken_tikka_bowl",
    shortLabel: "Hebe's Chicken Tikka Rice Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 580,
    proteinG: 45,
    carbsG: 54,
    fatG: 19,
    macroSource: "estimated",
    portionNote: "Rs 342 Zomato (Classic Bowls): chicken tikka + herbed rice bowl",
    contexts: ["hsr_office"],
    note: "High-satiety savory rice bowl; log Extra Chicken add-on if doubled",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_shrimps_bowl",
    shortLabel: "Hebe's Garlic Shrimps Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 490,
    proteinG: 38,
    carbsG: 48,
    fatG: 15,
    macroSource: "estimated",
    portionNote: "Rs 402 Zomato / Rs 335 dine-in (Classic Bowls): garlic prawns + rice",
    contexts: ["hsr_office"],
    note: "Lowest-calorie meat rice bowl on the Classic menu (~490 kcal)",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_ramen_chicken_bowl",
    shortLabel: "Hebe's Ramen Noodles Chicken Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 540,
    proteinG: 36,
    carbsG: 58,
    fatG: 16,
    macroSource: "estimated",
    portionNote: "Rs 342 Zomato (Classic Bowls): chicken + noodles + veggies",
    contexts: ["hsr_office"],
    note: "Good training-day carb option when rotating away from rice",
    tags: ["training_carb"],
    category: "spot",
  },
  {
    id: "hebe_soya_rice_bowl",
    shortLabel: "Hebe's Soya Rice Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 510,
    proteinG: 34,
    carbsG: 62,
    fatG: 12,
    macroSource: "estimated",
    portionNote: "Rs 315 Zomato: teriyaki flavored soyabean + spring onion rice",
    contexts: ["hsr_office"],
    note: "Lean vegetarian bowl (~12g F) - highest protein density among veg bowls",
    tags: ["training_carb"],
    category: "spot",
  },
  {
    id: "hebe_paneer_tikka_bowl",
    shortLabel: "Hebe's Paneer Tikka / Garlic Paneer Rice Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 640,
    proteinG: 28,
    carbsG: 56,
    fatG: 32,
    macroSource: "estimated",
    portionNote: "Rs 318-342 Zomato: paneer + seasoned rice bowl",
    contexts: ["hsr_office"],
    note: "Higher fat veg bowl (~32g F); prefer Chicken/Shrimps/Soya bowls on hard cut days",
    tags: ["social"],
    category: "spot",
  },
  {
    id: "hebe_veg_delight_bowl",
    shortLabel: "Hebe's Veg Delight Rice Bowl",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 430,
    proteinG: 12,
    carbsG: 68,
    fatG: 12,
    macroSource: "estimated",
    portionNote: "Rs 306 Zomato: cilantro lime rice, broccoli, beans, carrot, zucchini, salsa",
    contexts: ["hsr_office"],
    note: "Carb/veggie base only - pair with Extra Chicken (+Rs 65) or Boiled Eggs",
    tags: ["training_carb"],
    category: "spot",
  },
  {
    id: "hebe_caesar_chicken",
    shortLabel: "Hebe's Classic Caesar Salad (+ Chicken)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 460,
    proteinG: 42,
    carbsG: 16,
    fatG: 24,
    macroSource: "estimated",
    portionNote: "Rs 270 salad + Rs 65 chicken topping: mixed leaves, parmesan shaves, Caesar dressing",
    contexts: ["hsr_office"],
    note: "Always ask Caesar dressing ON SIDE (~120 kcal difference if drenched)",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_tribean_chicken",
    shortLabel: "Hebe's Tri-Bean Protein Salad (+ Chicken)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 520,
    proteinG: 47,
    carbsG: 42,
    fatG: 18,
    macroSource: "estimated",
    portionNote: "Rs 234 salad + Rs 65 chicken: 3 beans, celery, tomato, onion, feta + chicken",
    contexts: ["hsr_office"],
    note: "High-fiber + ~47g P powerhouse salad; ask extra dressing on the side",
    tags: ["high_protein", "fiber_micro"],
    category: "spot",
  },
  {
    id: "hebe_tribean_salad",
    shortLabel: "Hebe's Tri-Bean Protein Salad (Veg)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 360,
    proteinG: 18,
    carbsG: 42,
    fatG: 13,
    macroSource: "estimated",
    portionNote: "Rs 234: 3 beans, celery, tomato, onion, feta cheese",
    contexts: ["hsr_office"],
    note: "Best veg salad base; top w/ Boiled Eggs (+Rs 25 each) or Chicken (+Rs 65)",
    tags: ["fiber_micro"],
    category: "spot",
  },
  {
    id: "hebe_med_salad",
    shortLabel: "Hebe's Mediterranean Salad (Feta & Chickpeas)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 360,
    proteinG: 13,
    carbsG: 34,
    fatG: 19,
    macroSource: "estimated",
    portionNote: "Rs 246: mixed leaves, crunchy veggies, chickpeas, feta cheese (dressing on side)",
    contexts: ["hsr_office"],
    note: "High-potassium veg volume; select Chicken (+Rs 65) in Zomato toppings modal",
    tags: ["fiber_micro"],
    category: "spot",
  },
  {
    id: "hebe_quinoa_salad",
    shortLabel: "Hebe's Quinoa Salad (Sun-Dried Tomato & Feta)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 410,
    proteinG: 14,
    carbsG: 46,
    fatG: 18,
    macroSource: "estimated",
    portionNote: "Rs 270: quinoa, sun-dried tomatoes, olives, feta cheese in olive vinegar dressing",
    contexts: ["hsr_office"],
    note: "Lighter than Caesar if dressing kept modest; stack w/ Chicken (+30g P)",
    tags: ["fiber_micro"],
    category: "spot",
  },
  {
    id: "hebe_corn_salad",
    shortLabel: "Hebe's Exotic Corn Salad (Black Bean & Feta)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 370,
    proteinG: 14,
    carbsG: 46,
    fatG: 14,
    macroSource: "estimated",
    portionNote: "Rs 246: corn, black bean, onion, tomato, pepper, lettuce & feta cheese",
    contexts: ["hsr_office"],
    note: "Good micronutrient side/base; add Chicken (+Rs 65) to turn into lunch",
    tags: ["fiber_micro"],
    category: "spot",
  },
  {
    id: "hebe_garden_salad",
    shortLabel: "Hebe's Garden Salad",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 230,
    proteinG: 6,
    carbsG: 26,
    fatG: 11,
    macroSource: "estimated",
    portionNote: "Rs 246: fresh veggies, tangy pickled chili, crunchy croutons, dressing",
    contexts: ["hsr_office"],
    note: "Lowest-cal salad side (pair alongside Chicken Omelette or Salsa Egg)",
    tags: ["fiber_micro", "debloat"],
    category: "spot",
  },
  {
    id: "hebe_chicken_gyro",
    shortLabel: "Hebe's Greek Chicken Gyro (Yoghurt Sauce)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 480,
    proteinG: 36,
    carbsG: 46,
    fatG: 16,
    macroSource: "estimated",
    portionNote: "Rs 246 Zomato: grilled chicken wrapped in pita bread w/ yoghurt sauce",
    contexts: ["hsr_office"],
    note: "Leaner than any panini (yoghurt sauce instead of mayo, no wedges included)",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_bbq_wings",
    shortLabel: "Hebe's BBQ Grilled Chicken Wings",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 380,
    proteinG: 36,
    carbsG: 8,
    fatG: 22,
    macroSource: "estimated",
    portionNote: "Rs 246 Zomato (Snacks/Sides): grilled wings in BBQ glaze",
    contexts: ["hsr_office"],
    note: "Great pure-chicken starter to pair with Garden Salad",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_grilled_panini",
    shortLabel: "Hebe's Grilled Chicken Panini (No Wedges)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 520,
    proteinG: 36,
    carbsG: 46,
    fatG: 20,
    macroSource: "estimated",
    portionNote: "Rs 246: grilled chicken, lettuce, onion, cucumber, tomato in panini (skip home wedges)",
    contexts: ["hsr_office"],
    note: "All paninis ship with potato wedges (~240 kcal) - skip wedges to keep it at ~520 kcal",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_peri_panini",
    shortLabel: "Hebe's Peri Peri / Pesto Chicken Panini (No Wedges)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 560,
    proteinG: 36,
    carbsG: 46,
    fatG: 24,
    macroSource: "estimated",
    portionNote: "Rs 246: peri-peri or basil pesto chicken + veggies in panini (skip home fries/wedges)",
    contexts: ["hsr_office"],
    note: "Peri Peri & Pesto have slightly higher oil/sauce than plain Grilled Chicken Panini",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_mega_panini_clean",
    shortLabel: "Hebe's The Mega Panini (No Wedges / Light Mayo)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 580,
    proteinG: 42,
    carbsG: 44,
    fatG: 26,
    macroSource: "estimated",
    portionNote: "Rs 246: chicken + sausage + fried egg + veggies, ask light mayo & NO home wedges",
    contexts: ["hsr_office", "cg_home"],
    note: "Saves ~240 kcal from wedges + mayo while keeping chicken, sausage & fried egg",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_mega_panini",
    shortLabel: "Hebe's The Mega Panini (Full w/ Mayo + Wedges)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 820,
    proteinG: 46,
    carbsG: 66,
    fatG: 40,
    macroSource: "estimated",
    portionNote: "Rs 246: chicken, sausage, fried egg, veggies, mayo + side of home potato wedges",
    contexts: ["hsr_office", "cg_home"],
    note: "Full default build w/ wedges; log Light version above when customized",
    tags: ["social"],
    category: "spot",
  },
  {
    id: "hebe_addon_chicken",
    shortLabel: "Hebe's Extra Chicken Add-On",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 165,
    proteinG: 30,
    carbsG: 0,
    fatG: 4,
    macroSource: "estimated",
    portionNote: "Rs 65 dine-in / Rs 78 Zomato Extras (~100g grilled/seasoned chicken)",
    contexts: ["hsr_office"],
    note: "18g P / 100 kcal - stack onto any Salad, Salsa Egg, or Rice Bowl",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_addon_shrimps",
    shortLabel: "Hebe's Extra Shrimps Add-On",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 115,
    proteinG: 22,
    carbsG: 1,
    fatG: 2,
    macroSource: "estimated",
    portionNote: "Rs 85 dine-in Extras (~100g cooked prawns)",
    contexts: ["hsr_office"],
    note: "Ultra-lean 22g P add-on with almost zero fat",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_addon_egg",
    shortLabel: "Hebe's Extra Boiled Egg",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 75,
    proteinG: 6,
    carbsG: 1,
    fatG: 5,
    macroSource: "estimated",
    portionNote: "Rs 35 dine-in / Rs 42 Zomato (Boiled / Fried Egg extra)",
    contexts: ["hsr_office"],
    note: "Quick 1-egg top-up on Zomato salads/bowls",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "hebe_banana_almond",
    shortLabel: "Hebe's Banana Almond Shake (Zero Sugar)",
    spot: "Hebe's Cafe, HSR Sec 3",
    kcal: 295,
    proteinG: 11,
    carbsG: 36,
    fatG: 12,
    fiberG: 4,
    macroSource: "estimated",
    portionNote: "Rs 138 dine-in: banana + roasted almonds + milk (zero added sugar)",
    contexts: ["hsr_office"],
    note: "Zero-sugar treat - fits cleanly alongside Chicken Omelette on lift days",
    tags: ["training_carb"],
    category: "spot",
  },
  {
    id: "mezziki_bowl",
    shortLabel: "Mezziki Grilled Chicken Bowl",
    spot: "Mezziki, 16th Main HSR",
    kcal: 590,
    proteinG: 50,
    carbsG: 52,
    fatG: 18,
    macroSource: "estimated",
    portionNote: "Mediterranean grilled chicken, tzatziki, greens & rice (~430g)",
    contexts: ["hsr_office"],
    note: "16th Main HSR Mediterranean spot - keep hummus/garlic dip moderate",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "abs_omad_raid",
    shortLabel: "AB's Proteinmaxx Lunch Raid",
    spot: "Absolute Barbecues (E-City / BTM / Kora)",
    kcal: 1550,
    proteinG: 160,
    carbsG: 62,
    fatG: 70,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "Fish Tikka + Prawns + Chicken skewers + Light-Oil Wish Grill -> Auto-closes OMAD!",
    tags: ["abs_raid", "high_protein"],
    category: "spot",
  },
  {
    id: "bbq_nation_clean_raid",
    shortLabel: "BBQ Nation Proteinmaxx Raid (~15-20 Skewers)",
    spot: "Barbeque Nation",
    kcal: 1650,
    proteinG: 185,
    carbsG: 42,
    fatG: 72,
    macroSource: "estimated",
    portionNote: "~15-20 grilled chicken/fish/prawn skewers + light wish grill, zero biryani/ice cream",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "11.2g P / 100 kcal - stay on tandoori skewers + prawns -> Auto-closes OMAD!",
    tags: ["abs_raid", "high_protein"],
    category: "spot",
  },
  {
    id: "bbq_nation_feast",
    shortLabel: "BBQ Nation Full Feast (~25 Skewers + Sides + Ice Cream)",
    spot: "Barbeque Nation",
    kcal: 2885,
    proteinG: 301,
    carbsG: 125,
    fatG: 128,
    macroSource: "estimated",
    portionNote: "~25 grilled skewers + partial seekh slices + corn/cajun bites + 2 scoops paan ice cream",
    contexts: ["raid_social"],
    note: "High-protein buffet feast (~301g P) - log honestly, zero crash compensation next day",
    tags: ["social", "high_protein"],
    category: "spot",
  },
  {
    id: "eggs_4_whole",
    shortLabel: "4 Whole Eggs (Boiled / Omelette)",
    spot: "Home / Office Staple",
    kcal: 300,
    proteinG: 25,
    carbsG: 2,
    fatG: 21,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "25g P + ~21g healthy fats & choline - protects hormones & gallbladder on OMAD",
    tags: ["high_protein", "healthy_fat"],
    category: "staple",
  },
  {
    id: "whey_1_5x",
    shortLabel: "1.5 Scoops Whey (Water)",
    spot: "Post-Workout / Bridge",
    kcal: 180,
    proteinG: 38,
    carbsG: 4,
    fatG: 2,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "Fast 38g P AM post-lift buffer if main OMAD meal is hours away",
    tags: ["seal", "high_protein"],
    category: "staple",
  },
  {
    id: "grill_daddy_skewers",
    shortLabel: "Grill Daddy Skewers / 1/2 Roast",
    spot: "Grill Daddy, HSR Sec 3",
    kcal: 490,
    proteinG: 48,
    carbsG: 16,
    fatG: 25,
    macroSource: "estimated",
    contexts: ["hsr_office"],
    note: "Butter gravy on side, skip garlic bread & Pinwheel cheese chicken",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "cal_burrito_bowl",
    shortLabel: "Cal Burrito BBQ Bowl",
    spot: "California Burrito",
    kcal: 540,
    proteinG: 46,
    carbsG: 52,
    fatG: 16,
    macroSource: "verified",
    portionNote: "Official nutrition table base: cilantro rice, black beans, double chicken, pico salsa",
    contexts: ["hsr_office", "cg_home"],
    note: "Double chicken, salsa, zero Chocodilla / Quesadilla / Popcorn",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "subway_salad",
    shortLabel: "Subway Dbl-Chicken Salad",
    spot: "Subway",
    kcal: 380,
    proteinG: 36,
    carbsG: 22,
    fatG: 14,
    macroSource: "verified",
    portionNote: "Subway India Roasted Chicken Salad + extra chicken patty, light dressing",
    contexts: ["hsr_office", "cg_home"],
    note: "Mustard / sweet onion / light mint only (no mayo/chipotle southwest)",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "khan_saheb_tikka",
    shortLabel: "Khan Saheb Tikka + Charcoal",
    spot: "Khan Saheb",
    kcal: 520,
    proteinG: 65,
    carbsG: 12,
    fatG: 22,
    macroSource: "estimated",
    contexts: ["cg_home"],
    note: "Boneless Chicken Tikka + Charcoal Peri-Peri + mint onion, skip rolls",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "kfc_smoky_red",
    shortLabel: "KFC Smoky Red (3 pc)",
    spot: "KFC",
    kcal: 500,
    proteinG: 51,
    carbsG: 9,
    fatG: 27,
    macroSource: "verified",
    portionNote: "KFC India Hot & Grilled Smoky Red Chicken (~165 kcal / 17g P per pc)",
    contexts: ["cg_home"],
    note: "Pure grilled protein; skip Dunked Zingers & fries",
    tags: ["high_protein"],
    category: "spot",
  },
  {
    id: "meghana_half",
    shortLabel: "Meghana Leg + Eggs + 1/2 Rice",
    spot: "Meghana / Mani's",
    kcal: 720,
    proteinG: 54,
    carbsG: 64,
    fatG: 27,
    macroSource: "estimated",
    contexts: ["cg_home", "raid_social"],
    note: "Box half biryani immediately; eat protein first",
    tags: ["social", "high_protein"],
    category: "spot",
  },
  {
    id: "pre_social_shield",
    shortLabel: "Pre-Taproom Curd + Whey",
    spot: "Home Pre-Outing Shield",
    kcal: 220,
    proteinG: 35,
    carbsG: 10,
    fatG: 4,
    macroSource: "verified",
    contexts: ["raid_social"],
    note: "Eat before leaving CG so hunger never triggers bar fries",
    tags: ["seal"],
    category: "spot",
  },
  {
    id: "mangroove_tandoori",
    shortLabel: "Mangroove / Smash / Leon's",
    spot: "Social Clean Plate",
    kcal: 690,
    proteinG: 52,
    carbsG: 36,
    fatG: 36,
    macroSource: "estimated",
    contexts: ["raid_social"],
    note: "Prawns/Grilled Fish OR Single Smash/Wings w/ Diet Coke (zero fries)",
    tags: ["social"],
    category: "spot",
  },
  {
    id: "leons_southwest_salad",
    shortLabel: "Leon's Spicy Southwest Chicken Salad",
    spot: "Leon's Burgers & Wings",
    kcal: 345,
    proteinG: 28,
    carbsG: 20,
    fatG: 16,
    fiberG: 5,
    macroSource: "verified",
    portionNote: "FSSAI menu label: 343 kcal / 324g - grilled southwest chicken, greens, veggies & spicy dressing",
    contexts: ["cg_home", "raid_social", "hsr_office"],
    note: "8.1g P / 100 kcal (A-Tier) - high-volume outing base; pair w/ 4-pc Peri-Peri Wings",
    tags: ["high_protein", "social", "fiber_micro"],
    category: "spot",
  },
  {
    id: "leons_peri_wings_4",
    shortLabel: "Leon's Peri-Peri Wings (4 pcs)",
    spot: "Leon's Burgers & Wings",
    kcal: 317,
    proteinG: 28,
    carbsG: 6,
    fatG: 20,
    fiberG: 0,
    macroSource: "verified",
    portionNote: "FSSAI menu label: 317 kcal / 155g - grilled peri-peri marinated wings (not deep-fried)",
    contexts: ["cg_home", "raid_social", "hsr_office"],
    note: "8.8g P / 100 kcal (A-Tier) - clean grilled wings; skip mayo dips & fries",
    tags: ["high_protein", "social"],
    category: "spot",
  },
  {
    id: "leons_peri_wings_6",
    shortLabel: "Leon's Peri-Peri Wings (6 pcs)",
    spot: "Leon's Burgers & Wings",
    kcal: 475,
    proteinG: 42,
    carbsG: 9,
    fatG: 30,
    fiberG: 0,
    macroSource: "verified",
    portionNote: "Scaled 1.5x from FSSAI 4-pc label (~233g grilled wings @ 204 kcal / 100g)",
    contexts: ["cg_home", "raid_social", "hsr_office"],
    note: "42g P grilled wing plate - pair w/ Southwest Spicy Salad for 820 kcal / 70g P",
    tags: ["high_protein", "social"],
    category: "spot",
  },
  {
    id: "home_chicken_gravy_200g",
    shortLabel: "Home Chicken Light-Oil Gravy (200g raw)",
    spot: "Home-Cooked Indian",
    kcal: 365,
    proteinG: 46,
    carbsG: 9,
    fatG: 16,
    fiberG: 2,
    macroSource: "estimated",
    portionNote: "200g raw boneless chicken (~150g cooked) + light onion-tomato gravy (~2 tsp oil)",
    contexts: ["cg_home", "travel"],
    note: "12.6g P / 100 kcal (S-Tier) - everyday home protein anchor",
    tags: ["high_protein"],
    category: "staple",
  },
  {
    id: "home_chicken_gravy_350g",
    shortLabel: "Home Chicken Light-Oil Gravy (350g raw)",
    spot: "Home-Cooked Indian",
    kcal: 600,
    proteinG: 81,
    carbsG: 14,
    fatG: 24,
    fiberG: 3,
    macroSource: "estimated",
    portionNote: "350g raw boneless chicken (~260g cooked) + light onion-tomato gravy (~1 tbsp oil)",
    contexts: ["cg_home", "travel"],
    note: "13.5g P / 100 kcal (S-Tier) - big home lunch anchor; pair w/ 0.5-1 cup cooked rice",
    tags: ["high_protein"],
    category: "staple",
  },
  {
    id: "cooked_rice_half_cup",
    shortLabel: "Cooked White Rice (0.5 cup / 80g)",
    spot: "Home Carb Anchor",
    kcal: 105,
    proteinG: 2,
    carbsG: 23,
    fatG: 0,
    fiberG: 1,
    macroSource: "verified",
    portionNote: "0.5 standard cup (~80g cooked steamed white rice)",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Light glycogen side alongside home chicken gravy",
    tags: ["training_carb"],
    category: "staple",
  },
  {
    id: "cooked_rice_1_cup",
    shortLabel: "Cooked White Rice (1 cup / 160g)",
    spot: "Home Carb Anchor",
    kcal: 210,
    proteinG: 4,
    carbsG: 45,
    fatG: 1,
    fiberG: 1,
    macroSource: "verified",
    portionNote: "1 standard cup (~160g cooked steamed white rice)",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Clean 1-cup rice side for home gravy or heavy lift days",
    tags: ["training_carb"],
    category: "staple",
  },
  {
    id: "psyllium_husk_1tbsp",
    shortLabel: "Psyllium Husk / Isabgol (1 tbsp)",
    spot: "Daily Fiber Floor Fix",
    kcal: 20,
    proteinG: 0,
    carbsG: 8,
    fatG: 0,
    fiberG: 7,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "+7g soluble fiber for 20 kcal - closes the Hebe's fiber gap & supports satiety/lipids",
    tags: ["fiber_micro", "debloat"],
    category: "staple",
  },
  {
    id: "taaza_whey",
    shortLabel: "Taaza 2 Idli + Whey/Eggs",
    spot: "Sunday Badminton Breakfast",
    kcal: 540,
    proteinG: 38,
    carbsG: 62,
    fatG: 14,
    macroSource: "estimated",
    contexts: ["raid_social"],
    note: "Drop Kesari Bath; top up protein at home",
    tags: ["social"],
    category: "spot",
  },
  {
    id: "hotel_debloat",
    shortLabel: "Tusk De-Bloat Salad / Dry Chilli",
    spot: "Travel / Hotel Clean Option",
    kcal: 460,
    proteinG: 46,
    carbsG: 22,
    fatG: 20,
    macroSource: "estimated",
    contexts: ["travel"],
    note: "Cucumber-tomato-chicken OR Dry Chilli Chicken + clear soup",
    tags: ["debloat", "high_protein"],
    category: "spot",
  },
  {
    id: "cucumber_salad_olive",
    shortLabel: "Cucumber-Tomato Salad + Olive Oil",
    spot: "Daily Fiber & Healthy Fat",
    kcal: 160,
    proteinG: 3,
    carbsG: 12,
    fatG: 11,
    fiberG: 5,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Watery gut-safe greens + 1 tsp olive oil/lemon for fiber, potassium & fat-soluble absorption",
    tags: ["fiber_micro", "healthy_fat", "debloat"],
    category: "staple",
  },
  {
    id: "mixed_nuts_30g",
    shortLabel: "Almonds / Walnuts (30g)",
    spot: "Healthy Fat Anchor",
    kcal: 180,
    proteinG: 6,
    carbsG: 6,
    fatG: 16,
    fiberG: 3,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Magnesium, Vitamin E & dietary fat floor support on low-fat grill days",
    tags: ["healthy_fat"],
    category: "staple",
  },
  {
    id: "seasonal_fruit_bowl",
    shortLabel: "Papaya / Guava / Apple (250g)",
    spot: "Micronutrient + Fiber Bowl",
    kcal: 130,
    proteinG: 2,
    carbsG: 30,
    fatG: 1,
    fiberG: 6,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Potassium + digestive fiber without caloric spill",
    tags: ["fiber_micro"],
    category: "staple",
  },
  {
    id: "steamed_rice_half",
    shortLabel: "Steamed Rice / 2 Phulkas",
    spot: "Training Glycogen Fuel",
    kcal: 240,
    proteinG: 5,
    carbsG: 52,
    fatG: 1,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "Clean carbs around heavy bench or badminton to preserve strength",
    tags: ["training_carb"],
    category: "staple",
  },
  {
    id: "electrolyte_ors",
    shortLabel: "Electrolytes + Lemon Salt (1L)",
    spot: "OMAD Hydration Buffer",
    kcal: 15,
    proteinG: 0,
    carbsG: 4,
    fatG: 0,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "Prevents fasting headaches & gym cramps when insulin is low",
    tags: ["debloat", "fiber_micro"],
    category: "staple",
  },
  {
    id: "boiled_eggs_2",
    shortLabel: "2 Boiled Eggs",
    spot: "Everyday Staple",
    kcal: 155,
    proteinG: 13,
    carbsG: 1,
    fatG: 11,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "Easy add-on anywhere to patch a 15-25g protein gap",
    tags: ["high_protein"],
    category: "staple",
  },
  {
    id: "whey_1x",
    shortLabel: "1 Scoop Whey (Water)",
    spot: "Quick Protein Top-Up",
    kcal: 120,
    proteinG: 25,
    carbsG: 2,
    fatG: 1,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "20.8g P / 100 kcal - fastest fix when trailing on protein",
    tags: ["seal", "high_protein"],
    category: "staple",
  },
  {
    id: "skyr_200g",
    shortLabel: "Skyr / Greek Yogurt (200g)",
    spot: "Fridge / Quick Commerce",
    kcal: 130,
    proteinG: 20,
    carbsG: 9,
    fatG: 1,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Slow-digesting casein dairy bridge for sustained MPS",
    tags: ["seal", "high_protein"],
    category: "staple",
  },
  {
    id: "chicken_breast_200g",
    shortLabel: "Grilled Chicken Breast (200g)",
    spot: "Home / Lean Prep",
    kcal: 310,
    proteinG: 52,
    carbsG: 0,
    fatG: 10,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Low-oil seasoning - unmatched S-tier protein density",
    tags: ["high_protein"],
    category: "staple",
  },
  {
    id: "curd_bowl",
    shortLabel: "Plain Curd / Dahi (200g)",
    spot: "Home / Hostel Gut Care",
    kcal: 140,
    proteinG: 8,
    carbsG: 10,
    fatG: 7,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "travel"],
    note: "Light probiotic bowl - mix 1x whey if sealing evening macros",
    tags: ["debloat"],
    category: "staple",
  },
  {
    id: "tandoori_half",
    shortLabel: "Tandoori Chicken (Half)",
    spot: "Restaurant / Dinner Out",
    kcal: 420,
    proteinG: 56,
    carbsG: 6,
    fatG: 19,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "Top dinner-out order: skip butter naan, pair mint chutney + onion",
    tags: ["social", "high_protein"],
    category: "dinner_dish",
  },
  {
    id: "chicken_tikka_6",
    shortLabel: "Chicken Tikka (6 pcs)",
    spot: "Restaurant / Dinner Out",
    kcal: 320,
    proteinG: 44,
    carbsG: 5,
    fatG: 13,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "Dry tandoor boneless cuts keep sauces & cooking oil low",
    tags: ["social", "high_protein"],
    category: "dinner_dish",
  },
  {
    id: "fish_tikka",
    shortLabel: "Tandoori Fish Tikka (1 plate)",
    spot: "Restaurant / Dinner Out",
    kcal: 290,
    proteinG: 42,
    carbsG: 4,
    fatG: 11,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home"],
    note: "Ultra-lean dinner starter - easy to stack multiple plates",
    tags: ["social", "high_protein"],
    category: "dinner_dish",
  },
  {
    id: "prawns_grill",
    shortLabel: "Grilled / Tandoori Prawns",
    spot: "Restaurant / Dinner Out",
    kcal: 240,
    proteinG: 38,
    carbsG: 4,
    fatG: 8,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home"],
    note: "15.8g P / 100 kcal - elite pub or coastal dinner pick",
    tags: ["social", "high_protein"],
    category: "dinner_dish",
  },
  {
    id: "paneer_tikka_6",
    shortLabel: "Paneer Tikka (6 pcs)",
    spot: "Restaurant / Veg Option",
    kcal: 380,
    proteinG: 24,
    carbsG: 10,
    fatG: 27,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home"],
    note: "Filling vegetarian starter; ask for dry roast without malai cream",
    tags: ["social"],
    category: "dinner_dish",
  },
  {
    id: "biryani_half",
    shortLabel: "Chicken Biryani (Half Plate)",
    spot: "Restaurant / Dinner Out",
    kcal: 520,
    proteinG: 32,
    carbsG: 54,
    fatG: 19,
    macroSource: "estimated",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "Share or box half immediately; eat chicken pieces + raita first",
    tags: ["social"],
    category: "dinner_dish",
  },
  {
    id: "dal_2_roti",
    shortLabel: "Dal Tadka + 2 Phulka/Roti",
    spot: "Home / Casual Indian",
    kcal: 420,
    proteinG: 18,
    carbsG: 64,
    fatG: 10,
    macroSource: "estimated",
    contexts: ["cg_home", "raid_social", "travel"],
    note: "Ask for no butter/ghee topping on rotis or dal",
    tags: ["social"],
    category: "dinner_dish",
  },
  {
    id: "plain_dosa",
    shortLabel: "Plain Dosa + Sambar",
    spot: "Darshini / Breakfast",
    kcal: 280,
    proteinG: 7,
    carbsG: 48,
    fatG: 6,
    macroSource: "estimated",
    contexts: ["cg_home", "hsr_office", "raid_social"],
    note: "Light carb base - pair with whey or boiled eggs for density",
    tags: ["social"],
    category: "dinner_dish",
  },
  {
    id: "idli_2",
    shortLabel: "2 Idlis + Sambar",
    spot: "Darshini / Breakfast",
    kcal: 190,
    proteinG: 7,
    carbsG: 35,
    fatG: 2,
    macroSource: "estimated",
    contexts: ["cg_home", "hsr_office", "raid_social"],
    note: "Steamed & gentle on gut; add protein alongside",
    tags: ["social"],
    category: "dinner_dish",
  },
  {
    id: "whisky_peg",
    shortLabel: "Whisky / Vodka Peg (60 ml)",
    spot: "Social Drinks",
    kcal: 140,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    macroSource: "verified",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "Mix with soda or Diet Coke only; skip bar fries",
    tags: ["social", "alcohol"],
    category: "dinner_dish",
  },
  {
    id: "beer_pint",
    shortLabel: "Beer Pint (330 ml)",
    spot: "Social Drinks",
    kcal: 155,
    proteinG: 1,
    carbsG: 13,
    fatG: 0,
    macroSource: "verified",
    contexts: ["raid_social", "cg_home", "hsr_office"],
    note: "Log each pint honestly so the week stays on track",
    tags: ["social", "alcohol"],
    category: "dinner_dish",
  },
  {
    id: "diet_coke",
    shortLabel: "Diet Coke / Coke Zero (330 ml)",
    spot: "Zero-Cal Craving Buffer",
    kcal: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
    macroSource: "verified",
    contexts: ["cg_home", "hsr_office", "raid_social", "travel"],
    note: "0 kcal fizz buffer for late evenings or social mixers",
    tags: ["seal", "debloat"],
    category: "dinner_dish",
  },
];

const CORE_DAILY_STAPLE_IDS = new Set([
  "huel_black",
  "whey_skyr_seal",
  "eggs_4_whole",
  "whey_1x",
  "skyr_200g",
  "chicken_breast_200g",
]);

export function getPresetsForContext(
  contextId: ContextId,
  opts?: { currentHour?: number; includeDinnerDishes?: boolean }
): FoodPreset[] {
  const hour = opts?.currentHour ?? 13;
  const allowDinnerDish =
    opts?.includeDinnerDishes ?? (contextId === "raid_social" || hour >= 18);

  const matched = FOOD_PRESETS.filter(
    (f) =>
      ((!f.category ||
        f.category === "spot" ||
        (allowDinnerDish && f.category === "dinner_dish")) &&
        f.contexts.includes(contextId)) ||
      (CORE_DAILY_STAPLE_IDS.has(f.id) && f.contexts.includes(contextId))
  ).sort((a, b) => {
    const aPrimary = a.contexts[0] === contextId ? 0 : 1;
    const bPrimary = b.contexts[0] === contextId ? 0 : 1;
    return aPrimary - bPrimary;
  });

  const prefix: FoodPreset[] = [];
  for (const id of ["huel_black", "whey_skyr_seal"]) {
    const item = FOOD_PRESETS.find((f) => f.id === id);
    if (item && !matched.some((m) => m.id === item.id)) {
      prefix.push(item);
    }
  }
  return prefix.length > 0 ? [...prefix, ...matched] : matched;
}

export interface PlannedMealItem {
  id: string;
  slot: MealSlot;
  presetId?: string;
  label: string;
  kcal: number;
  proteinG: number;
  fiberG?: number;
}

export interface DayMealPlan {
  focus: string;
  dinnerSkipped: boolean;
  dinnerOut: boolean;
  meals: PlannedMealItem[];
}

export const DEFAULT_WEEKLY_MEAL_PLAN: Record<WeekdayKey, DayMealPlan> = {
  mon: {
    focus: "OMAD · Hebe's + Whole Eggs + Greens + Whey & Seal",
    dinnerSkipped: true,
    dinnerOut: false,
    meals: [
      { id: "mon_1", slot: "lunch", presetId: "hebe_salsa_chicken", label: "Hebe's The Salsa Egg + Extra Chicken (No Bread)", kcal: 470, proteinG: 50 },
      { id: "mon_2", slot: "lunch", presetId: "eggs_4_whole", label: "4 Whole Eggs (Boiled / Omelette)", kcal: 300, proteinG: 25 },
      { id: "mon_3", slot: "lunch", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "mon_4", slot: "seal", presetId: "whey_skyr_seal", label: "5 PM Seal: 2x Whey + Skyr", kcal: 380, proteinG: 70 },
      { id: "mon_5", slot: "seal", presetId: "mixed_nuts_30g", label: "Almonds / Walnuts (30g)", kcal: 180, proteinG: 6, fiberG: 3 },
      { id: "mon_6", slot: "seal", presetId: "seasonal_fruit_bowl", label: "Papaya / Guava / Apple (250g)", kcal: 130, proteinG: 2, fiberG: 6 },
      { id: "mon_7", slot: "primer", presetId: "whey_1x", label: "1 Scoop Whey (Water)", kcal: 120, proteinG: 25 },
    ],
  },
  tue: {
    focus: "OMAD · Grill Daddy + Tikka + Fiber/Fats + Seal",
    dinnerSkipped: true,
    dinnerOut: false,
    meals: [
      { id: "tue_1", slot: "lunch", presetId: "grill_daddy_skewers", label: "Grill Daddy Skewers / 1/2 Roast", kcal: 490, proteinG: 48 },
      { id: "tue_2", slot: "lunch", presetId: "chicken_tikka_6", label: "Chicken Tikka (6 pcs)", kcal: 320, proteinG: 44 },
      { id: "tue_3", slot: "lunch", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "tue_4", slot: "seal", presetId: "whey_skyr_seal", label: "5 PM Seal: 2x Whey + Skyr", kcal: 380, proteinG: 70 },
      { id: "tue_5", slot: "seal", presetId: "mixed_nuts_30g", label: "Almonds / Walnuts (30g)", kcal: 180, proteinG: 6, fiberG: 3 },
      { id: "tue_6", slot: "seal", presetId: "seasonal_fruit_bowl", label: "Papaya / Guava / Apple (250g)", kcal: 130, proteinG: 2, fiberG: 6 },
    ],
  },
  wed: {
    focus: "OMAD · AB's Proteinmaxx Raid + Greens + Fruit",
    dinnerSkipped: true,
    dinnerOut: false,
    meals: [
      { id: "wed_1", slot: "lunch", presetId: "abs_omad_raid", label: "AB's Proteinmaxx Lunch Raid", kcal: 1550, proteinG: 160 },
      { id: "wed_2", slot: "lunch", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "wed_3", slot: "seal", presetId: "seasonal_fruit_bowl", label: "Papaya / Guava / Apple (250g)", kcal: 130, proteinG: 2, fiberG: 6 },
      { id: "wed_4", slot: "seal", presetId: "diet_coke", label: "Diet Coke / Coke Zero (330 ml)", kcal: 0, proteinG: 0 },
    ],
  },
  thu: {
    focus: "OMAD · Cal Burrito + Tandoori + Greens + Seal",
    dinnerSkipped: true,
    dinnerOut: false,
    meals: [
      { id: "thu_1", slot: "lunch", presetId: "cal_burrito_bowl", label: "Cal Burrito BBQ Bowl", kcal: 540, proteinG: 46, fiberG: 9 },
      { id: "thu_2", slot: "lunch", presetId: "tandoori_half", label: "Tandoori Chicken (Half)", kcal: 420, proteinG: 56 },
      { id: "thu_3", slot: "lunch", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "thu_4", slot: "seal", presetId: "whey_skyr_seal", label: "5 PM Seal: 2x Whey + Skyr", kcal: 380, proteinG: 70 },
      { id: "thu_5", slot: "seal", presetId: "mixed_nuts_30g", label: "Almonds / Walnuts (30g)", kcal: 180, proteinG: 6, fiberG: 3 },
    ],
  },
  fri: {
    focus: "OMAD · Social Dinner Out (Shield + Tandoor + Half Biryani)",
    dinnerSkipped: false,
    dinnerOut: true,
    meals: [
      { id: "fri_1", slot: "seal", presetId: "pre_social_shield", label: "Pre-Taproom Curd + Whey", kcal: 220, proteinG: 35 },
      { id: "fri_2", slot: "dinner", presetId: "tandoori_half", label: "Tandoori Chicken (Half)", kcal: 420, proteinG: 56 },
      { id: "fri_3", slot: "dinner", presetId: "fish_tikka", label: "Tandoori Fish Tikka (1 plate)", kcal: 290, proteinG: 42 },
      { id: "fri_4", slot: "dinner", presetId: "biryani_half", label: "Chicken Biryani (Half Plate)", kcal: 520, proteinG: 32 },
      { id: "fri_5", slot: "dinner", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "fri_6", slot: "dinner", presetId: "diet_coke", label: "Diet Coke / Coke Zero (330 ml)", kcal: 0, proteinG: 0 },
    ],
  },
  sat: {
    focus: "OMAD · CG Home Grill Stack + Greens + Nuts & Fruit",
    dinnerSkipped: true,
    dinnerOut: false,
    meals: [
      { id: "sat_1", slot: "lunch", presetId: "khan_saheb_tikka", label: "Khan Saheb Tikka + Charcoal", kcal: 520, proteinG: 65 },
      { id: "sat_2", slot: "lunch", presetId: "kfc_smoky_red", label: "KFC Smoky Red (3 pc)", kcal: 500, proteinG: 51 },
      { id: "sat_3", slot: "lunch", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "sat_4", slot: "seal", presetId: "whey_skyr_seal", label: "5 PM Seal: 2x Whey + Skyr", kcal: 380, proteinG: 70 },
      { id: "sat_5", slot: "seal", presetId: "mixed_nuts_30g", label: "Almonds / Walnuts (30g)", kcal: 180, proteinG: 6, fiberG: 3 },
      { id: "sat_6", slot: "seal", presetId: "seasonal_fruit_bowl", label: "Papaya / Guava / Apple (250g)", kcal: 130, proteinG: 2, fiberG: 6 },
    ],
  },
  sun: {
    focus: "OMAD · Badminton Fuel (+200 Flex) + Meghana + Seal",
    dinnerSkipped: true,
    dinnerOut: false,
    meals: [
      { id: "sun_1", slot: "primer", presetId: "taaza_whey", label: "Taaza 2 Idli + Whey/Eggs", kcal: 540, proteinG: 38 },
      { id: "sun_2", slot: "lunch", presetId: "meghana_half", label: "Meghana Leg + Eggs + 1/2 Rice", kcal: 720, proteinG: 54 },
      { id: "sun_3", slot: "lunch", presetId: "cucumber_salad_olive", label: "Cucumber-Tomato Salad + Olive Oil", kcal: 160, proteinG: 3, fiberG: 5 },
      { id: "sun_4", slot: "seal", presetId: "whey_skyr_seal", label: "5 PM Seal: 2x Whey + Skyr", kcal: 380, proteinG: 70 },
      { id: "sun_5", slot: "seal", presetId: "seasonal_fruit_bowl", label: "Papaya / Guava / Apple (250g)", kcal: 130, proteinG: 2, fiberG: 6 },
    ],
  },
};

export function inferMealSlot(date: Date = new Date()): MealSlot {
  const h = date.getHours();
  if (h < 11) return "primer";
  if (h < 16) return "lunch";
  if (h < 19) return "seal";
  return "dinner";
}

export function parseMacroLineText(raw: string): {
  label: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
} | null {
  const parts = String(raw || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;
  const label = parts[0];
  const kcal = Number(parts[1]);
  const proteinG = Number(parts[2]);
  if (!label || !Number.isFinite(kcal) || !Number.isFinite(proteinG) || kcal < 0 || proteinG < 0) {
    return null;
  }
  const numOpt = (s?: string) => {
    if (!s) return undefined;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  };
  return {
    label,
    kcal: Math.round(kcal),
    proteinG: Math.round(proteinG),
    carbsG: numOpt(parts[3]),
    fatG: numOpt(parts[4]),
    fiberG: numOpt(parts[5]),
  };
}

export function getTodayWeekdayKey(date: Date = new Date()): WeekdayKey {
  const map: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return map[date.getDay()] ?? "mon";
}

export function isPlannedMealLogged(
  meal: PlannedMealItem,
  loggedFoods: Array<{ presetId?: string; label: string }>
): boolean {
  const targetLabel = meal.label.trim().toLowerCase();
  return loggedFoods.some((f) => {
    if (meal.presetId && f.presetId && f.presetId === meal.presetId) {
      return true;
    }
    const norm = f.label.trim().toLowerCase().replace(/\s*\(\d+(\.\d+)?x\)$/, "");
    return norm === targetLabel;
  });
}

export interface NutritionCoachAdvice {
  headline: string;
  actionTip: string;
  tone: "emerald" | "amber" | "cobalt" | "violet";
  remainingKcal: number;
  remainingProteinG: number;
  currentDensity: number;
  projectedDinnerBudgetKcal: number;
  nextPlannedMeal: PlannedMealItem | null;
}

export function computeNutritionCoachAdvice(params: {
  consumedKcal: number;
  consumedProteinG: number;
  kcalCeiling: number;
  proteinTargetG: number;
  dinnerSkipped: boolean;
  dinnerOutMode: boolean;
  loggedFoods: Array<{ presetId?: string; label: string }>;
  todayPlan?: DayMealPlan;
  currentHour?: number;
  weeklyAvgKcal?: number | null;
  trainedFastedBeforeNoon?: boolean;
  trendKg?: number | null;
}): NutritionCoachAdvice {
  const {
    consumedKcal,
    consumedProteinG,
    kcalCeiling,
    proteinTargetG,
    dinnerSkipped,
    dinnerOutMode,
    loggedFoods,
    todayPlan,
    currentHour = new Date().getHours(),
    weeklyAvgKcal = null,
    trainedFastedBeforeNoon = false,
    trendKg = null,
  } = params;
  const weightTag =
    typeof trendKg === "number" && Number.isFinite(trendKg) && trendKg > 40
      ? `${Math.round(trendKg)} kg`
      : "your current trend mass";

  const remainingKcal = Math.max(0, kcalCeiling - consumedKcal);
  const remainingProteinG = Math.max(0, proteinTargetG - consumedProteinG);
  const currentDensity =
    consumedKcal > 0 ? Math.round(((consumedProteinG * 100) / consumedKcal) * 10) / 10 : 0;

  const nextPlannedMeal =
    todayPlan?.meals.find((m) => !isPlannedMealLogged(m, loggedFoods)) ?? null;

  const projectedDinnerBudgetKcal = dinnerOutMode
    ? remainingKcal
    : dinnerSkipped
      ? 0
      : Math.min(600, remainingKcal);

  if (consumedKcal === 0) {
    if (trainedFastedBeforeNoon && currentHour >= 11) {
      return {
        headline: "Morning lift logged fasted - break fast with protein soon",
        actionTip:
          "Take 1-1.5x Whey (+25-38g P) or start your OMAD main meal early so post-workout MPS is not delayed until evening.",
        tone: "amber",
        remainingKcal,
        remainingProteinG,
        currentDensity,
        projectedDinnerBudgetKcal,
        nextPlannedMeal,
      };
    }

    return {
      headline:
        currentHour < 12
          ? "OMAD fast active - zero kcal until your eating window"
          : currentHour >= 18
            ? `OMAD Dinner window: ${kcalCeiling} kcal & ${proteinTargetG}g P budget untouched`
            : nextPlannedMeal
              ? `OMAD window ready: ${nextPlannedMeal.label}`
              : `OMAD window open - aim for ${proteinTargetG}g P + >=1,650 kcal`,
      actionTip:
        currentHour < 12
          ? "Stay on water, electrolytes, black coffee, or Monster White (>=8h pre-sleep). Break fast with whole-food protein + greens."
          : currentHour >= 18
            ? "Build your full OMAD dinner plate in Fuel - lead with S-tier grilled/tandoor protein + greens + Whey/Skyr top-up."
            : "Pair whole-food protein, greens, and healthy fats with your Whey/Skyr Seal so evening fasting stays effortless.",
      tone: "cobalt",
      remainingKcal,
      remainingProteinG,
      currentDensity,
      projectedDinnerBudgetKcal,
      nextPlannedMeal,
    };
  }

  // Guard against accidental crash dieting (<1,500 kcal sealed / <1,650 kcal floor)
  if (dinnerSkipped && consumedKcal < 1500) {
    return {
      headline: `OMAD sealed light (${consumedKcal} kcal) - protect your calorie floor`,
      actionTip: `Under 1,500 kcal at ${weightTag} risks late-night cravings, lean-mass loss, and gallbladder stress. Add whole eggs, nuts, fruit, or rice toward >=1,650 kcal.`,
      tone: "amber",
      remainingKcal,
      remainingProteinG,
      currentDensity,
      projectedDinnerBudgetKcal: 0,
      nextPlannedMeal,
    };
  }

  if (consumedKcal > kcalCeiling) {
    const overKcal = consumedKcal - kcalCeiling;
    const weeklyNote =
      weeklyAvgKcal !== null
        ? `7d avg is ${weeklyAvgKcal} kcal/day (still a clean cut at ${weightTag}).`
        : `At ${weightTag}, ~${Math.max(1650, kcalCeiling)} kcal keeps fat loss steady.`;
    return {
      headline: `+${overKcal} kcal over ${kcalCeiling} target (${consumedProteinG}g P logged)`,
      actionTip: `No crash compensation or punishment cardio needed - ${weeklyNote} Close solid food cleanly and resume tomorrow.`,
      tone: "amber",
      remainingKcal: 0,
      remainingProteinG,
      currentDensity,
      projectedDinnerBudgetKcal: 0,
      nextPlannedMeal: null,
    };
  }

  if (remainingProteinG <= 0) {
    return {
      headline: `OMAD protein locked (${consumedProteinG}g P) with ${remainingKcal} kcal left`,
      actionTip: dinnerOutMode
        ? `Dinner Out budget: up to ${remainingKcal} kcal. Stick to grilled starters + veg; skip mindless desserts.`
        : consumedKcal < 1500
          ? `Protein is hit, but add ~250 kcal of healthy fats/greens/fruit before closing so you hit >=1,650 kcal.`
          : "Close your OMAD window cleanly - stick to water, electrolytes, or Diet Coke until tomorrow.",
      tone: "emerald",
      remainingKcal,
      remainingProteinG: 0,
      currentDensity,
      projectedDinnerBudgetKcal,
      nextPlannedMeal,
    };
  }

  if (dinnerOutMode) {
    const neededDensity =
      remainingKcal > 0
        ? Math.round(((remainingProteinG * 100) / remainingKcal) * 10) / 10
        : 15;
    return {
      headline: `Dinner Out budget: ${remainingKcal} kcal left (${remainingProteinG}g P needed)`,
      actionTip:
        neededDensity >= 9
          ? `Need S-tier density (${neededDensity}g P / 100 kcal): order Tandoori Chicken, Fish Tikka, or Prawns; skip naan & creamy gravies.`
          : `Pick a dry tandoor protein starter first, build multi-dish plate in Fuel, and keep drinks with Diet Coke/soda.`,
      tone: "violet",
      remainingKcal,
      remainingProteinG,
      currentDensity,
      projectedDinnerBudgetKcal,
      nextPlannedMeal,
    };
  }

  if (dinnerSkipped && remainingProteinG > 25) {
    return {
      headline: `Add ${remainingProteinG}g P before closing your OMAD window`,
      actionTip:
        remainingProteinG >= 55
          ? "Finish with 2x Whey + Skyr Seal (+70g P / 380 kcal) before closing your OMAD window."
          : `Top up with ${remainingProteinG <= 25 ? "1x Whey" : "Chicken Tikka / Whey + Skyr"} and seal today's OMAD fast.`,
      tone: currentHour >= 17 ? "amber" : "cobalt",
      remainingKcal,
      remainingProteinG,
      currentDensity,
      projectedDinnerBudgetKcal,
      nextPlannedMeal,
    };
  }

  const reqDensity =
    remainingKcal > 0
      ? Math.round(((remainingProteinG * 100) / remainingKcal) * 10) / 10
      : 12;

  return {
    headline: `${remainingProteinG}g P & ${remainingKcal} kcal remaining (Avg density: ${currentDensity}g/100)`,
    actionTip:
      reqDensity >= 9.5
        ? `Remaining food needs >= ${reqDensity}g P / 100 kcal (S-tier): lean on Whey, Skyr, Eggs, or Tandoori cuts.`
        : `On pace for your cut - any A/S-tier plate + greens keeps today's deficit sustainable.`,
    tone: reqDensity >= 11 ? "amber" : "emerald",
    remainingKcal,
    remainingProteinG,
    currentDensity,
    projectedDinnerBudgetKcal,
    nextPlannedMeal,
  };
}

