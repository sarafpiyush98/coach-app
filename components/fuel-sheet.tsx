"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookmarkPlus,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Flame,
  HelpCircle,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Timer,
  Trash2,
  UtensilsCrossed,
  Wind,
  X,
} from "lucide-react";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";
import {
  evaluateFoodViability,
  FOOD_PRESETS,
  getPresetsForContext,
  type FoodPreset,
  type FoodTier,
  type MealSlot,
} from "@/lib/monarch-catalog";
import {
  createEmptyDay,
  EPOCH_START_DATE,
  FAT_FLOOR_G,
  FIBER_FLOOR_G,
  getDailyTotals,
  getFrequentFoodKeys,
  resolvePriorNightDateKey,
  useMonarchStore,
  type FoodLogEntry,
  type SavedFoodItem,
} from "@/lib/monarch-store";
import { isPriorNightGraceWindow, useTodayKey } from "@/lib/use-today-key";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { shiftDateKey } from "@/lib/weight-engine";
import { dispatchCue, playQuestComplete, playSystemPing } from "@/lib/sounds";
import { emitVfx } from "@/lib/vfx-bus";

export type FuelTab = "quick" | "bridge" | "saved" | "custom";

type CatalogFilter = "All" | "Huel" | "Hebe's" | "Whey" | "Eggs" | "Tandoori";

const CATALOG_FILTERS: CatalogFilter[] = [
  "All",
  "Huel",
  "Hebe's",
  "Whey",
  "Eggs",
  "Tandoori",
];

const QUICK_STAPLE_CARDS: Array<{ id: string; title: string }> = [
  { id: "huel_black", title: "Huel Black" },
  { id: "whey_skyr_seal", title: "2x Whey + Skyr" },
  { id: "whey_1x", title: "1x Whey" },
  { id: "eggs_4_whole", title: "4 Whole Eggs" },
  { id: "skyr_200g", title: "Skyr 200g" },
  { id: "chicken_breast_200g", title: "Grilled Chicken" },
];

const ROUGH_LOG_PRESETS: Array<{
  key: string;
  label: string;
  kcal: number;
  proteinG: number;
  fatG: number;
  isSeal?: boolean;
}> = [
  { key: "rough:snack", label: "Light Snack (~250)", kcal: 250, proteinG: 6, fatG: 10 },
  { key: "rough:normal", label: "Normal Meal (~650)", kcal: 650, proteinG: 28, fatG: 22 },
  { key: "rough:heavy", label: "Heavy / Out (~1050)", kcal: 1050, proteinG: 35, fatG: 38 },
  {
    key: "rough:protein",
    label: "Protein Hit (~150)",
    kcal: 150,
    proteinG: 25,
    fatG: 3,
    isSeal: true,
  },
];

const HEBE_BASE_IDS = [
  { id: "hebe_salsa_chicken", short: "Salsa + Chkn" },
  { id: "hebe_salsa_shrimps", short: "Salsa + Shrimps" },
  { id: "hebe_chicken_bowl", short: "Chkn Bowl" },
  { id: "hebe_chicken_omelette", short: "Chkn Omelette" },
  { id: "hebe_egg_inside_egg", short: "Egg-in-Egg" },
  { id: "hebe_salsa_solo", short: "Salsa Solo" },
];

const HEBE_ADDON_IDS = [
  { id: "hebe_addon_chicken", short: "+Chicken (30P)" },
  { id: "hebe_addon_shrimps", short: "+Shrimps (22P)" },
  { id: "hebe_addon_egg", short: "+Egg (6P)" },
];

const ABS_COUNTER_STATIONS = [
  {
    presetId: "abs_counter_tandoori",
    label: "Tandoori / Seekh",
    unitLabel: "Plate (~150g)",
    kcal: 240,
    proteinG: 32,
    carbsG: 2,
    fatG: 11,
  },
  {
    presetId: "abs_counter_seafood",
    label: "Prawns / Fish",
    unitLabel: "Plate (~150g)",
    kcal: 180,
    proteinG: 28,
    carbsG: 2,
    fatG: 6,
  },
  {
    presetId: "abs_counter_exotic",
    label: "Exotic / Mushroom",
    unitLabel: "Plate (~150g)",
    kcal: 160,
    proteinG: 12,
    carbsG: 6,
    fatG: 9,
  },
  {
    presetId: "abs_counter_main",
    label: "Main / Dessert",
    unitLabel: "Serving",
    kcal: 320,
    proteinG: 14,
    carbsG: 30,
    fatG: 16,
  },
];

const SLOT_OPTIONS: Array<{ id: MealSlot; label: string }> = [
  { id: "lunch", label: "OMAD Main" },
  { id: "seal", label: "Protein Seal" },
  { id: "dinner", label: "Dinner Out" },
  { id: "primer", label: "Primer / AM" },
];

const KCAL_CHIPS = [300, 500, 700, 900];
const PROTEIN_CHIPS = [20, 35, 50, 65];
const FAT_CHIPS = [0, 10, 20, 30];
const BACKFILL_MULTIPLIERS = [0.5, 1, 1.5, 2];

const DAILY_STAPLE_RANK_IDS = new Set([
  "huel_black",
  "huel_white",
  "whey_skyr_seal",
  "eggs_4_whole",
  "whey_1x",
  "skyr_200g",
  "chicken_breast_200g",
]);

const PHRASE_HEURISTICS: Array<{
  re: RegExp;
  kcal: number;
  protein: number;
  fat: number;
}> = [
  { re: /\bsamosa\b/i, kcal: 180, protein: 4, fat: 9 },
  { re: /\b(chai|tea)\b/i, kcal: 90, protein: 2, fat: 3 },
  { re: /\b(coffee|latte|cappuccino)\b/i, kcal: 110, protein: 4, fat: 4 },
  { re: /\b(black coffee|espresso|americano)\b/i, kcal: 5, protein: 0, fat: 0 },
  { re: /\b(tandoori|tikka|kebab|grill(?:ed)? chicken)\b/i, kcal: 380, protein: 46, fat: 14 },
  { re: /\b(roti|chapati|phulka|naan)\b/i, kcal: 120, protein: 3, fat: 3 },
  { re: /\b(biryani)\b/i, kcal: 680, protein: 28, fat: 24 },
  { re: /\b(dosa)\b/i, kcal: 240, protein: 6, fat: 8 },
  { re: /\b(idli)\b/i, kcal: 130, protein: 4, fat: 1 },
  { re: /\b(omelette|omlette|egg)\b/i, kcal: 220, protein: 16, fat: 15 },
  { re: /\b(whey|protein shake|shake)\b/i, kcal: 180, protein: 26, fat: 4 },
  { re: /\b(skyr|curd|yogurt|dahi)\b/i, kcal: 130, protein: 14, fat: 3 },
  { re: /\b(sandwich|burger|wrap)\b/i, kcal: 460, protein: 20, fat: 18 },
  { re: /\b(pizza)\b/i, kcal: 580, protein: 22, fat: 24 },
  { re: /\b(dal|rice|bowl|thali|curry)\b/i, kcal: 450, protein: 18, fat: 14 },
  { re: /\b(snack|biscuit|chips|namkeen|bite)\b/i, kcal: 250, protein: 5, fat: 11 },
];

function estimateDefaultFatG(kcal: number, proteinG: number): number {
  if (kcal <= 0) return 0;
  return Math.round(Math.min(45, Math.max(2, ((kcal - proteinG * 4) * 0.3) / 9)));
}

function estimatePhraseMacros(raw: string): {
  label: string;
  kcal: string;
  protein: string;
  fat: string;
} | null {
  const parts = raw
    .split(/[+,&]|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  let totalKcal = 0;
  let totalP = 0;
  let totalF = 0;
  let hits = 0;

  for (const part of parts) {
    const qtyMatch = part.match(/\b(\d+)\b/);
    const isHalf = /\bhalf\b/i.test(part);
    const qty = qtyMatch ? Math.min(6, Math.max(1, Number(qtyMatch[1]))) : 1;
    let partMatched = false;
    for (const h of PHRASE_HEURISTICS) {
      if (h.re.test(part)) {
        const mult = isHalf && qty === 1 ? 1 : qty;
        totalKcal += h.kcal * mult;
        totalP += h.protein * mult;
        totalF += h.fat * mult;
        hits++;
        partMatched = true;
        break;
      }
    }
    if (!partMatched) continue;
  }

  if (hits === 0) return null;
  return {
    label: raw.trim(),
    kcal: String(Math.round(totalKcal)),
    protein: String(Math.round(totalP)),
    fat: String(Math.round(totalF)),
  };
}

function parseMacroLineText(raw: string): {
  label: string;
  kcal: string;
  protein: string;
  fat?: string;
  fiber?: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes("|")) {
    const parts = trimmed
      .split("|")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 3) {
      const kcalMatch = parts[1].match(/\d+/);
      const pMatch = parts[2].match(/\d+/);
      const fMatch = parts[3]?.match(/\d+/);
      const fbMatch = parts[4]?.match(/\d+/);
      if (kcalMatch && pMatch) {
        return {
          label: parts[0],
          kcal: kcalMatch[0],
          protein: pMatch[0],
          ...(fMatch ? { fat: fMatch[0] } : {}),
          ...(fbMatch ? { fiber: fbMatch[0] } : {}),
        };
      }
    }
  }

  const inlineMatch = trimmed.match(
    /^(.*?)\s+(\d{2,4})\s*(?:kcal|cal)?[\s,/-]+(\d{1,3})\s*(?:g\s*p|p|g)?(?:\s*[\s,/-]+(\d{1,3})\s*(?:g\s*f|f))?(?:\s*[\s,/-]+(\d{1,2})\s*(?:g\s*fib|fib|fb))?\b/i
  );
  if (inlineMatch) {
    return {
      label: inlineMatch[1].trim() || "Custom Dish",
      kcal: inlineMatch[2],
      protein: inlineMatch[3],
      ...(inlineMatch[4] ? { fat: inlineMatch[4] } : {}),
      ...(inlineMatch[5] ? { fiber: inlineMatch[5] } : {}),
    };
  }
  return estimatePhraseMacros(trimmed);
}

export function tierBadgeStyle(tier: FoodTier): string {
  if (tier === "S") {
    return "bg-[#22c55e]/15 text-[#4ade80] border border-[#22c55e]/35";
  }
  if (tier === "A") {
    return "bg-[rgba(var(--sys-rgb),0.15)] text-[var(--sys-accent)] border border-[rgba(var(--sys-rgb),0.35)]";
  }
  if (tier === "B") {
    return "bg-[#f59e0b]/15 text-[#fbbf24] border border-[#f59e0b]/35";
  }
  if (tier === "C") {
    return "bg-[var(--surface-2)] text-[var(--text-primary)] border border-[var(--border-subtle)]";
  }
  if (tier === "M") {
    return "bg-[#10b981]/15 text-[#34d399] border border-[#10b981]/35";
  }
  if (tier === "F") {
    return "bg-[#eab308]/15 text-[#fde047] border border-[#eab308]/35";
  }
  if (tier === "X") {
    return "bg-[#ef4444]/15 text-[#f87171] border border-[#ef4444]/35";
  }
  if (tier === "0") {
    return "bg-[var(--surface-0)] text-[var(--text-muted)] border border-[var(--border-subtle)]";
  }
  return "bg-[var(--surface-3)] text-[var(--text-secondary)] border border-[var(--border-subtle)]";
}

export function FoodTierLegend({
  compact = false,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`w-full rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] px-2.5 py-2 text-[10px] font-mono text-[var(--text-secondary)] ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span><strong className="text-[#4ade80]">S</strong> &ge;10g P/100kcal</span>
        <span><strong style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}>A</strong> 7-9.9g</span>
        <span><strong className="text-[#fbbf24]">B</strong> 4-6.9g</span>
        <span><strong className="text-[var(--text-primary)]">C</strong> &lt;4g P</span>
        <span><strong className="text-[#34d399]">M</strong> Fiber/Micro</span>
        <span><strong className="text-[#fde047]">F</strong> Fat</span>
        <span><strong className="text-[#f87171]">X</strong> Alc</span>
        <span><strong className="text-[var(--text-muted)]">0</strong> 0 kcal</span>
      </div>
      {!compact && (
        <div className="mt-1 text-[10px] text-[var(--text-muted)]">
          S/A/B/C rank g protein per 100 kcal; M, F, X, 0 denote special macro tags.
        </div>
      )}
    </div>
  );
}

function inferMealSlot(opts: {
  isSeal?: boolean;
  dinnerOutMode?: boolean;
  explicit?: MealSlot;
}): MealSlot {
  if (opts.explicit) return opts.explicit;
  if (opts.isSeal) return "seal";
  const hr = new Date().getHours();
  if (opts.dinnerOutMode && hr >= 17) return "dinner";
  return "lunch";
}

function stripMultiplierSuffix(label: string): string {
  return label.replace(/\s*\(\d+(?:\.\d+)?x\)$/, "").trim();
}

function findLatestMatchingEntry(
  foods: FoodLogEntry[],
  opts: { presetId?: string; roughLabel?: string }
): FoodLogEntry | undefined {
  for (let i = foods.length - 1; i >= 0; i -= 1) {
    const f = foods[i];
    if (opts.presetId && f.presetId === opts.presetId) {
      return f;
    }
    if (opts.roughLabel && stripMultiplierSuffix(f.label) === opts.roughLabel) {
      return f;
    }
  }
  return undefined;
}

export function FuelSheet({
  open,
  onClose,
  initialTab = "quick",
}: {
  open: boolean;
  onClose: () => void;
  initialTab?: FuelTab;
}) {
  return (
    <AnimatePresence>
      {open && (
        <FuelSheetBody
          key={initialTab}
          onClose={onClose}
          initialTab={initialTab}
        />
      )}
    </AnimatePresence>
  );
}

function FuelSheetBody({
  onClose,
  initialTab,
}: {
  onClose: () => void;
  initialTab: FuelTab;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const spawnFloat = useSystemFxStore((s) => s.spawnFloat);

  const todayKey = useTodayKey();
  const lateNightSuggestedKey = resolvePriorNightDateKey();
  const inLateNightGrace = isPriorNightGraceWindow() && lateNightSuggestedKey < todayKey;
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const canPickYesterday = yesterdayKey >= EPOCH_START_DATE;

  const [targetDateKey, setTargetDateKey] = useState<string>(() =>
    resolvePriorNightDateKey()
  );
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const isBackfill = targetDateKey !== todayKey;

  const targetDay = store.days[targetDateKey] ?? createEmptyDay(targetDateKey);
  const totals = getDailyTotals(
    targetDay,
    store.kcalTarget,
    store.proteinTargetG
  );
  const frequentFoods = useMemo(
    () => getFrequentFoodKeys(store.days),
    [store.days]
  );

  // Repeat prior day relative to currently viewed date (works cleanly in both Today & Backfill)
  const priorDateKey = shiftDateKey(targetDateKey, -1);
  const canRepeatPrior = priorDateKey >= EPOCH_START_DATE;
  const priorNonRaidFoods = useMemo(
    () =>
      (store.days[priorDateKey]?.foods ?? []).filter((f) => !f.isAbsRaid),
    [store.days, priorDateKey]
  );

  const currentHour = new Date().getHours();
  const isEveningOrBackfill = currentHour >= 18 || isBackfill;
  const hasTrackedFat = Boolean(
    totals.fatG > 0 || targetDay.foods.some((f) => f.fatG !== undefined)
  );
  const showUnderCrashFloor = Boolean(
    isEveningOrBackfill && totals.kcal > 0 && totals.kcal < totals.crashFloorKcal
  );
  const showLowFatWarning = Boolean(
    isEveningOrBackfill &&
      totals.kcal >= 800 &&
      hasTrackedFat &&
      totals.fatG < FAT_FLOOR_G
  );

  const [tab, setTab] = useState<FuelTab>(initialTab);
  const [query, setQuery] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>("All");
  const [legendExpanded, setLegendExpanded] = useState(false);

  // Pre-log serving multiplier (0.5x - 2x) for Backfill / rapid portion control
  const [preLogMult, setPreLogMult] = useState<number>(1);

  // Zero-match inline fallback quick values (including Fat g)
  const [fallbackKcal, setFallbackKcal] = useState<number | null>(null);
  const [fallbackProtein, setFallbackProtein] = useState<number | null>(null);
  const [fallbackFat, setFallbackFat] = useState<number | null>(null);

  // Quick Type / Voice-Paste Bar on Tab 1
  const [quickPasteText, setQuickPasteText] = useState("");

  // Composable HSR Builder state (collapsed by default so Quick Buckets & Combos sit above fold)
  const [hsrOpen, setHsrOpen] = useState(false);
  const [hsrBaseId, setHsrBaseId] = useState<string>("hebe_salsa_shrimps");
  const [hsrAddonIds, setHsrAddonIds] = useState<string[]>([]);

  // AB's 4-Counter Live Drawer + Hold 0.5s Seal state
  const [absDrawerOpen, setAbsDrawerOpen] = useState(false);
  const [absSealHoldProgress, setAbsSealHoldProgress] = useState(0);
  const absHoldRafRef = useRef<number | null>(null);

  // Post-90s Bridge / Urge Surf Timer (Foracort G friendly 4s In / 6s Out)
  const [urgeStartedMs, setUrgeStartedMs] = useState<number | null>(null);
  const [urgeNowMs, setUrgeNowMs] = useState<number>(() => Date.now());
  const urgeCompletedRef = useRef(false);

  // Custom tab state
  const [macroLineInput, setMacroLineInput] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [customSpot, setCustomSpot] = useState("");
  const [customKcal, setCustomKcal] = useState("");
  const [customProtein, setCustomProtein] = useState("");
  const [customFat, setCustomFat] = useState("");
  const [customFiber, setCustomFiber] = useState("");
  const [showFatFiberDrawer, setShowFatFiberDrawer] = useState(false);
  const [customSlot, setCustomSlot] = useState<MealSlot>("lunch");

  useModalBackDismiss(true, onClose);

  // Clean up AB's hold animation & Urge timer intervals on unmount
  useEffect(() => {
    return () => {
      if (absHoldRafRef.current) cancelAnimationFrame(absHoldRafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!urgeStartedMs) return;
    const id = setInterval(() => {
      const now = Date.now();
      setUrgeNowMs(now);
      const elapsed = Math.floor((now - urgeStartedMs) / 1000);
      if (elapsed >= 90 && !urgeCompletedRef.current) {
        urgeCompletedRef.current = true;
        playQuestComplete();
        dispatchCue("urge_pulse");
        emitVfx({ kind: "urge_pulse", tone: "cyan", label: "90S SURF CLEAR" });
        const out = store.completeUrgeSurf(targetDateKey);
        addToast({
          title: "90S URGE SURF COMPLETE",
          message:
            out.xpAwarded > 0
              ? `Craving wave passed - +${out.xpAwarded} XP.`
              : "Craving wave cleared calmly.",
          variant: "success",
        });
      }
    }, 250);
    return () => clearInterval(id);
  }, [urgeStartedMs, targetDateKey, store, addToast]);

  const contextPresets = useMemo(
    () => getPresetsForContext(store.context),
    [store.context]
  );
  const contextPresetIds = useMemo(
    () => new Set(contextPresets.map((p) => p.id)),
    [contextPresets]
  );
  const savedFoods = useMemo(() => store.savedFoods ?? [], [store.savedFoods]);
  const frequentPresetIds = useMemo(
    () =>
      new Set(
        frequentFoods.map((f) => f.presetId).filter((id): id is string => Boolean(id))
      ),
    [frequentFoods]
  );

  // Catalog presets excluding individual HSR bases/addons when browsing "All" or rendered inline inside builder
  const catalogPresets = useMemo(() => {
    const orderedBase = [
      ...contextPresets,
      ...FOOD_PRESETS.filter((p) => !contextPresetIds.has(p.id)),
    ];
    if (catalogFilter === "All") return orderedBase;
    const token =
      catalogFilter === "Eggs"
        ? "egg"
        : catalogFilter === "Hebe's"
          ? "hebe"
          : catalogFilter.toLowerCase();
    return orderedBase.filter(
      (p) =>
        p.shortLabel.toLowerCase().includes(token) ||
        p.spot.toLowerCase().includes(token) ||
        p.note.toLowerCase().includes(token)
    );
  }, [contextPresets, contextPresetIds, catalogFilter]);

  const bridgePresets = useMemo(
    () =>
      FOOD_PRESETS.filter((p) => p.kcal <= 250 && p.proteinG >= 12).slice(0, 8),
    []
  );

  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery.length > 0;
  const parsedQueryMacro = useMemo(() => parseMacroLineText(query), [query]);

  type SearchResultItem =
    | { kind: "preset"; preset: FoodPreset; rank: number }
    | { kind: "saved"; saved: SavedFoodItem; rank: number };

  const unifiedSearchResults = useMemo<SearchResultItem[]>(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return [];

    const results: SearchResultItem[] = [];

    for (const saved of savedFoods) {
      const hay = `${saved.label} ${saved.spot ?? ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
      const isFreq = frequentPresetIds.has(saved.id);
      results.push({ kind: "saved", saved, rank: isFreq ? 0 : 1 });
    }

    for (const preset of FOOD_PRESETS) {
      const hay = `${preset.shortLabel} ${preset.spot} ${preset.note}`.toLowerCase();
      if (!hay.includes(q)) continue;
      let rank = 3;
      if (frequentPresetIds.has(preset.id)) {
        rank = 0;
      } else if (
        DAILY_STAPLE_RANK_IDS.has(preset.id) ||
        preset.category === "staple"
      ) {
        rank = 1;
      } else if (preset.contexts.includes(store.context)) {
        rank = 2;
      }
      results.push({ kind: "preset", preset, rank });
    }

    results.sort((a, b) => a.rank - b.rank);
    return results;
  }, [trimmedQuery, savedFoods, frequentPresetIds, store.context]);

  const customKcalNum = Math.max(0, Number(customKcal) || 0);
  const customProteinNum = Math.max(0, Number(customProtein) || 0);
  const customFatNum =
    customFat.trim() !== ""
      ? Math.max(0, Number(customFat) || 0)
      : customKcalNum > 0
        ? estimateDefaultFatG(customKcalNum, customProteinNum)
        : undefined;
  const customFiberNum =
    customFiber.trim() !== "" ? Math.max(0, Number(customFiber) || 0) : undefined;
  const hasCustomInput = customKcal.trim() !== "" || customProtein.trim() !== "";
  const liveViability = useMemo(
    () => evaluateFoodViability(customKcalNum, customProteinNum),
    [customKcalNum, customProteinNum]
  );

  function logPresetInstant(
    presetId: string,
    opts?: {
      isSeal?: boolean;
      mult?: number;
      slot?: MealSlot;
      coords?: { x?: number; y?: number };
    }
  ) {
    const slot = inferMealSlot({
      explicit: opts?.slot,
      isSeal: opts?.isSeal,
      dinnerOutMode: targetDay.dinnerOutMode,
    });
    const mult = opts?.mult ?? (isBackfill ? preLogMult : 1);
    const res = store.logFoodPreset(presetId, mult, slot, targetDateKey);
    if (res.label === "Unknown") return;
    if (res.isAbsRaid) {
      playQuestComplete();
      dispatchCue("omad_seal");
      emitVfx({ kind: "omad_seal", tone: "gold", originX: opts?.coords?.x, originY: opts?.coords?.y });
      spawnFloat({
        text: `RAID +${res.xpAwarded} XP`,
        tone: "gold",
        x: opts?.coords?.x,
        y: opts?.coords?.y,
      });
      addToast({
        title: `RAID LOGGED${isBackfill ? ` (${targetDateKey})` : ""} (+${res.xpAwarded} XP)`,
        message: "OMAD floors checked for seal.",
        variant: "warning",
      });
    } else {
      playQuestComplete();
      dispatchCue("quest_complete");
      spawnFloat({
        text: `+${res.xpAwarded} XP`,
        tone: "green",
        x: opts?.coords?.x,
        y: opts?.coords?.y,
      });
    }
  }

  function logSavedInstant(
    saved: SavedFoodItem,
    coords?: { x?: number; y?: number }
  ) {
    const slot =
      saved.defaultSlot ??
      inferMealSlot({ isSeal: false, dinnerOutMode: targetDay.dinnerOutMode });
    const mult = isBackfill ? preLogMult : 1;
    const res = store.logFoodPreset(saved.id, mult, slot, targetDateKey);
    if (res.label === "Unknown") return;
    playQuestComplete();
    dispatchCue("quest_complete");
    spawnFloat({
      text: `+${res.xpAwarded} XP`,
      tone: "green",
      x: coords?.x,
      y: coords?.y,
    });
  }

  function logCustomInstant(
    label: string,
    kcal: number,
    proteinG: number,
    opts?: {
      isSeal?: boolean;
      coords?: { x?: number; y?: number };
      saveToo?: boolean;
      spot?: string;
      fatG?: number;
      fiberG?: number;
      slot?: MealSlot;
      mult?: number;
    }
  ) {
    const mult = opts?.mult ?? (isBackfill ? preLogMult : 1);
    const cleanLabel =
      mult === 1
        ? label.trim() || "Custom Meal"
        : `${label.trim() || "Custom Meal"} (${mult}x)`;
    const cleanKcal = Math.max(0, Math.round(kcal * mult));
    const cleanProtein = Math.max(0, Math.round(proteinG * mult));
    const cleanFat =
      opts?.fatG !== undefined ? Math.max(0, Math.round(opts.fatG * mult)) : undefined;
    const cleanFiber =
      opts?.fiberG !== undefined
        ? Math.max(0, Math.round(opts.fiberG * mult))
        : undefined;
    const slot = inferMealSlot({
      explicit: opts?.slot,
      isSeal: opts?.isSeal,
      dinnerOutMode: targetDay.dinnerOutMode,
    });

    if (opts?.saveToo) {
      const saved = store.saveCustomFood({
        label: label.trim() || "Custom Meal",
        spot: opts.spot?.trim() || undefined,
        kcal: Math.max(0, Math.round(kcal)),
        proteinG: Math.max(0, Math.round(proteinG)),
        ...(opts.fatG !== undefined ? { fatG: Math.max(0, Math.round(opts.fatG)) } : {}),
        ...(opts.fiberG !== undefined
          ? { fiberG: Math.max(0, Math.round(opts.fiberG)) }
          : {}),
        defaultSlot: slot,
      });
      const res = store.logFoodPreset(saved.id, mult, slot, targetDateKey);
      playQuestComplete();
      dispatchCue("quest_complete");
      spawnFloat({
        text: `+${res.xpAwarded} XP`,
        tone: "green",
        x: opts?.coords?.x,
        y: opts?.coords?.y,
      });
      addToast({
        title: "SAVED & LOGGED",
        message: `${saved.label} (${cleanProtein}g P · ${cleanKcal} kcal)`,
        variant: "success",
        duration: 2000,
      });
      return;
    }

    const macros =
      cleanFat !== undefined || cleanFiber !== undefined
        ? {
            ...(cleanFat !== undefined ? { fatG: cleanFat } : {}),
            ...(cleanFiber !== undefined ? { fiberG: cleanFiber } : {}),
          }
        : undefined;

    const res = store.logCustomFood(
      cleanLabel,
      cleanKcal,
      cleanProtein,
      slot,
      targetDateKey,
      macros
    );
    playQuestComplete();
    dispatchCue("quest_complete");
    spawnFloat({
      text: `+${res.xpAwarded} XP`,
      tone: "green",
      x: opts?.coords?.x,
      y: opts?.coords?.y,
    });
  }

  function stepLoggedEntry(entry: FoodLogEntry, delta: number) {
    playSystemPing();
    const currentMult = entry.multiplier && entry.multiplier > 0 ? entry.multiplier : 1;
    const nextMult = Math.round((currentMult + delta) * 100) / 100;
    if (nextMult <= 0) {
      store.removeFoodEntry(targetDateKey, entry.id);
      return;
    }
    store.updateFoodEntryMultiplier(targetDateKey, entry.id, nextMult);
  }

  function handleRepeatPriorDay() {
    if (!canRepeatPrior || priorNonRaidFoods.length === 0) return;
    const batchItems = priorNonRaidFoods.map((f) => ({
      presetId: f.presetId,
      label: stripMultiplierSuffix(f.label),
      kcal:
        f.multiplier && f.multiplier > 0
          ? Math.round(f.kcal / f.multiplier)
          : f.kcal,
      proteinG:
        f.multiplier && f.multiplier > 0
          ? Math.round(f.proteinG / f.multiplier)
          : f.proteinG,
      ...(f.carbsG !== undefined
        ? {
            carbsG:
              f.multiplier && f.multiplier > 0
                ? Math.round(f.carbsG / f.multiplier)
                : f.carbsG,
          }
        : {}),
      ...(f.fatG !== undefined
        ? {
            fatG:
              f.multiplier && f.multiplier > 0
                ? Math.round(f.fatG / f.multiplier)
                : f.fatG,
          }
        : {}),
      ...(f.fiberG !== undefined
        ? {
            fiberG:
              f.multiplier && f.multiplier > 0
                ? Math.round(f.fiberG / f.multiplier)
                : f.fiberG,
          }
        : {}),
      multiplier: f.multiplier || 1,
      slot: f.slot ?? "lunch",
      spot: f.spot,
      isAbsRaid: false,
      isSeal: f.isSeal,
    }));
    const res = store.logFoodBatch(batchItems, undefined, targetDateKey);
    if (res.count === 0) return;
    playQuestComplete();
    dispatchCue("quest_complete");
    spawnFloat({ text: `+${res.xpAwarded} XP`, tone: "green" });
    addToast({
      title: `REPEATED ${res.count} MEAL${res.count === 1 ? "" : "S"} (${priorDateKey})`,
      message: `+${res.totalProteinG}g P · +${res.totalKcal} kcal · +${res.xpAwarded} XP`,
      variant: "success",
      duration: 2400,
    });
  }

  function handleParseMacroLine() {
    const parsed = parseMacroLineText(macroLineInput);
    if (!parsed) {
      addToast({
        title: "COULD NOT PARSE LINE",
        message: 'Try "Chicken Bowl | 650 | 45P | 18F" or "Dosa 350 10p 12f".',
        variant: "warning",
        duration: 2400,
      });
      return;
    }
    setCustomLabel(parsed.label);
    setCustomKcal(parsed.kcal);
    setCustomProtein(parsed.protein);
    if (parsed.fat !== undefined) {
      setCustomFat(parsed.fat);
      setShowFatFiberDrawer(true);
    }
    if (parsed.fiber !== undefined) {
      setCustomFiber(parsed.fiber);
      setShowFatFiberDrawer(true);
    }
    playSystemPing();
  }

  function handleUndoLastLogged() {
    if (targetDay.foods.length === 0) return;
    const last = targetDay.foods[targetDay.foods.length - 1];
    store.removeFoodEntry(targetDateKey, last.id);
    playSystemPing();
  }

  function handleLogHsrBuilder(coords?: { x?: number; y?: number }) {
    const base = FOOD_PRESETS.find((p) => p.id === hsrBaseId);
    if (!base) return;
    const addons = hsrAddonIds
      .map((id) => FOOD_PRESETS.find((p) => p.id === id))
      .filter((p): p is FoodPreset => Boolean(p));

    const mult = isBackfill ? preLogMult : 1;
    const batch = [base, ...addons].map((item) => ({
      presetId: item.id,
      label: item.shortLabel,
      kcal: item.kcal,
      proteinG: item.proteinG,
      carbsG: item.carbsG,
      fatG: item.fatG,
      fiberG: item.fiberG,
      multiplier: mult,
      slot: "lunch" as MealSlot,
      spot: item.spot,
      isAbsRaid: false,
      isSeal: false,
    }));
    const res = store.logFoodBatch(batch, "lunch", targetDateKey);
    playQuestComplete();
    dispatchCue("quest_complete");
    spawnFloat({
      text: `+${res.xpAwarded} XP`,
      tone: "green",
      x: coords?.x,
      y: coords?.y,
    });
    setHsrAddonIds([]);
    addToast({
      title: "HEBE'S PLATE LOGGED",
      message: `${res.totalProteinG}g P · ${res.totalKcal} kcal`,
      variant: "success",
      duration: 2200,
    });
  }

  function startHoldSealAbsRaid() {
    if (targetDay.dinnerSkipped) return;
    if (totals.kcal < totals.crashFloorKcal || totals.fatG < FAT_FLOOR_G) {
      playSystemPing();
      addToast({
        title: "FLOOR GATE PENDING",
        message: `Reach >=${totals.crashFloorKcal} kcal and >=${FAT_FLOOR_G}g fat before OMAD seal.`,
        variant: "warning",
        duration: 2800,
      });
      return;
    }
    if (absHoldRafRef.current) cancelAnimationFrame(absHoldRafRef.current);
    const startMs = performance.now();
    const durationMs = 500;
    const step = (now: number) => {
      const ratio = Math.min(1, (now - startMs) / durationMs);
      setAbsSealHoldProgress(ratio);
      if (ratio >= 1) {
        absHoldRafRef.current = null;
        setAbsSealHoldProgress(0);
        if (targetDateKey === todayKey) {
          store.lockDinnerSkip();
        } else {
          store.logFoodBatch(
            [
              {
                presetId: "abs_raid_seal_marker",
                label: "AB's OMAD Raid Seal",
                kcal: 0,
                proteinG: 0,
                fatG: 0,
                multiplier: 1,
                slot: "seal",
                spot: "Absolute Barbecues",
                isAbsRaid: true,
                isSeal: true,
              },
            ],
            "seal",
            targetDateKey
          );
        }
        playQuestComplete();
        dispatchCue("omad_seal");
        emitVfx({ kind: "omad_seal", tone: "gold", label: "RAID SEALED" });
        addToast({
          title: "AB'S RAID OMAD SEALED (+50 XP FLAT)",
          message: `${totals.proteinG}g P · ${totals.kcal} kcal · ${totals.fatG}g Fat locked.`,
          variant: "success",
        });
        return;
      }
      absHoldRafRef.current = requestAnimationFrame(step);
    };
    absHoldRafRef.current = requestAnimationFrame(step);
  }

  function cancelHoldSealAbsRaid() {
    if (absHoldRafRef.current) {
      cancelAnimationFrame(absHoldRafRef.current);
      absHoldRafRef.current = null;
    }
    setAbsSealHoldProgress(0);
  }

  const proteinRatio = Math.min(1, totals.proteinG / Math.max(1, totals.targetProteinG));
  const kcalRatio = Math.min(1, totals.kcal / Math.max(1, totals.targetKcal));
  const crashFloorMarkerPct = Math.min(
    95,
    Math.round((totals.crashFloorKcal / Math.max(1, totals.targetKcal)) * 100)
  );
  const fatRatio = Math.min(1, totals.fatG / FAT_FLOOR_G);

  const effectiveFallbackKcal = fallbackKcal ?? 500;
  const effectiveFallbackProtein = fallbackProtein ?? 30;
  const effectiveFallbackFat = fallbackFat ?? 15;

  const hsrBasePreset = FOOD_PRESETS.find((p) => p.id === hsrBaseId);
  const hsrSelectedAddons = hsrAddonIds
    .map((id) => FOOD_PRESETS.find((p) => p.id === id))
    .filter((p): p is FoodPreset => Boolean(p));
  const hsrPreviewKcal =
    (hsrBasePreset?.kcal ?? 0) + hsrSelectedAddons.reduce((s, a) => s + a.kcal, 0);
  const hsrPreviewProtein =
    (hsrBasePreset?.proteinG ?? 0) +
    hsrSelectedAddons.reduce((s, a) => s + a.proteinG, 0);
  const hsrPreviewFat =
    (hsrBasePreset?.fatG ?? 0) +
    hsrSelectedAddons.reduce((s, a) => s + (a.fatG ?? 0), 0);

  const absLoggedTotals = targetDay.foods
    .filter((f) => f.isAbsRaid)
    .reduce(
      (acc, f) => ({
        kcal: acc.kcal + f.kcal,
        proteinG: acc.proteinG + f.proteinG,
        fatG: acc.fatG + (f.fatG ?? 0),
      }),
      { kcal: 0, proteinG: 0, fatG: 0 }
    );

  const urgeElapsedSec = urgeStartedMs
    ? Math.max(0, Math.floor((urgeNowMs - urgeStartedMs) / 1000))
    : 0;
  const urgeRemainingSec = Math.max(0, 90 - urgeElapsedSec);
  const urgePhaseLabel =
    urgeStartedMs === null
      ? "Start 90s Urge Surf (+15 XP)"
      : urgeRemainingSec === 0
        ? "90s Surf Complete!"
        : urgeElapsedSec % 10 < 4
          ? `Inhale (${4 - (urgeElapsedSec % 10)}s) · ${urgeRemainingSec}s left`
          : `Exhale (${10 - (urgeElapsedSec % 10)}s) · ${urgeRemainingSec}s left`;

  function openNewCustomWithQuery(prefillLabel: string, kcalVal?: number, pVal?: number, fVal?: number) {
    setCustomLabel(prefillLabel);
    if (kcalVal !== undefined) setCustomKcal(String(kcalVal));
    if (pVal !== undefined) setCustomProtein(String(pVal));
    if (fVal !== undefined) {
      setCustomFat(String(fVal));
      setShowFatFiberDrawer(true);
    }
    setQuery("");
    setTab("custom");
  }

  function renderPresetRow(preset: FoodPreset) {
    const matchedEntry = findLatestMatchingEntry(targetDay.foods, {
      presetId: preset.id,
    });
    const viability = evaluateFoodViability(
      preset.kcal,
      preset.proteinG,
      preset.tags
    );
    const isSeal = preset.tags.includes("seal");

    return (
      <div
        key={preset.id}
        className={`p-3 rounded-xl border space-y-2 transition-colors ${
          matchedEntry
            ? "bg-[var(--surface-2)]"
            : viability.tier === "S"
              ? "bg-[var(--surface-2)] s-tier-glint"
              : "bg-[var(--surface-2)] border-transparent hover:border-[var(--border-subtle)]"
        }`}
        style={
          matchedEntry
            ? {
                backgroundColor: "rgba(var(--sys-rgb), 0.1)",
                borderColor: "rgba(var(--sys-rgb), 0.45)",
              }
            : undefined
        }
      >
        {/* Line 1: Tier + Dish Name + Source Pill */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0 ${tierBadgeStyle(
                viability.tier
              )}`}
            >
              {viability.tier}
            </span>
            <p className="text-sm font-medium text-[var(--text-primary)] truncate">
              {preset.shortLabel}
            </p>
          </div>
          {preset.macroSource && (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${
                preset.macroSource === "verified"
                  ? "bg-[#22c55e]/15 text-[#4ade80]"
                  : "bg-[#f59e0b]/15 text-[#fbbf24]"
              }`}
            >
              {preset.macroSource === "verified" ? "Verified" : "Est."}
            </span>
          )}
        </div>

        {/* Line 2: Macro Summary + >=44x44 Action Controls */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate">
              {preset.proteinG}g P · {preset.kcal} kcal
              {preset.fatG !== undefined ? ` · ${preset.fatG}F` : ""}
              {preset.fiberG !== undefined ? ` · ${preset.fiberG}Fb` : ""}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              {preset.spot}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {matchedEntry ? (
              <div
                className="flex items-center gap-1 bg-[var(--surface-0)] rounded-xl p-0.5 border"
                style={{ borderColor: "rgba(var(--sys-rgb), 0.45)" }}
              >
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, -0.5)}
                  className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Decrease ${preset.shortLabel}`}
                >
                  <Minus size={14} />
                </button>
                <span className="font-mono text-xs font-semibold text-[var(--text-primary)] px-1 min-w-[30px] text-center">
                  {matchedEntry.multiplier || 1}x
                </span>
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, 0.5)}
                  className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Increase ${preset.shortLabel}`}
                >
                  <Plus size={14} />
                </button>
              </div>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={(e) =>
                  logPresetInstant(preset.id, {
                    isSeal,
                    coords: { x: e.clientX, y: e.clientY },
                  })
                }
                className="h-11 min-w-[44px] px-3.5 rounded-xl bg-[var(--surface-0)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1 border border-[var(--border-subtle)] transition-colors"
              >
                <Plus size={13} />
                <span>Log{isBackfill && preLogMult !== 1 ? ` ${preLogMult}x` : ""}</span>
              </motion.button>
            )}
          </div>
        </div>
      </div>
    );
  }

  function renderSavedRow(item: SavedFoodItem) {
    const matchedEntry = findLatestMatchingEntry(targetDay.foods, {
      presetId: item.id,
    });
    const viability = evaluateFoodViability(item.kcal, item.proteinG);

    return (
      <div
        key={item.id}
        className="p-3 rounded-xl border space-y-2 transition-colors bg-[var(--surface-2)]"
        style={
          matchedEntry
            ? {
                backgroundColor: "rgba(var(--sys-rgb), 0.1)",
                borderColor: "rgba(var(--sys-rgb), 0.45)",
              }
            : { borderColor: "transparent" }
        }
      >
        {/* Line 1: Tier + Dish Name */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0 ${tierBadgeStyle(
              viability.tier
            )}`}
          >
            {viability.tier}
          </span>
          <p className="text-sm font-medium text-[var(--text-primary)] truncate flex-1">
            {item.label}
          </p>
        </div>

        {/* Line 2: Macros + 44x44 Controls & Delete */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate">
              {item.proteinG}g P · {item.kcal} kcal
              {item.fatG !== undefined ? ` · ${item.fatG}F` : ""}
              {item.fiberG !== undefined ? ` · ${item.fiberG}Fb` : ""}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">
              {item.spot || "My Saved Foods"}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {matchedEntry ? (
              <div
                className="flex items-center gap-0.5 bg-[var(--surface-0)] rounded-xl p-0.5 border"
                style={{ borderColor: "rgba(var(--sys-rgb), 0.45)" }}
              >
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, -0.5)}
                  className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Decrease ${item.label}`}
                >
                  <Minus size={14} />
                </button>
                <span className="font-mono text-xs font-semibold text-[var(--text-primary)] px-1 min-w-[28px] text-center">
                  {matchedEntry.multiplier || 1}x
                </span>
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, 0.5)}
                  className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Increase ${item.label}`}
                >
                  <Plus size={14} />
                </button>
              </div>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={(e) =>
                  logSavedInstant(item, { x: e.clientX, y: e.clientY })
                }
                className="h-11 min-w-[44px] px-3 rounded-xl bg-[var(--surface-0)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1 border border-[var(--border-subtle)] transition-colors"
              >
                <Plus size={13} />
                <span>Log</span>
              </motion.button>
            )}

            <button
              type="button"
              onClick={() => store.deleteSavedFood(item.id)}
              className="w-11 h-11 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[#ef4444] bg-[var(--surface-0)] border border-[var(--border-subtle)] transition-colors"
              aria-label={`Delete ${item.label}`}
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="sys-modal-scrim fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: "rgba(var(--sys-surface-0-rgb, 4, 7, 15), 0.78)" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 36, opacity: 0 }}
        transition={{ type: "spring", stiffness: 360, damping: 32 }}
        className="sys-panel-modal w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[var(--surface-1)] border border-[var(--border-accent)] flex flex-col max-h-[92vh] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky 2-Row Header */}
        <div className="px-3.5 pt-3.5 pb-2.5 border-b border-[var(--border-subtle)] space-y-2.5 shrink-0">
          {/* Row 1: Macro Progress Bars (GPU scaleX), Floor Warnings, Date Pill, Close */}
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0 text-xs font-mono tabular-nums">
                <span className="font-semibold text-[var(--text-primary)]">
                  {totals.proteinG}/{totals.targetProteinG}g P
                </span>
                <span className="text-[var(--text-muted)]">·</span>
                <span className="text-[var(--text-secondary)]">
                  {totals.kcal}/{totals.targetKcal} kcal
                </span>
                <span className="text-[var(--text-muted)]">·</span>
                <span
                  className={
                    showLowFatWarning
                      ? "font-semibold"
                      : "text-[var(--text-secondary)]"
                  }
                  style={
                    showLowFatWarning
                      ? { color: "var(--danger-text, #fbbf24)" }
                      : undefined
                  }
                >
                  {totals.fatG}/{FAT_FLOOR_G}g F
                </span>
              </div>

              {/* Warning Badges */}
              {(showUnderCrashFloor || showLowFatWarning || totals.activeFlexKcal > 0) && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {showUnderCrashFloor && (
                    <span
                      className="px-2 py-0.5 rounded-full bg-[#f59e0b]/15 border border-[#f59e0b]/40 text-[10px] font-mono font-semibold"
                      style={{ color: "var(--danger-text, #fbbf24)" }}
                    >
                      Under Floor ({totals.kcal}/{totals.crashFloorKcal} kcal)
                    </span>
                  )}
                  {showLowFatWarning && (
                    <span
                      className="px-2 py-0.5 rounded-full bg-[#ef4444]/14 border border-[#ef4444]/40 text-[10px] font-mono font-semibold"
                      style={{ color: "var(--danger-text, #f87171)" }}
                    >
                      Fat Floor &lt;{FAT_FLOOR_G}g
                    </span>
                  )}
                  {totals.activeFlexKcal > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--sys-accent)]">
                      +{totals.activeFlexKcal} flex ({targetDateKey})
                    </span>
                  )}
                </div>
              )}

              {/* GPU scaleX Bars: Protein + Budget/CrashFloor + Fat */}
              <div className="flex items-center gap-1.5">
                <div
                  className="h-2 flex-1 rounded-full bg-[var(--surface-0)] overflow-hidden"
                  title="Protein progress"
                >
                  <div
                    className="h-full w-full origin-left rounded-full transition-transform duration-300"
                    style={{
                      transform: `scaleX(${proteinRatio})`,
                      background:
                        "linear-gradient(90deg, var(--sys-accent-2), var(--sys-accent))",
                    }}
                  />
                </div>
                <div
                  className="h-2 flex-1 rounded-full bg-[var(--surface-0)] overflow-hidden relative"
                  title={`Crash floor ${totals.crashFloorKcal} / Budget ${totals.targetKcal} kcal`}
                >
                  <div
                    className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
                      totals.kcal > totals.targetKcal + 150
                        ? "bg-[#ef4444]"
                        : showUnderCrashFloor
                          ? "bg-[#f59e0b]"
                          : "bg-[#22c55e]/85"
                    }`}
                    style={{ transform: `scaleX(${kcalRatio})` }}
                  />
                  <span
                    className="absolute top-0 bottom-0 w-0.5 bg-white/75 pointer-events-none"
                    style={{ left: `${crashFloorMarkerPct}%` }}
                  />
                </div>
                <div
                  className="h-2 w-14 rounded-full bg-[var(--surface-0)] overflow-hidden"
                  title={`Fat floor ${totals.fatG}/${FAT_FLOOR_G}g`}
                >
                  <div
                    className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
                      totals.fatG >= FAT_FLOOR_G ? "bg-[#22c55e]" : "bg-[#06b6d4]"
                    }`}
                    style={{ transform: `scaleX(${fatRatio})` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDatePickerOpen((v) => !v)}
                className="h-11 min-w-[44px] px-2.5 rounded-xl text-[11px] font-mono font-medium border inline-flex items-center gap-1 transition-colors"
                style={
                  isBackfill || datePickerOpen
                    ? {
                        backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                        borderColor: "rgba(var(--sys-rgb), 0.45)",
                        color: "var(--sys-accent)",
                      }
                    : {
                        backgroundColor: "var(--surface-0)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }
                }
                aria-expanded={datePickerOpen}
                aria-label="Toggle meal date picker"
              >
                <Calendar size={13} />
                <span>{isBackfill ? targetDateKey.slice(5) : "Today"}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-11 h-11 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Close fuel sheet"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* 00:00-03:59 Prior-Night Attribution Banner w/ 44px Switch to Today */}
          {inLateNightGrace && (
            <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-accent)] flex items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--text-secondary)] min-w-0 flex-1">
                {targetDateKey === lateNightSuggestedKey
                  ? `Late-night grace (00:00-03:59) -> logging to ${lateNightSuggestedKey}`
                  : `Logging to Today (${todayKey})`}
              </p>
              <button
                type="button"
                onClick={() =>
                  setTargetDateKey(
                    targetDateKey === lateNightSuggestedKey
                      ? todayKey
                      : lateNightSuggestedKey
                  )
                }
                className="h-11 px-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--sys-accent)] shrink-0"
              >
                {targetDateKey === lateNightSuggestedKey
                  ? "Switch to Today"
                  : "Log Last Night"}
              </button>
            </div>
          )}

          {/* Collapsible Date Picker (44px controls) */}
          {datePickerOpen && (
            <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setTargetDateKey(todayKey);
                  setPreLogMult(1);
                  setDatePickerOpen(false);
                }}
                className="h-11 px-3 rounded-xl text-xs font-medium border transition-colors"
                style={
                  targetDateKey === todayKey
                    ? {
                        backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                        borderColor: "rgba(var(--sys-rgb), 0.5)",
                        color: "var(--sys-accent)",
                      }
                    : {
                        backgroundColor: "var(--surface-0)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }
                }
              >
                Today
              </button>
              <button
                type="button"
                disabled={!canPickYesterday}
                onClick={() => {
                  setTargetDateKey(yesterdayKey);
                  setDatePickerOpen(false);
                }}
                className="h-11 px-3 rounded-xl text-xs font-medium border transition-colors disabled:opacity-40"
                style={
                  targetDateKey === yesterdayKey
                    ? {
                        backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                        borderColor: "rgba(var(--sys-rgb), 0.5)",
                        color: "var(--sys-accent)",
                      }
                    : {
                        backgroundColor: "var(--surface-0)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }
                }
              >
                Yesterday
              </button>
              <input
                type="date"
                aria-label="Log meal date"
                min={EPOCH_START_DATE}
                max={todayKey}
                value={targetDateKey}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v && v >= EPOCH_START_DATE && v <= todayKey) {
                    setTargetDateKey(v);
                    setDatePickerOpen(false);
                  }
                }}
                className="ml-auto h-11 px-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-secondary)] focus:outline-none focus:border-[var(--border-accent)]"
              />
            </div>
          )}

          {/* Row 2: Unified Smart Search (44px) */}
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setFallbackKcal(null);
                setFallbackProtein(null);
                setFallbackFat(null);
              }}
              placeholder="Search Huel, eggs, whey, Hebe's... or 'Dosa 350 10p 12f'"
              className="w-full h-11 pl-9 pr-12 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* 4 Navigation Tabs (44px each) */}
          {!isSearching && (
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "quick", label: "Quick" },
                  { id: "bridge", label: "Bridge" },
                  { id: "saved", label: `Saved (${savedFoods.length})` },
                  { id: "custom", label: "Custom" },
                ] as const
              ).map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className="h-11 rounded-xl text-xs font-semibold transition-colors truncate px-1.5 border"
                    style={
                      active
                        ? {
                            background: "var(--sys-cta-bg, var(--sys-accent-2))",
                            borderColor: "rgba(var(--sys-rgb), 0.55)",
                            color: "var(--sys-cta-fg, #ffffff)",
                          }
                        : {
                            backgroundColor: "var(--surface-2)",
                            borderColor: "transparent",
                            color: "var(--text-secondary)",
                          }
                    }
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
          {/* Backfill Pre-Log 0.5x-2x Multipliers + Logged Entries (isolated to targetDateKey) */}
          {isBackfill && (
            <div
              className="p-3 rounded-2xl bg-[var(--surface-0)] border space-y-2.5"
              style={{ borderColor: "rgba(var(--sys-rgb), 0.4)" }}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className="font-semibold" style={{ color: "var(--sys-accent)" }}>
                  Backfill · {targetDateKey}
                </span>
                <span className="text-[var(--text-secondary)]">
                  Budget {totals.targetKcal} kcal ({totals.activeFlexKcal > 0 ? `+${totals.activeFlexKcal} flex` : "base"})
                </span>
              </div>

              <div className="space-y-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                  Pre-Log Portion Multiplier
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {BACKFILL_MULTIPLIERS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPreLogMult(m)}
                      className={`h-11 rounded-xl border font-mono text-xs font-semibold ${
                        preLogMult === m
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                          : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {m}x
                    </button>
                  ))}
                </div>
              </div>

              {targetDay.foods.length > 0 && (
                <div className="space-y-2 pt-1">
                  {targetDay.foods.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-2.5 rounded-xl bg-[var(--surface-1)] space-y-1.5"
                    >
                      <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {entry.label}
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                          {entry.proteinG}g P · {entry.kcal} kcal
                          {entry.fatG !== undefined ? ` · ${entry.fatG}F` : ""}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="flex items-center gap-0.5 bg-[var(--surface-0)] rounded-xl p-0.5 border border-[var(--border-subtle)]">
                            <button
                              type="button"
                              onClick={() => stepLoggedEntry(entry, -0.5)}
                              className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Decrease ${entry.label}`}
                            >
                              <Minus size={13} />
                            </button>
                            <span className="font-mono text-xs font-semibold text-[var(--text-primary)] px-1 min-w-[26px] text-center">
                              {entry.multiplier || 1}x
                            </span>
                            <button
                              type="button"
                              onClick={() => stepLoggedEntry(entry, 0.5)}
                              className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Increase ${entry.label}`}
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              store.removeFoodEntry(targetDateKey, entry.id)
                            }
                            className="w-11 h-11 rounded-xl flex items-center justify-center bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[#ef4444]"
                            aria-label={`Remove ${entry.label}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Unified Smart Search Results Mode */}
          {isSearching && (
            <div className="space-y-2.5">
              {parsedQueryMacro && (
                <div
                  className="p-3 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                    borderColor: "rgba(var(--sys-rgb), 0.45)",
                  }}
                >
                  <div className="min-w-0">
                    <p
                      className="text-[10px] font-mono uppercase tracking-wider font-semibold"
                      style={{ color: "var(--sys-accent)" }}
                    >
                      1-Tap Macro Parse
                    </p>
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {parsedQueryMacro.label} ({parsedQueryMacro.kcal} kcal ·{" "}
                      {parsedQueryMacro.protein}g P
                      {parsedQueryMacro.fat ? ` · ${parsedQueryMacro.fat}F` : ""})
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={(e) => {
                        logCustomInstant(
                          parsedQueryMacro.label,
                          Number(parsedQueryMacro.kcal),
                          Number(parsedQueryMacro.protein),
                          {
                            fatG: parsedQueryMacro.fat
                              ? Number(parsedQueryMacro.fat)
                              : estimateDefaultFatG(
                                  Number(parsedQueryMacro.kcal),
                                  Number(parsedQueryMacro.protein)
                                ),
                            fiberG: parsedQueryMacro.fiber
                              ? Number(parsedQueryMacro.fiber)
                              : undefined,
                            coords: { x: e.clientX, y: e.clientY },
                          }
                        );
                        setQuery("");
                      }}
                      className="flex-1 h-11 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 border"
                      style={{
                        background: "var(--sys-cta-bg, var(--sys-accent-2))",
                        borderColor: "rgba(var(--sys-rgb), 0.55)",
                        color: "var(--sys-cta-fg, #ffffff)",
                      }}
                    >
                      <Check size={14} />
                      <span>Log Now</span>
                    </motion.button>
                    <button
                      type="button"
                      onClick={(e) => {
                        logCustomInstant(
                          parsedQueryMacro.label,
                          Number(parsedQueryMacro.kcal),
                          Number(parsedQueryMacro.protein),
                          {
                            fatG: parsedQueryMacro.fat
                              ? Number(parsedQueryMacro.fat)
                              : estimateDefaultFatG(
                                  Number(parsedQueryMacro.kcal),
                                  Number(parsedQueryMacro.protein)
                                ),
                            fiberG: parsedQueryMacro.fiber
                              ? Number(parsedQueryMacro.fiber)
                              : undefined,
                            saveToo: true,
                            coords: { x: e.clientX, y: e.clientY },
                          }
                        );
                        setQuery("");
                      }}
                      className="h-11 px-3.5 rounded-xl bg-[var(--surface-0)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1"
                    >
                      <BookmarkPlus size={14} />
                      <span>Save &amp; Log</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Zero-Match Inline Quick Fallback (kcal + protein + Fat chips + + New CTA) */}
              {unifiedSearchResults.length === 0 && !parsedQueryMacro && (
                <div className="p-3.5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Quick Log &quot;{trimmedQuery}&quot;
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      No catalog match - tap quick estimates or open + New for full macros.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Calories (kcal)
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {KCAL_CHIPS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setFallbackKcal(val)}
                          className="h-11 rounded-xl text-xs font-mono font-semibold border transition-colors"
                          style={
                            (fallbackKcal ?? effectiveFallbackKcal) === val
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                                  color: "var(--sys-accent)",
                                }
                              : {
                                  backgroundColor: "var(--surface-1)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Protein (g)
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {PROTEIN_CHIPS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setFallbackProtein(val)}
                          className="h-11 rounded-xl text-xs font-mono font-semibold border transition-colors"
                          style={
                            (fallbackProtein ?? effectiveFallbackProtein) === val
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                                  color: "var(--sys-accent)",
                                }
                              : {
                                  backgroundColor: "var(--surface-1)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          {val}g P
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Fat (g)
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {FAT_CHIPS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setFallbackFat(val)}
                          className="h-11 rounded-xl text-xs font-mono font-semibold border transition-colors"
                          style={
                            (fallbackFat ?? effectiveFallbackFat) === val
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                                  color: "var(--sys-accent)",
                                }
                              : {
                                  backgroundColor: "var(--surface-1)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          {val}g F
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={(e) => {
                        logCustomInstant(
                          trimmedQuery,
                          effectiveFallbackKcal,
                          effectiveFallbackProtein,
                          {
                            fatG: effectiveFallbackFat,
                            coords: { x: e.clientX, y: e.clientY },
                          }
                        );
                        setQuery("");
                      }}
                      className="flex-1 h-11 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border"
                      style={{
                        background: "var(--sys-cta-bg, var(--sys-accent-2))",
                        borderColor: "rgba(var(--sys-rgb), 0.55)",
                        color: "var(--sys-cta-fg, #ffffff)",
                      }}
                    >
                      <Check size={14} />
                      <span>
                        Log Now ({effectiveFallbackKcal} / {effectiveFallbackProtein}P /{" "}
                        {effectiveFallbackFat}F)
                      </span>
                    </motion.button>
                    <button
                      type="button"
                      onClick={() =>
                        openNewCustomWithQuery(
                          trimmedQuery,
                          effectiveFallbackKcal,
                          effectiveFallbackProtein,
                          effectiveFallbackFat
                        )
                      }
                      className="h-11 px-3.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1 shrink-0"
                    >
                      <Plus size={14} />
                      <span>New</span>
                    </button>
                  </div>
                </div>
              )}

              {unifiedSearchResults.map((item) =>
                item.kind === "preset"
                  ? renderPresetRow(item.preset)
                  : renderSavedRow(item.saved)
              )}

              {unifiedSearchResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => openNewCustomWithQuery(trimmedQuery)}
                  className="w-full h-11 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--sys-accent)] inline-flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} />
                  <span>New Custom &quot;{trimmedQuery}&quot;</span>
                </button>
              )}
            </div>
          )}

          {/* Tab 1: Quick */}
          {!isSearching && tab === "quick" && (
            <div className="space-y-4">
              {/* Top 1: Quick Type / Voice-Paste Bar */}
              <div className="p-2.5 rounded-2xl border border-[var(--border-accent)] bg-[var(--surface-0)] space-y-2">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--sys-accent)]">
                  Quick Type or Voice-Paste
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder='e.g. "2 samosas + chai" or "Bowl | 650 | 45P"'
                    value={quickPasteText}
                    onChange={(e) => setQuickPasteText(e.target.value)}
                    className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />
                  {(() => {
                    const parsedQuick = parseMacroLineText(quickPasteText);
                    return (
                      <button
                        type="button"
                        disabled={!parsedQuick}
                        onClick={(e) => {
                          if (!parsedQuick) return;
                          const k = Number(parsedQuick.kcal);
                          const p = Number(parsedQuick.protein);
                          const f =
                            parsedQuick.fat !== undefined
                              ? Number(parsedQuick.fat)
                              : estimateDefaultFatG(k, p);
                          logCustomInstant(parsedQuick.label, k, p, {
                            fatG: f,
                            fiberG: parsedQuick.fiber ? Number(parsedQuick.fiber) : undefined,
                            coords: { x: e.clientX, y: e.clientY },
                          });
                          setQuickPasteText("");
                        }}
                        className="h-11 px-3.5 rounded-xl text-xs font-semibold border disabled:opacity-40 shrink-0"
                        style={{
                          background: "var(--sys-cta-bg, var(--sys-accent-2))",
                          borderColor: "rgba(var(--sys-rgb), 0.55)",
                          color: "var(--sys-cta-fg, #ffffff)",
                        }}
                      >
                        Log
                      </button>
                    );
                  })()}
                </div>
                {quickPasteText.trim() && (() => {
                  const preview = parseMacroLineText(quickPasteText);
                  return preview ? (
                    <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                      Ready: {preview.label} ({preview.kcal} kcal · {preview.protein}g P ·{" "}
                      {preview.fat ?? estimateDefaultFatG(Number(preview.kcal), Number(preview.protein))}g F)
                    </p>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Tap a Quick Bucket below or add kcal/protein numbers (e.g. &quot;Plate 600 40p&quot;).
                    </p>
                  );
                })()}
              </div>

              {/* Top 2: 2-Sec Rough Estimate Buckets */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                  2-Sec Rough Estimate
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ROUGH_LOG_PRESETS.map((r) => {
                    const matchedEntry = findLatestMatchingEntry(targetDay.foods, {
                      roughLabel: r.label,
                    });
                    return (
                      <button
                        key={r.key}
                        type="button"
                        onClick={(e) =>
                          logCustomInstant(r.label, r.kcal, r.proteinG, {
                            isSeal: r.isSeal,
                            fatG: r.fatG,
                            spot: "Rough Estimate",
                            coords: { x: e.clientX, y: e.clientY },
                          })
                        }
                        className="min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors bg-[var(--surface-0)]"
                        style={
                          matchedEntry
                            ? {
                                backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                                borderColor: "rgba(var(--sys-rgb), 0.45)",
                              }
                            : { borderColor: "var(--border-subtle)" }
                        }
                      >
                        <div className="flex items-center justify-between gap-1 text-xs font-medium text-[var(--text-primary)]">
                          <span className="truncate">{r.label}</span>
                          {matchedEntry ? (
                            <span
                              className="font-mono text-[11px] shrink-0"
                              style={{ color: "var(--sys-accent)" }}
                            >
                              {matchedEntry.multiplier || 1}x
                            </span>
                          ) : (
                            <Plus size={12} className="text-[var(--text-muted)] shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-[var(--text-muted)]">
                          {r.kcal} kcal · {r.proteinG}P · {r.fatG}F
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Top 3: 1-Tap Saved Combos */}
              {((store.savedCombos ?? []).length > 0 || targetDay.foods.filter((f) => !f.isAbsRaid).length >= 2) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      1-Tap Saved Combos
                    </span>
                    {targetDay.foods.filter((f) => !f.isAbsRaid).length >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const items = targetDay.foods.filter((f) => !f.isAbsRaid);
                          const spot = items[0]?.spot?.split(",")[0]?.trim();
                          const name = spot ? `${spot} Combo` : `Usual ${items.length}-Item Plate`;
                          store.saveMealCombo(name, items);
                          playSystemPing();
                          addToast({
                            title: "COMBO SAVED",
                            message: `${name} ready for 1-tap logging.`,
                            variant: "success",
                          });
                        }}
                        className="text-[11px] font-mono font-semibold text-[var(--sys-accent)]"
                      >
                        + Save Current Plate
                      </button>
                    )}
                  </div>
                  {(store.savedCombos ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      {(store.savedCombos ?? []).map((combo) => (
                        <div
                          key={combo.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)]"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              const out = store.logMealCombo(combo.id, "lunch", targetDateKey);
                              if (out.count > 0) {
                                playQuestComplete();
                                spawnFloat({
                                  text: `+${out.xpAwarded} XP`,
                                  tone: "green",
                                  x: e.clientX,
                                  y: e.clientY,
                                });
                              }
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {combo.label} ({combo.items.length} items)
                            </p>
                            <p className="text-[11px] font-mono text-[var(--text-muted)]">
                              {combo.totalKcal} kcal · {combo.totalProteinG}P · {combo.totalFatG}F
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => store.deleteMealCombo(combo.id)}
                            className="w-10 h-10 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-rose-300 shrink-0"
                            aria-label={`Delete combo ${combo.label}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <FoodTierLegend compact />
              {/* 1. My Staples (1-Tap, 44x44 controls) */}
              <div className="space-y-2">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                  My Staples (1-Tap)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {QUICK_STAPLE_CARDS.map((card) => {
                    const preset = FOOD_PRESETS.find((p) => p.id === card.id);
                    if (!preset) return null;
                    const matchedEntry = findLatestMatchingEntry(targetDay.foods, {
                      presetId: preset.id,
                    });
                    const isSeal = preset.tags.includes("seal");

                    return (
                      <div
                        key={preset.id}
                        className="p-2.5 rounded-xl border transition-colors flex flex-col justify-between gap-2 bg-[var(--surface-0)]"
                        style={
                          matchedEntry
                            ? {
                                backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                                borderColor: "rgba(var(--sys-rgb), 0.45)",
                              }
                            : { borderColor: "var(--border-subtle)" }
                        }
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {card.title}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                            {preset.kcal} / {preset.proteinG}g P
                            {preset.fatG !== undefined ? ` / ${preset.fatG}F` : ""}
                          </p>
                        </div>

                        {matchedEntry ? (
                          <div className="flex items-center justify-between gap-1 bg-[var(--surface-1)] rounded-xl p-0.5 border border-[var(--border-subtle)]">
                            <button
                              type="button"
                              onClick={() => stepLoggedEntry(matchedEntry, -0.5)}
                              className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Decrease ${card.title}`}
                            >
                              <Minus size={14} />
                            </button>
                            <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                              {matchedEntry.multiplier || 1}x
                            </span>
                            <button
                              type="button"
                              onClick={() => stepLoggedEntry(matchedEntry, 0.5)}
                              className="w-11 h-11 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Increase ${card.title}`}
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        ) : (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.95 }}
                            onClick={(e) =>
                              logPresetInstant(preset.id, {
                                isSeal,
                                coords: { x: e.clientX, y: e.clientY },
                              })
                            }
                            className="w-full h-11 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1 border border-[var(--border-subtle)] transition-colors"
                          >
                            <Plus size={13} />
                            <span>
                              Log{isBackfill && preLogMult !== 1 ? ` ${preLogMult}x` : ""}
                            </span>
                          </motion.button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2. Repeat & Recent (Enabled in BOTH Today & Backfill!) */}
              {(frequentFoods.length > 0 ||
                (canRepeatPrior && priorNonRaidFoods.length > 0)) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Repeat &amp; Recent
                    </span>
                    {canRepeatPrior && priorNonRaidFoods.length > 0 && (
                      <button
                        type="button"
                        onClick={handleRepeatPriorDay}
                        className="h-11 px-3 rounded-xl text-xs font-semibold border transition-colors"
                        style={{
                          backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                          borderColor: "rgba(var(--sys-rgb), 0.42)",
                          color: "var(--sys-accent)",
                        }}
                      >
                        Repeat Prior Day ({priorNonRaidFoods.length})
                      </button>
                    )}
                  </div>
                  {frequentFoods.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {frequentFoods.map((ff) => (
                        <motion.button
                          key={ff.key}
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={(e) => {
                            if (ff.presetId) {
                              const preset = FOOD_PRESETS.find(
                                (p) => p.id === ff.presetId
                              );
                              logPresetInstant(ff.presetId, {
                                isSeal: preset?.tags.includes("seal"),
                                coords: { x: e.clientX, y: e.clientY },
                              });
                            } else {
                              logCustomInstant(ff.label, ff.kcal, ff.proteinG, {
                                coords: { x: e.clientX, y: e.clientY },
                              });
                            }
                          }}
                          className="h-11 px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 inline-flex items-center gap-1.5"
                        >
                          <Plus size={12} />
                          <span className="truncate max-w-[125px]">{ff.label}</span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {ff.proteinG}P/{ff.kcal}
                          </span>
                        </motion.button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 3. Composable 6-Base HSR Builder (Hebe's + Shrimps + Add-Ons) */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-0)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHsrOpen((v) => !v)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <UtensilsCrossed size={14} style={{ color: "var(--sys-accent)" }} />
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      HSR Hebe&apos;s Builder (6 Bases + Add-Ons)
                    </span>
                  </div>
                  {hsrOpen ? (
                    <ChevronUp size={15} className="text-[var(--text-muted)] shrink-0" />
                  ) : (
                    <ChevronDown size={15} className="text-[var(--text-muted)] shrink-0" />
                  )}
                </button>

                {hsrOpen && (
                  <div className="px-3 pb-3 pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      {HEBE_BASE_IDS.map((b) => {
                        const preset = FOOD_PRESETS.find((p) => p.id === b.id);
                        if (!preset) return null;
                        const active = hsrBaseId === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setHsrBaseId(b.id)}
                            className="h-11 px-2.5 rounded-xl border text-left text-xs transition-colors"
                            style={
                              active
                                ? {
                                    backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                                    borderColor: "rgba(var(--sys-rgb), 0.5)",
                                    color: "var(--sys-accent)",
                                  }
                                : {
                                    backgroundColor: "var(--surface-1)",
                                    borderColor: "var(--border-subtle)",
                                    color: "var(--text-secondary)",
                                  }
                            }
                          >
                            <div className="font-semibold truncate">{b.short}</div>
                            <div className="text-[10px] font-mono opacity-80">
                              {preset.kcal} kcal · {preset.proteinG}P · {preset.fatG ?? 0}F
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {HEBE_ADDON_IDS.map((a) => {
                        const active = hsrAddonIds.includes(a.id);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() =>
                              setHsrAddonIds((cur) =>
                                cur.includes(a.id)
                                  ? cur.filter((x) => x !== a.id)
                                  : [...cur, a.id]
                              )
                            }
                            className={`h-11 px-1.5 rounded-xl border text-[11px] font-medium transition-colors ${
                              active
                                ? "bg-[#22c55e]/16 border-[#22c55e]/45 text-[#4ade80]"
                                : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {a.short}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={(e) =>
                        handleLogHsrBuilder({ x: e.clientX, y: e.clientY })
                      }
                      className="w-full h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2"
                      style={{
                        background: "var(--sys-cta-bg, var(--sys-accent-2))",
                        borderColor: "rgba(var(--sys-rgb), 0.55)",
                        color: "var(--sys-cta-fg, #ffffff)",
                      }}
                    >
                      <span>Log Hebe&apos;s Plate</span>
                      <span className="font-mono text-[11px]">
                        {hsrPreviewProtein}g P · {hsrPreviewKcal} kcal · {hsrPreviewFat}F
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* 4. AB's 4-Counter Live Drawer (Hold 0.5s: Seal Raid OMAD, +50 XP flat) */}
              <div className="rounded-2xl border border-[#f59e0b]/35 bg-[#f59e0b]/6 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setAbsDrawerOpen((v) => !v)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Flame size={14} className="text-[#f59e0b] shrink-0" />
                    <span className="text-xs font-semibold text-[#fcd34d] truncate">
                      AB&apos;s Raid Live Counter (+50 XP flat)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {absLoggedTotals.kcal > 0 && (
                      <span className="text-[11px] font-mono text-[#fbbf24]">
                        {absLoggedTotals.proteinG}P · {absLoggedTotals.kcal}
                      </span>
                    )}
                    {absDrawerOpen ? (
                      <ChevronUp size={15} className="text-[#fbbf24]" />
                    ) : (
                      <ChevronDown size={15} className="text-[#fbbf24]" />
                    )}
                  </div>
                </button>

                {absDrawerOpen && (
                  <div className="px-3 pb-3 pt-2 border-t border-[#f59e0b]/25 space-y-2.5">
                    <div className="grid grid-cols-1 gap-2">
                      {ABS_COUNTER_STATIONS.map((st) => {
                        const matched = findLatestMatchingEntry(targetDay.foods, {
                          presetId: st.presetId,
                        });
                        const count = matched?.multiplier ?? 0;
                        return (
                          <div
                            key={st.presetId}
                            className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {st.label}
                              </p>
                              <p className="text-[11px] font-mono text-[var(--text-muted)]">
                                {st.unitLabel}: {st.kcal} kcal · {st.proteinG}P · {st.fatG}F
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={count === 0}
                                onClick={() => matched && stepLoggedEntry(matched, -1)}
                                className="w-11 h-11 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] disabled:opacity-35 flex items-center justify-center"
                                aria-label={`Decrease ${st.label}`}
                              >
                                <Minus size={14} />
                              </button>
                              <span className="w-8 text-center font-mono text-xs font-bold text-[var(--text-primary)]">
                                {count}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (matched) {
                                    stepLoggedEntry(matched, 1);
                                  } else {
                                    store.logFoodBatch(
                                      [
                                        {
                                          presetId: st.presetId,
                                          label: st.label,
                                          kcal: st.kcal,
                                          proteinG: st.proteinG,
                                          carbsG: st.carbsG,
                                          fatG: st.fatG,
                                          multiplier: 1,
                                          slot: "lunch",
                                          spot: "Absolute Barbecues",
                                          isAbsRaid: true,
                                        },
                                      ],
                                      "lunch",
                                      targetDateKey
                                    );
                                    playSystemPing();
                                  }
                                }}
                                className="w-11 h-11 rounded-xl bg-[#f59e0b]/20 border border-[#f59e0b]/45 text-[#fcd34d] flex items-center justify-center"
                                aria-label={`Increase ${st.label}`}
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono px-1 text-[var(--text-secondary)]">
                      <span>Day Totals: {totals.kcal}/{totals.crashFloorKcal} kcal</span>
                      <span>Fat {totals.fatG}/{FAT_FLOOR_G}g</span>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(targetDay.dinnerSkipped)}
                      onPointerDown={startHoldSealAbsRaid}
                      onPointerUp={cancelHoldSealAbsRaid}
                      onPointerLeave={cancelHoldSealAbsRaid}
                      onPointerCancel={cancelHoldSealAbsRaid}
                      className={`relative w-full h-11 rounded-xl border text-xs font-bold overflow-hidden select-none touch-none transition-colors ${
                        targetDay.dinnerSkipped
                          ? "bg-[#22c55e]/20 border-[#22c55e]/45 text-[#4ade80]"
                          : "bg-[#f59e0b]/20 border-[#f59e0b]/55 text-[#fcd34d]"
                      }`}
                    >
                      <span
                        className="absolute inset-0 bg-[#f59e0b]/45 origin-left pointer-events-none"
                        style={{ transform: `scaleX(${absSealHoldProgress})` }}
                      />
                      <span className="relative z-10">
                        {targetDay.dinnerSkipped
                          ? "Raid OMAD Sealed (+50 XP)"
                          : absSealHoldProgress > 0
                            ? "Hold 0.5s to Seal Raid OMAD..."
                            : "Hold 0.5s: Seal Raid OMAD"}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* 5. Spots & Catalog + Dedicated 380px Legend Row + 44x44 [?] */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    Spots &amp; Catalog
                  </p>
                  <button
                    type="button"
                    onClick={() => setLegendExpanded((v) => !v)}
                    className="w-11 h-11 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    aria-label="Toggle food tier legend details"
                    aria-expanded={legendExpanded}
                  >
                    <HelpCircle size={15} />
                  </button>
                </div>

                {/* Dedicated Full-Width Tier Legend Row */}
                <FoodTierLegend compact={!legendExpanded} />

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {CATALOG_FILTERS.map((chip) => {
                    const active = catalogFilter === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setCatalogFilter(chip)}
                        className="h-11 px-3.5 rounded-xl text-xs font-medium border shrink-0 transition-colors"
                        style={
                          active
                            ? {
                                backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                                borderColor: "rgba(var(--sys-rgb), 0.45)",
                                color: "var(--sys-accent)",
                              }
                            : {
                                backgroundColor: "var(--surface-0)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--text-secondary)",
                              }
                        }
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  {catalogPresets.map((preset) => renderPresetRow(preset))}
                </div>
              </div>
            </div>
          )}

          {/* Tab 2: Post-90s Bridge & Urge Surf (Foracort G friendly) */}
          {!isSearching && tab === "bridge" && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-accent)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Wind size={15} style={{ color: "var(--sys-accent)" }} />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      90s Urge Surf (Foracort G Calm)
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--sys-accent)]">
                    +15 XP
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Ride craving waves for 90s with 4s nasal inhale and 6s slow exhale (no breath holds).
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (urgeStartedMs && urgeRemainingSec > 0) {
                        setUrgeStartedMs(null);
                        urgeCompletedRef.current = false;
                      } else {
                        urgeCompletedRef.current = false;
                        const now = Date.now();
                        setUrgeNowMs(now);
                        setUrgeStartedMs(now);
                        playSystemPing();
                      }
                    }}
                    className="flex-1 h-11 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border"
                    style={{
                      background:
                        urgeStartedMs && urgeRemainingSec > 0
                          ? "rgba(var(--sys-rgb), 0.18)"
                          : "var(--sys-cta-bg, var(--sys-accent-2))",
                      borderColor: "rgba(var(--sys-rgb), 0.55)",
                      color:
                        urgeStartedMs && urgeRemainingSec > 0
                          ? "var(--sys-accent)"
                          : "var(--sys-cta-fg, #ffffff)",
                    }}
                  >
                    <Timer size={14} />
                    <span>{urgePhaseLabel}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    Protein Bridges (&lt;= 250 kcal · +25 XP / +25 G)
                  </p>
                  {targetDay.nightBridgeUsed && (
                    <span className="text-[10px] font-mono text-[#4ade80]">
                      Bridge Used
                    </span>
                  )}
                </div>

                {bridgePresets.map((bp) => (
                  <div
                    key={bp.id}
                    className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {bp.shortLabel}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--text-muted)]">
                        {bp.kcal} kcal · {bp.proteinG}g P
                        {bp.fatG !== undefined ? ` · ${bp.fatG}g F` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        logPresetInstant(bp.id, {
                          slot: "seal",
                          mult: 1,
                          coords: { x: e.clientX, y: e.clientY },
                        });
                        store.logNightBridge(targetDateKey);
                      }}
                      className="h-11 px-3.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] shrink-0"
                    >
                      Log Bridge
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 3: Saved */}
          {!isSearching && tab === "saved" && (
            <div className="space-y-2">
              {savedFoods.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-center space-y-2.5">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    No saved dishes yet
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Save any regular restaurant order or custom meal in Custom for 1-tap logging later.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("custom")}
                    className="h-11 px-4 rounded-xl text-xs font-semibold border"
                    style={{
                      background: "var(--sys-cta-bg, var(--sys-accent-2))",
                      borderColor: "rgba(var(--sys-rgb), 0.55)",
                      color: "var(--sys-cta-fg, #ffffff)",
                    }}
                  >
                    + Add custom dish
                  </button>
                </div>
              ) : (
                savedFoods.map((item) => renderSavedRow(item))
              )}
            </div>
          )}

          {/* Tab 4: Custom */}
          {!isSearching && tab === "custom" && (
            <div className="space-y-3">
              {/* Quick Paste Macro Line Parser */}
              <div className="p-3 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Paste Macro Line (Supports Fat &amp; Fiber)
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Chicken Bowl | 650 | 45P | 18F | 6Fb"
                    value={macroLineInput}
                    onChange={(e) => setMacroLineInput(e.target.value)}
                    className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />
                  <button
                    type="button"
                    onClick={handleParseMacroLine}
                    disabled={!macroLineInput.trim()}
                    className="h-11 px-3.5 rounded-xl border text-xs font-semibold disabled:opacity-40 shrink-0"
                    style={{
                      backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                      borderColor: "rgba(var(--sys-rgb), 0.45)",
                      color: "var(--sys-accent)",
                    }}
                  >
                    Parse
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Dish name (e.g. Chilli Chicken)"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    className="col-span-2 h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />
                  <input
                    type="text"
                    placeholder="Spot / Restaurant (optional)"
                    value={customSpot}
                    onChange={(e) => setCustomSpot(e.target.value)}
                    className="col-span-2 h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />

                  <div className="col-span-2 space-y-1.5">
                    <label className="text-[11px] text-[var(--text-muted)] block">
                      Calories (kcal)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {KCAL_CHIPS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setCustomKcal(String(val))}
                          className="h-11 rounded-xl text-xs font-mono border transition-colors"
                          style={
                            customKcal === String(val)
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                                  borderColor: "rgba(var(--sys-rgb), 0.5)",
                                  color: "var(--sys-accent)",
                                }
                              : {
                                  backgroundColor: "var(--surface-1)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min={0}
                      placeholder="420"
                      value={customKcal}
                      onChange={(e) => setCustomKcal(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                    />
                  </div>

                  <div className="col-span-2 space-y-1.5">
                    <label className="text-[11px] text-[var(--text-muted)] block">
                      Protein (g)
                    </label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {PROTEIN_CHIPS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setCustomProtein(String(val))}
                          className="h-11 rounded-xl text-xs font-mono border transition-colors"
                          style={
                            customProtein === String(val)
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                                  borderColor: "rgba(var(--sys-rgb), 0.5)",
                                  color: "var(--sys-accent)",
                                }
                              : {
                                  backgroundColor: "var(--surface-1)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          {val}g
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min={0}
                      placeholder="48"
                      value={customProtein}
                      onChange={(e) => setCustomProtein(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                    />
                  </div>

                  {/* Collapsible Fat (g) & Fiber (g) Drawer */}
                  <div className="col-span-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowFatFiberDrawer((v) => !v)}
                      className="w-full h-11 px-3 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]"
                    >
                      <span>
                        Fat (g) &amp; Fiber (g){" "}
                        {customFat || customFiber
                          ? `(${customFat || 0}F · ${customFiber || 0}Fb)`
                          : "(Floor >=50F / 25Fb)"}
                      </span>
                      {showFatFiberDrawer ? (
                        <ChevronUp size={15} />
                      ) : (
                        <ChevronDown size={15} />
                      )}
                    </button>

                    {showFatFiberDrawer && (
                      <div className="mt-2 space-y-2 p-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                        <div className="grid grid-cols-4 gap-1.5">
                          {FAT_CHIPS.map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setCustomFat(String(val))}
                              className="h-11 rounded-xl text-xs font-mono border"
                              style={
                                customFat === String(val)
                                  ? {
                                      backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                                      borderColor: "rgba(var(--sys-rgb), 0.5)",
                                      color: "var(--sys-accent)",
                                    }
                                  : {
                                      backgroundColor: "var(--surface-0)",
                                      borderColor: "var(--border-subtle)",
                                      color: "var(--text-secondary)",
                                    }
                              }
                            >
                              {val}g F
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-1">
                            <span className="text-[11px] text-[var(--text-muted)] block">
                              Fat (g)
                            </span>
                            <input
                              type="number"
                              min={0}
                              placeholder="15"
                              value={customFat}
                              onChange={(e) => setCustomFat(e.target.value)}
                              className="w-full h-11 px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] text-[var(--text-muted)] block">
                              Fiber (g) ({FIBER_FLOOR_G}g floor)
                            </span>
                            <input
                              type="number"
                              min={0}
                              placeholder="6"
                              value={customFiber}
                              onChange={(e) => setCustomFiber(e.target.value)}
                              className="w-full h-11 px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Human Slot Labels Selector */}
                  <div className="col-span-2 space-y-1.5">
                    <span className="text-[11px] text-[var(--text-muted)] block">
                      Meal Slot
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SLOT_OPTIONS.map((sl) => (
                        <button
                          key={sl.id}
                          type="button"
                          onClick={() => setCustomSlot(sl.id)}
                          className="h-11 rounded-xl border text-xs font-semibold transition-colors"
                          style={
                            customSlot === sl.id
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                                  borderColor: "rgba(var(--sys-rgb), 0.48)",
                                  color: "var(--sys-accent)",
                                }
                              : {
                                  backgroundColor: "var(--surface-1)",
                                  borderColor: "var(--border-subtle)",
                                  color: "var(--text-secondary)",
                                }
                          }
                        >
                          {sl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Viability Meter */}
              <div className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-subtle)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles size={13} style={{ color: "var(--sys-accent)" }} />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Food Viability Check
                    </span>
                  </div>
                  {hasCustomInput ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold ${tierBadgeStyle(
                        liveViability.tier
                      )}`}
                    >
                      {liveViability.label}
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Enter kcal &amp; protein
                    </span>
                  )}
                </div>
                {hasCustomInput && (
                  <>
                    <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                      {liveViability.proteinPer100Kcal}g P / 100 kcal ·{" "}
                      {liveViability.proteinCalPct}% protein calories
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {liveViability.verdict}
                    </p>
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    logCustomInstant(
                      customLabel.trim() || "Custom Meal",
                      customKcalNum,
                      customProteinNum,
                      {
                        saveToo: true,
                        spot: customSpot,
                        fatG: customFatNum,
                        fiberG: customFiberNum,
                        slot: customSlot,
                        coords: { x: e.clientX, y: e.clientY },
                      }
                    );
                    setCustomLabel("");
                    setCustomSpot("");
                    setCustomKcal("");
                    setCustomProtein("");
                    setCustomFat("");
                    setCustomFiber("");
                  }}
                  disabled={!customLabel.trim() || !hasCustomInput}
                  className="h-11 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] disabled:opacity-40 text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors inline-flex items-center justify-center gap-1"
                >
                  <BookmarkPlus size={14} />
                  <span>Save &amp; Log</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    logCustomInstant(
                      customLabel.trim() || "Custom Meal",
                      customKcalNum,
                      customProteinNum,
                      {
                        spot: customSpot,
                        fatG: customFatNum,
                        fiberG: customFiberNum,
                        slot: customSlot,
                        coords: { x: e.clientX, y: e.clientY },
                      }
                    );
                    setCustomLabel("");
                    setCustomSpot("");
                    setCustomKcal("");
                    setCustomProtein("");
                    setCustomFat("");
                    setCustomFiber("");
                  }}
                  disabled={!hasCustomInput}
                  className="h-11 rounded-xl disabled:opacity-40 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1 border"
                  style={{
                    background: "var(--sys-cta-bg, var(--sys-accent-2))",
                    borderColor: "rgba(var(--sys-rgb), 0.55)",
                    color: "var(--sys-cta-fg, #ffffff)",
                  }}
                >
                  <Check size={14} />
                  <span>Log Now</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Logged Footer (env safe-area padded, 44px Undo/Done) */}
        <div
          className="px-3.5 pt-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] flex items-center justify-between gap-2 shrink-0"
          style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
        >
          <div className="min-w-0">
            <p className="text-xs font-mono tabular-nums font-semibold text-[var(--text-primary)] truncate">
              {isBackfill ? targetDateKey : "Today"} ({targetDay.foods.length}):{" "}
              {totals.proteinG}g P · {totals.kcal} kcal
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {targetDay.foods.length > 0 && (
              <button
                type="button"
                onClick={handleUndoLastLogged}
                className="h-11 px-3.5 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
              >
                <RotateCcw size={13} />
                <span>Undo</span>
              </button>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onClose}
              className="h-11 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1 border"
              style={{
                background: "var(--sys-cta-bg, var(--sys-accent-2))",
                borderColor: "rgba(var(--sys-rgb), 0.55)",
                color: "var(--sys-cta-fg, #ffffff)",
              }}
            >
              <Check size={14} />
              <span>Done</span>
            </motion.button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
