import { FOOD_PRESETS, type FoodPreset } from "./catalog/foods";

export interface ParsedFoodSegment {
  label: string;
  presetId?: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG: number;
  fiberG?: number;
  confidence: "catalog" | "unit_calc" | "heuristic";
}

export interface NaturalParseResult {
  items: ParsedFoodSegment[];
  unmatched: string[];
  totals: {
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    fiberG: number;
  };
}

export function estimateDefaultFatG(kcal: number, proteinG: number): number {
  if (kcal <= 0) return 0;
  return Math.round(Math.min(45, Math.max(2, ((kcal - proteinG * 4) * 0.3) / 9)));
}

const PRESET_MAP: ReadonlyMap<string, FoodPreset> = new Map(
  FOOD_PRESETS.map((p) => [p.id, p])
);

function parseNumberOrWord(token: string): number {
  const clean = token.trim().toLowerCase();
  if (clean === "half" || clean === "1/2") return 0.5;
  if (clean === "quarter" || clean === "1/4") return 0.25;
  const n = Number(clean);
  return Number.isFinite(n) ? n : 1;
}

function parseExplicitNumericLine(trimmed: string): ParsedFoodSegment | null {
  if (trimmed.includes("|")) {
    const parts = trimmed
      .split("|")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 3) {
      const kcalNum = Number(parts[1].replace(/[^\d.]/g, ""));
      const protNum = Number(parts[2].replace(/[^\d.]/g, ""));
      const fatNum = parts[3] ? Number(parts[3].replace(/[^\d.]/g, "")) : NaN;
      const fibNum = parts[4] ? Number(parts[4].replace(/[^\d.]/g, "")) : NaN;
      if (Number.isFinite(kcalNum) && kcalNum > 0) {
        const proteinG = Number.isFinite(protNum) ? Math.round(protNum) : 0;
        const kcal = Math.round(kcalNum);
        return {
          label: parts[0],
          kcal,
          proteinG,
          fatG: Number.isFinite(fatNum)
            ? Math.round(fatNum)
            : estimateDefaultFatG(kcal, proteinG),
          fiberG: Number.isFinite(fibNum) ? Math.round(fibNum) : undefined,
          confidence: "catalog",
        };
      }
    }
  }

  const inlineMatch = trimmed.match(
    /^([a-zA-Z0-9\s,'()/-]+?)\s+(\d{2,4})\s*(?:kcal|cal)?\s+(\d{1,3})\s*p(?:\s+(\d{1,3})\s*f)?(?:\s+(\d{1,3})\s*fb)?$/i
  );
  if (inlineMatch) {
    const kcal = Math.round(Number(inlineMatch[2]));
    const proteinG = Math.round(Number(inlineMatch[3]));
    const fatG = inlineMatch[4]
      ? Math.round(Number(inlineMatch[4]))
      : estimateDefaultFatG(kcal, proteinG);
    const fiberG = inlineMatch[5] ? Math.round(Number(inlineMatch[5])) : undefined;
    return {
      label: inlineMatch[1].trim(),
      kcal,
      proteinG,
      fatG,
      fiberG,
      confidence: "catalog",
    };
  }

  return null;
}

function splitMultiItems(raw: string): string[] {
  const shielded = raw
    .replace(/burgers\s*&\s*wings/gi, "Burgers __AMP__ Wings")
    .replace(/salt\s*&\s*pepper/gi, "Salt __AMP__ Pepper");
  return shielded
    .split(/[+,;&]|\band\b|\bwith\b|\bplus\b/i)
    .map((part) => part.replace(/__AMP__/g, "&").trim())
    .filter(Boolean);
}

interface SegmentUnits {
  grams: number | null;
  cups: number | null;
  count: number | null;
  cookedMode: boolean;
  richMode: boolean;
  isHalf: boolean;
  noBread: boolean;
  doubleExtra: boolean;
}

function extractUnits(part: string): SegmentUnits {
  const gramMatch = part.match(
    /(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*(?:g|gm|gms|grams?)\b/i
  );
  const grams = gramMatch
    ? gramMatch[2]
      ? (Number(gramMatch[1]) + Number(gramMatch[2])) / 2
      : Number(gramMatch[1])
    : null;

  const cupMatch = part.match(
    /\b(half|quarter|1\/2|1\/4|\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*(?:cup|cups|katori)\b/i
  );
  const cups = cupMatch
    ? cupMatch[2]
      ? (parseNumberOrWord(cupMatch[1]) + Number(cupMatch[2])) / 2
      : parseNumberOrWord(cupMatch[1])
    : null;

  const unitCountMatch = part.match(
    /\b(half|1\/2|\d+(?:\.\d+)?)\s*(?:pc|pcs|piece|pieces|wings?|eggs?|scoops?|rotis?|phulkas?|chapatis?|naans?|idlis?|dosas?|pegs?|pints?|shots?)\b/i
  );
  const leadCountMatch = part.match(/^(\d+(?:\.\d+)?)\s*(?:x\b|\s+)/i);
  const bareDashLeadMatch = part.match(/^(\d+(?:\.\d+)?)-/);

  let count: number | null = null;
  if (unitCountMatch) {
    count = parseNumberOrWord(unitCountMatch[1]);
  } else if (bareDashLeadMatch && !gramMatch && !cupMatch) {
    count = Number(bareDashLeadMatch[1]);
  } else if (leadCountMatch && !gramMatch && !cupMatch) {
    count = Number(leadCountMatch[1]);
  }

  if (count !== null) {
    count = Math.min(20, Math.max(0.25, count));
  }

  const cookedMode = /\b(cooked|boiled|grilled|plated)\b/i.test(part);
  const richMode = /\b(butter|rich|creamy|malai|restaurant|ghee)\b/i.test(part);
  const isHalf = /\b(half|1\/2)\b/i.test(part);
  const noBread = /\b(no\s*bread|no\s*toast|no\s*flatbread|hold\s*bread|hold\s*toast|solo)\b/i.test(part);
  const doubleExtra = /\b(double|2x)\b/i.test(part);

  return {
    grams,
    cups,
    count,
    cookedMode,
    richMode,
    isHalf,
    noBread,
    doubleExtra,
  };
}

function buildPresetSegment(presetId: string, mult = 1, labelOverride?: string): ParsedFoodSegment | null {
  const p = PRESET_MAP.get(presetId);
  if (!p) return null;
  return {
    label: labelOverride ?? (mult === 1 ? p.shortLabel : `${p.shortLabel} (${mult}x)`),
    presetId: mult === 1 ? p.id : p.id,
    kcal: Math.round(p.kcal * mult),
    proteinG: Math.round(p.proteinG * mult),
    carbsG: p.carbsG !== undefined ? Math.round(p.carbsG * mult) : undefined,
    fatG: Math.round((p.fatG ?? 0) * mult),
    fiberG: p.fiberG !== undefined ? Math.round(p.fiberG * mult) : undefined,
    confidence: "catalog",
  };
}

const LEGACY_HEURISTICS: Array<{
  re: RegExp;
  label: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
}> = [
  { re: /\bsamosa\b/i, label: "Samosa", kcal: 180, protein: 4, carbs: 20, fat: 9, fiber: 2 },
  { re: /\b(chai|tea)\b/i, label: "Chai / Tea", kcal: 90, protein: 2, carbs: 12, fat: 3, fiber: 0 },
  { re: /\b(black coffee|espresso|americano)\b/i, label: "Black Coffee", kcal: 5, protein: 0, carbs: 1, fat: 0, fiber: 0 },
  { re: /\b(coffee|latte|cappuccino)\b/i, label: "Milk Coffee", kcal: 110, protein: 4, carbs: 12, fat: 4, fiber: 0 },
  { re: /\b(biryani)\b/i, label: "Biryani", kcal: 680, protein: 28, carbs: 74, fat: 24, fiber: 3 },
  { re: /\b(dosa)\b/i, label: "Dosa", kcal: 240, protein: 6, carbs: 36, fat: 8, fiber: 2 },
  { re: /\b(idli)\b/i, label: "Idli", kcal: 110, protein: 3, carbs: 22, fat: 1, fiber: 1 },
  { re: /\b(omelette|omlette)\b/i, label: "Omelette", kcal: 220, protein: 16, carbs: 2, fat: 15, fiber: 0 },
  { re: /\b(sandwich|burger|wrap)\b/i, label: "Sandwich / Burger", kcal: 460, protein: 20, carbs: 46, fat: 18, fiber: 3 },
  { re: /\b(pizza)\b/i, label: "Pizza", kcal: 580, protein: 22, carbs: 64, fat: 24, fiber: 3 },
  { re: /\b(dal|thali)\b/i, label: "Dal / Thali", kcal: 420, protein: 16, carbs: 56, fat: 12, fiber: 6 },
  { re: /\b(salad)\b/i, label: "Chicken Salad", kcal: 320, protein: 26, carbs: 16, fat: 14, fiber: 4 },
  { re: /\b(wings?)\b/i, label: "Grilled Wings (pc)", kcal: 80, protein: 7, carbs: 2, fat: 5, fiber: 0 },
  { re: /\b(snack|biscuit|chips|namkeen|bite)\b/i, label: "Snack", kcal: 250, protein: 5, carbs: 28, fat: 11, fiber: 1 },
];

function matchSingleSegment(part: string): ParsedFoodSegment | null {
  const u = extractUnits(part);

  // Tier 1: Specific Brand & Catalog Aliases (Hebe's, Leon's, Social, Party)
  if (/\bgarlic\s+chicken\b.*\bbowl\b|\bbowl\b.*\bgarlic\s+chicken\b|\bgarlic\s+chicken\s+rice\s+bowl\b/i.test(part)) {
    return buildPresetSegment("hebe_garlic_chicken_bowl", u.count ?? 1);
  }
  if (/\bpaprika\b.*\bbowl\b|\bbowl\b.*\bpaprika\b/i.test(part)) {
    return buildPresetSegment("hebe_paprika_chicken_bowl", u.count ?? 1);
  }
  if (/\bsalsa\s+shrimps?\b/i.test(part)) {
    return buildPresetSegment("hebe_salsa_shrimps", u.count ?? 1);
  }
  if (/\bextra\s+chicken\b/i.test(part)) {
    const qty = u.doubleExtra ? 2 : u.count ?? 1;
    return buildPresetSegment("hebe_addon_chicken", qty);
  }
  if (/\bsalsa\s+egg\b/i.test(part)) {
    return buildPresetSegment(u.noBread ? "hebe_salsa_solo" : "hebe_salsa_toast", u.count ?? 1);
  }
  if (/\bchicken\s+om(?:e)?lette\b/i.test(part)) {
    return buildPresetSegment(u.noBread ? "hebe_chicken_omelette" : "hebe_chicken_omelette_toast", u.count ?? 1);
  }
  if (/\b(?:banana\s+almond|almond\s+banana)(?:\s+milk)?\s*shake\b/i.test(part)) {
    return buildPresetSegment("hebe_banana_almond", u.count ?? 1);
  }
  if (/\b(?:leon'?s\s+)?(?:spicy\s+)?southwest(?:\s+spicy)?(?:\s+chicken)?\s+salad\b/i.test(part)) {
    return buildPresetSegment("leons_southwest_salad", u.count ?? 1);
  }
  if (/\b(?:leon'?s\s+)?peri[\s-]*peri\s+wings?\b/i.test(part)) {
    const pieces = u.count ?? 4;
    if (pieces === 4) return buildPresetSegment("leons_peri_wings_4", 1);
    if (pieces === 6) return buildPresetSegment("leons_peri_wings_6", 1);
    return {
      label: `Leon's Peri-Peri Wings (${pieces} pcs)`,
      presetId: pieces === 4 ? "leons_peri_wings_4" : undefined,
      kcal: Math.round(79.25 * pieces),
      proteinG: Math.round(7 * pieces),
      carbsG: Math.round(1.5 * pieces),
      fatG: Math.round(5 * pieces),
      fiberG: 0,
      confidence: "catalog",
    };
  }
  if (/\b(?:whisky|whiskey|vodka|gin|rum|scotch)\b/i.test(part)) {
    const pegs = u.count ?? 1;
    return buildPresetSegment("whisky_peg", pegs);
  }
  if (/\bbeer\b/i.test(part)) {
    const pints = u.count ?? 1;
    return buildPresetSegment("beer_pint", pints);
  }
  if (/\bchicken\s+tikka\b/i.test(part)) {
    const pcs = u.count ?? 6;
    return buildPresetSegment("chicken_tikka_6", Math.round((pcs / 6) * 100) / 100);
  }
  if (/\btandoori\s+chicken\b/i.test(part)) {
    const mult = u.isHalf && u.count === null ? 1 : u.count ?? 1;
    return buildPresetSegment("tandoori_half", mult);
  }

  // Tier 2: Unit-Scaled Indian Home & Staple Rules
  if (
    /\bchicken\s*(?:gravy|curry|masala)\b/i.test(part) ||
    (/\bchicken\b/i.test(part) &&
      !/\b(?:grilled|boiled|breast|salad|wings?|biryani|bowl|tikka|tandoori|omelette|omlette|sandwich|burger|wrap)\b/i.test(
        part
      ))
  ) {
    const grams = u.grams ?? 250;
    const rawDensity = u.cookedMode ? 1.33 : 1;
    const effGrams = grams * rawDensity;
    const extraOilPer100 = u.richMode ? 45 : 0;
    const extraFatPer100 = u.richMode ? 4 : 0;
    const kcal = Math.round(((172 + extraOilPer100) * effGrams) / 100);
    const proteinG = Math.round((23 * effGrams) / 100);
    const carbsG = Math.round((4 * effGrams) / 100);
    const fatG = Math.round(((7 + extraFatPer100) * effGrams) / 100);
    const fiberG = Math.max(1, Math.round((0.8 * grams) / 100));
    const basisNote = u.cookedMode ? "cooked" : "raw";
    return {
      label: `Home Chicken Gravy (${Math.round(grams)}g ${basisNote})`,
      kcal,
      proteinG,
      carbsG,
      fatG,
      fiberG,
      confidence: "unit_calc",
    };
  }

  if (/\b(?:grilled|boiled|breast)\s+chicken\b|\bchicken\s+(?:breast|grilled)\b/i.test(part)) {
    const grams = u.grams ?? 200;
    return {
      label: `Grilled Chicken (${Math.round(grams)}g)`,
      presetId: grams === 200 ? "chicken_breast_200g" : undefined,
      kcal: Math.round((155 * grams) / 100),
      proteinG: Math.round((26 * grams) / 100),
      carbsG: 0,
      fatG: Math.round((5 * grams) / 100),
      fiberG: 0,
      confidence: "unit_calc",
    };
  }

  if (/\b(?:white|steamed|cooked|plain|brown)?\s*rice\b/i.test(part)) {
    if (u.grams !== null) {
      return {
        label: `Cooked Rice (${Math.round(u.grams)}g)`,
        kcal: Math.round((130 * u.grams) / 100),
        proteinG: Math.round((2.7 * u.grams) / 100),
        carbsG: Math.round((28 * u.grams) / 100),
        fatG: Math.round((0.3 * u.grams) / 100),
        fiberG: Math.round((0.6 * u.grams) / 100),
        confidence: "unit_calc",
      };
    }
    const cups = u.cups ?? (u.isHalf ? 0.5 : u.count ?? 1);
    return {
      label: `Cooked Rice (${cups} cup${cups === 1 ? "" : "s"})`,
      presetId:
        cups === 0.5 ? "cooked_rice_half_cup" : cups === 1 ? "cooked_rice_1_cup" : undefined,
      kcal: Math.round(210 * cups),
      proteinG: Math.round(4 * cups),
      carbsG: Math.round(45 * cups),
      fatG: Math.round(0.5 * cups),
      fiberG: Math.max(0, Math.round(1 * cups)),
      confidence: "unit_calc",
    };
  }

  if (/\b(?:roti|phulka|chapati|naan)\b/i.test(part)) {
    const isNaan = /\bnaan\b/i.test(part);
    const pcs = u.count ?? (u.isHalf ? 0.5 : 2);
    return {
      label: `${isNaan ? "Naan" : "Roti / Phulka"} (${pcs})`,
      kcal: Math.round((isNaan ? 240 : 105) * pcs),
      proteinG: Math.round((isNaan ? 7 : 3) * pcs),
      carbsG: Math.round((isNaan ? 42 : 21) * pcs),
      fatG: Math.round((isNaan ? 5 : 1) * pcs),
      fiberG: Math.round((isNaan ? 2 : 2.5) * pcs),
      confidence: "unit_calc",
    };
  }

  if (/\b(?:whey|protein\s+shake)\b/i.test(part)) {
    const scoops = u.count ?? (u.isHalf ? 0.5 : 1);
    return buildPresetSegment("whey_1x", scoops, `Whey (${scoops}x)`);
  }

  if (/\b(?:skyr|greek\s+yogurt)\b/i.test(part)) {
    const grams = u.grams ?? 200;
    return {
      label: `Skyr / Greek Yogurt (${Math.round(grams)}g)`,
      presetId: grams === 200 ? "skyr_200g" : undefined,
      kcal: Math.round((65 * grams) / 100),
      proteinG: Math.round((10 * grams) / 100),
      carbsG: Math.round((4.5 * grams) / 100),
      fatG: Math.round((0.5 * grams) / 100),
      fiberG: 0,
      confidence: "unit_calc",
    };
  }

  if (/\b(?:curd|dahi|yogurt)\b/i.test(part)) {
    const grams = u.grams ?? 200;
    return {
      label: `Plain Curd (${Math.round(grams)}g)`,
      presetId: grams === 200 ? "curd_bowl" : undefined,
      kcal: Math.round((70 * grams) / 100),
      proteinG: Math.round((4 * grams) / 100),
      carbsG: Math.round((5 * grams) / 100),
      fatG: Math.round((3.5 * grams) / 100),
      fiberG: 0,
      confidence: "unit_calc",
    };
  }

  if (/\b(?:boiled\s+|whole\s+)?eggs?\b/i.test(part)) {
    const pcs = u.count ?? 2;
    return {
      label: `${pcs} Whole Egg${pcs === 1 ? "" : "s"}`,
      presetId: pcs === 2 ? "boiled_eggs_2" : pcs === 4 ? "eggs_4_whole" : undefined,
      kcal: Math.round(75 * pcs),
      proteinG: Math.round(6.3 * pcs),
      carbsG: Math.round(0.5 * pcs),
      fatG: Math.round(5.2 * pcs),
      fiberG: 0,
      confidence: "unit_calc",
    };
  }

  if (/\bpaneer\b/i.test(part)) {
    const grams = u.grams ?? 150;
    return {
      label: `Paneer (${Math.round(grams)}g)`,
      kcal: Math.round((265 * grams) / 100),
      proteinG: Math.round((18 * grams) / 100),
      carbsG: Math.round((3 * grams) / 100),
      fatG: Math.round((20 * grams) / 100),
      fiberG: 0,
      confidence: "unit_calc",
    };
  }

  if (/\b(?:psyllium|isabgol)\b/i.test(part)) {
    return buildPresetSegment("psyllium_husk_1tbsp", u.count ?? 1);
  }

  // Tier 3: Legacy heuristic fallback (with proper 0.5x half support)
  const mult = u.count ?? (u.isHalf ? 0.5 : 1);
  for (const h of LEGACY_HEURISTICS) {
    if (h.re.test(part)) {
      return {
        label: mult === 1 ? h.label : `${h.label} (${mult}x)`,
        kcal: Math.round(h.kcal * mult),
        proteinG: Math.round(h.protein * mult),
        carbsG: Math.round(h.carbs * mult),
        fatG: Math.round(h.fat * mult),
        fiberG: h.fiber !== undefined ? Math.round(h.fiber * mult) : undefined,
        confidence: "heuristic",
      };
    }
  }

  return null;
}

export function parseFoodInput(raw: string): NaturalParseResult {
  const trimmed = raw.trim();
  const empty: NaturalParseResult = {
    items: [],
    unmatched: [],
    totals: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 },
  };
  if (!trimmed) return empty;

  const explicit = parseExplicitNumericLine(trimmed);
  if (explicit) {
    return {
      items: [explicit],
      unmatched: [],
      totals: {
        kcal: explicit.kcal,
        proteinG: explicit.proteinG,
        carbsG: explicit.carbsG ?? 0,
        fatG: explicit.fatG,
        fiberG: explicit.fiberG ?? 0,
      },
    };
  }

  const parts = splitMultiItems(trimmed);
  const items: ParsedFoodSegment[] = [];
  const unmatched: string[] = [];

  for (const part of parts) {
    const matched = matchSingleSegment(part);
    if (matched) {
      items.push(matched);
    } else {
      unmatched.push(part);
    }
  }

  const totals = items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + item.kcal,
      proteinG: acc.proteinG + item.proteinG,
      carbsG: acc.carbsG + (item.carbsG ?? 0),
      fatG: acc.fatG + item.fatG,
      fiberG: acc.fiberG + (item.fiberG ?? 0),
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 }
  );

  return { items, unmatched, totals };
}
