"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BookmarkPlus,
  Calendar,
  Check,
  ChevronDown,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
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
  getDailyTotals,
  getFrequentFoodKeys,
  useMonarchStore,
  type FoodLogEntry,
  type SavedFoodItem,
} from "@/lib/monarch-store";
import { useTodayKey } from "@/lib/use-today-key";
import { shiftDateKey } from "@/lib/weight-engine";
import { playQuestComplete, playShadowArise, playSystemPing } from "@/lib/sounds";

type FuelTab = "quick" | "saved" | "custom";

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
  isSeal?: boolean;
}> = [
  { key: "rough:light_p", label: "Light High-P", kcal: 450, proteinG: 35 },
  { key: "rough:normal", label: "Normal Meal", kcal: 700, proteinG: 30 },
  { key: "rough:heavy", label: "Heavy/Out", kcal: 1100, proteinG: 35 },
  { key: "rough:rescue", label: "Protein Rescue", kcal: 380, proteinG: 70, isSeal: true },
];

const KCAL_CHIPS = [300, 500, 700, 900];
const PROTEIN_CHIPS = [20, 35, 50, 65];

const DAILY_STAPLE_RANK_IDS = new Set([
  "huel_black",
  "huel_white",
  "whey_skyr_seal",
  "eggs_4_whole",
  "whey_1x",
  "skyr_200g",
  "chicken_breast_200g",
]);

function parseMacroLineText(raw: string): {
  label: string;
  kcal: string;
  protein: string;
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
      if (kcalMatch && pMatch) {
        return {
          label: parts[0],
          kcal: kcalMatch[0],
          protein: pMatch[0],
        };
      }
    }
  }

  const inlineMatch = trimmed.match(
    /^(.*?)\s+(\d{2,4})\s*(?:kcal|cal)?[\s,/-]+(\d{1,3})\s*(?:g\s*p|p|g)?\b/i
  );
  if (inlineMatch) {
    return {
      label: inlineMatch[1].trim() || "Custom Dish",
      kcal: inlineMatch[2],
      protein: inlineMatch[3],
    };
  }
  return null;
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
  if (tier === "M") {
    return "bg-[#10b981]/15 text-[#34d399] border border-[#10b981]/35";
  }
  if (tier === "F") {
    return "bg-[#06b6d4]/15 text-[#22d3ee] border border-[#06b6d4]/35";
  }
  if (tier === "X") {
    return "bg-[#ef4444]/15 text-[#f87171] border border-[#ef4444]/35";
  }
  if (tier === "0") {
    return "bg-[var(--surface-0)] text-[var(--text-muted)] border border-[var(--border-subtle)]";
  }
  return "bg-[var(--surface-3)] text-[var(--text-secondary)] border border-[var(--border-subtle)]";
}

function inferMealSlot(opts: {
  isSeal?: boolean;
  dinnerOutMode?: boolean;
}): MealSlot {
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
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const canPickYesterday = yesterdayKey >= EPOCH_START_DATE;
  const [targetDateKey, setTargetDateKey] = useState<string>(todayKey);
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
  const yesterdayNonRaidCount = useMemo(
    () =>
      (store.days[yesterdayKey]?.foods ?? []).filter((f) => !f.isAbsRaid)
        .length,
    [store.days, yesterdayKey]
  );
  const showLowFatWarning = Boolean(
    (totals.kcal >= 1000 && totals.fatG > 0 && totals.fatG < 40) ||
      (totals.fatG < 40 && targetDay.foods.some((f) => f.fatG !== undefined))
  );

  const [tab, setTab] = useState<FuelTab>(initialTab);
  const [query, setQuery] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>("All");

  // Zero-match inline fallback quick values
  const [fallbackKcal, setFallbackKcal] = useState<number | null>(null);
  const [fallbackProtein, setFallbackProtein] = useState<number | null>(null);

  // Custom tab state
  const [macroLineInput, setMacroLineInput] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [customSpot, setCustomSpot] = useState("");
  const [customKcal, setCustomKcal] = useState("");
  const [customProtein, setCustomProtein] = useState("");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const contextPresets = useMemo(
    () => getPresetsForContext(store.context),
    [store.context]
  );
  const contextPresetIds = useMemo(
    () => new Set(contextPresets.map((p) => p.id)),
    [contextPresets]
  );

  const savedFoods = useMemo(
    () => store.savedFoods ?? [],
    [store.savedFoods]
  );

  const frequentPresetIds = useMemo(
    () =>
      new Set(
        frequentFoods.map((f) => f.presetId).filter((id): id is string => Boolean(id))
      ),
    [frequentFoods]
  );

  // Catalog items for Quick tab (Spots & Catalog)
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

  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery.length > 0;
  const parsedQueryMacro = useMemo(
    () => parseMacroLineText(query),
    [query]
  );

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
      results.push({
        kind: "saved",
        saved,
        rank: isFreq ? 0 : 1,
      });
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
  const hasCustomInput =
    customKcal.trim() !== "" || customProtein.trim() !== "";
  const liveViability = useMemo(
    () => evaluateFoodViability(customKcalNum, customProteinNum),
    [customKcalNum, customProteinNum]
  );

  function logPresetInstant(
    presetId: string,
    opts?: { isSeal?: boolean; coords?: { x?: number; y?: number } }
  ) {
    const slot = inferMealSlot({
      isSeal: opts?.isSeal,
      dinnerOutMode: targetDay.dinnerOutMode,
    });
    const res = store.logFoodPreset(presetId, 1, slot, targetDateKey);
    if (res.label === "Unknown") return;
    if (res.isAbsRaid) {
      playShadowArise();
      spawnFloat({
        text: `RAID +${res.xpAwarded} XP`,
        tone: "gold",
        x: opts?.coords?.x,
        y: opts?.coords?.y,
      });
      addToast({
        title: `RAID LOGGED${isBackfill ? ` (${targetDateKey})` : ""} (+75 XP RAID)`,
        message: "OMAD window auto-sealed cleanly.",
        variant: "warning",
      });
    } else {
      playQuestComplete();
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
      inferMealSlot({
        isSeal: false,
        dinnerOutMode: targetDay.dinnerOutMode,
      });
    const res = store.logFoodPreset(saved.id, 1, slot, targetDateKey);
    if (res.label === "Unknown") return;
    playQuestComplete();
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
    }
  ) {
    const cleanLabel = label.trim() || "Custom Meal";
    const cleanKcal = Math.max(0, Math.round(kcal));
    const cleanProtein = Math.max(0, Math.round(proteinG));
    const slot = inferMealSlot({
      isSeal: opts?.isSeal,
      dinnerOutMode: targetDay.dinnerOutMode,
    });

    if (opts?.saveToo) {
      const saved = store.saveCustomFood({
        label: cleanLabel,
        spot: opts.spot?.trim() || undefined,
        kcal: cleanKcal,
        proteinG: cleanProtein,
        defaultSlot: slot,
      });
      const res = store.logFoodPreset(saved.id, 1, slot, targetDateKey);
      playQuestComplete();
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

    const res = store.logCustomFood(
      cleanLabel,
      cleanKcal,
      cleanProtein,
      slot,
      targetDateKey
    );
    playQuestComplete();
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

  function handleRepeatYesterday() {
    const res = store.repeatYesterdayMeals();
    if (res.count === 0) return;
    playQuestComplete();
    spawnFloat({ text: `+${res.xpAwarded} XP`, tone: "green" });
    addToast({
      title: `REPEATED ${res.count} MEAL${res.count === 1 ? "" : "S"} FROM YESTERDAY`,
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
        message: 'Try "Chicken Bowl | 650 | 45P" or "Dosa 350 10p".',
        variant: "warning",
        duration: 2400,
      });
      return;
    }
    setCustomLabel(parsed.label);
    setCustomKcal(parsed.kcal);
    setCustomProtein(parsed.protein);
    playSystemPing();
  }

  function handleUndoLastLogged() {
    if (targetDay.foods.length === 0) return;
    const last = targetDay.foods[targetDay.foods.length - 1];
    store.removeFoodEntry(targetDateKey, last.id);
    playSystemPing();
  }

  const proteinPct = Math.min(
    100,
    Math.round((totals.proteinG / Math.max(1, totals.targetProteinG)) * 100)
  );
  const kcalPct = Math.min(
    100,
    Math.round((totals.kcal / Math.max(1, totals.targetKcal)) * 100)
  );

  const effectiveFallbackKcal = fallbackKcal ?? 500;
  const effectiveFallbackProtein = fallbackProtein ?? 30;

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
        className={`p-3 rounded-xl border transition-colors ${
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
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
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
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap min-w-0">
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {preset.spot}
                {preset.carbsG !== undefined && preset.fatG !== undefined
                  ? ` · ${preset.proteinG}P / ${preset.carbsG}C / ${preset.fatG}F`
                  : ` · ${viability.label}`}
              </p>
              {preset.macroSource && (
                <span
                  className={`px-1.5 py-0.2 rounded text-[9px] font-mono shrink-0 ${
                    preset.macroSource === "verified"
                      ? "bg-[#22c55e]/15 text-[#4ade80]"
                      : "bg-[#f59e0b]/15 text-[#fbbf24]"
                  }`}
                >
                  {preset.macroSource === "verified" ? "Verified" : "Est."}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right font-mono tabular-nums text-xs">
              <div className="text-[var(--text-primary)] font-semibold">
                {preset.proteinG}g P
              </div>
              <div className="text-[var(--text-secondary)]">
                {preset.kcal} kcal
              </div>
            </div>

            {matchedEntry ? (
              <div
                className="flex items-center gap-1 bg-[var(--surface-0)] rounded-lg p-1 border"
                style={{ borderColor: "rgba(var(--sys-rgb), 0.45)" }}
              >
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, -0.5)}
                  className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Decrease ${preset.shortLabel}`}
                >
                  <Minus size={13} />
                </button>
                <span className="font-mono text-xs font-semibold text-[var(--text-primary)] px-1 min-w-[26px] text-center">
                  {matchedEntry.multiplier || 1}x
                </span>
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, 0.5)}
                  className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Increase ${preset.shortLabel}`}
                >
                  <Plus size={13} />
                </button>
              </div>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.93 }}
                onClick={(e) =>
                  logPresetInstant(preset.id, {
                    isSeal,
                    coords: { x: e.clientX, y: e.clientY },
                  })
                }
                className="min-h-[38px] px-3 rounded-lg bg-[var(--surface-0)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1 border border-[var(--border-subtle)] transition-colors"
              >
                <Plus size={13} />
                <span>Log</span>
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
        className="p-3 rounded-xl border transition-colors bg-[var(--surface-2)]"
        style={
          matchedEntry
            ? {
                backgroundColor: "rgba(var(--sys-rgb), 0.1)",
                borderColor: "rgba(var(--sys-rgb), 0.45)",
              }
            : { borderColor: "transparent" }
        }
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0 ${tierBadgeStyle(
                  viability.tier
                )}`}
              >
                {viability.tier}
              </span>
              <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                {item.label}
              </p>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
              {item.spot || "My Saved Foods"} · {viability.proteinPer100Kcal}g P/100 kcal
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="text-right font-mono tabular-nums text-xs mr-0.5">
              <div className="text-[var(--text-primary)] font-semibold">
                {item.proteinG}g P
              </div>
              <div className="text-[var(--text-secondary)]">
                {item.kcal} kcal
              </div>
            </div>

            {matchedEntry ? (
              <div
                className="flex items-center gap-1 bg-[var(--surface-0)] rounded-lg p-1 border"
                style={{ borderColor: "rgba(var(--sys-rgb), 0.45)" }}
              >
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, -0.5)}
                  className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Decrease ${item.label}`}
                >
                  <Minus size={13} />
                </button>
                <span className="font-mono text-xs font-semibold text-[var(--text-primary)] px-1 min-w-[26px] text-center">
                  {matchedEntry.multiplier || 1}x
                </span>
                <button
                  type="button"
                  onClick={() => stepLoggedEntry(matchedEntry, 0.5)}
                  className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  aria-label={`Increase ${item.label}`}
                >
                  <Plus size={13} />
                </button>
              </div>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.93 }}
                onClick={(e) =>
                  logSavedInstant(item, { x: e.clientX, y: e.clientY })
                }
                className="min-h-[38px] px-3 rounded-lg bg-[var(--surface-0)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1 border border-[var(--border-subtle)] transition-colors"
              >
                <Plus size={13} />
                <span>Log</span>
              </motion.button>
            )}

            <button
              type="button"
              onClick={() => store.deleteSavedFood(item.id)}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[#ef4444] hover:bg-[var(--surface-0)] transition-colors"
              aria-label={`Delete ${item.label}`}
            >
              <Trash2 size={14} />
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 36, opacity: 0 }}
        transition={{ type: "spring", stiffness: 360, damping: 32 }}
        className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[var(--surface-1)] border border-[var(--border-accent)] flex flex-col max-h-[90vh] overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Compact 2-Row Sticky Header */}
        <div className="px-4 pt-4 pb-3 border-b border-[var(--border-subtle)] space-y-2.5 shrink-0">
          {/* Row 1: Macro Progress Summary + Date Pill + Close */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                <span className="text-xs font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                  {totals.proteinG}/{totals.targetProteinG}g P
                </span>
                <span className="text-[var(--text-muted)] text-xs">·</span>
                <span className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                  {totals.kcal}/{totals.targetKcal} kcal
                </span>
                {showLowFatWarning && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#f59e0b]/15 border border-[#f59e0b]/35 text-[#fbbf24] text-[10px] font-mono">
                    Low Fat
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="h-1.5 flex-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${proteinPct}%`,
                      background:
                        "linear-gradient(90deg, var(--sys-accent-2), var(--sys-accent))",
                    }}
                  />
                </div>
                <div className="h-1.5 w-16 rounded-full bg-[var(--surface-0)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      totals.kcal > totals.targetKcal + 150
                        ? "bg-[#ef4444]"
                        : "bg-[#22c55e]/80"
                    }`}
                    style={{ width: `${kcalPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDatePickerOpen((v) => !v)}
                className="h-8 px-2.5 rounded-full text-[11px] font-mono font-medium border inline-flex items-center gap-1 transition-colors"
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
                <Calendar size={11} />
                <span>{isBackfill ? targetDateKey : "Today"}</span>
                <ChevronDown
                  size={12}
                  className={`transition-transform ${datePickerOpen ? "rotate-180" : ""}`}
                />
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="Close fuel sheet"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Collapsible Date Picker (hidden by default) */}
          {datePickerOpen && (
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setTargetDateKey(todayKey);
                  setDatePickerOpen(false);
                }}
                className="h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors"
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
                className="h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40"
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
                className="ml-auto h-7 px-2 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] focus:outline-none focus:border-[var(--border-accent)]"
              />
            </div>
          )}

          {/* Row 2: Unified Smart Search + Inline Quick-Log Bar */}
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setFallbackKcal(null);
                setFallbackProtein(null);
              }}
              placeholder='Search Huel, eggs, whey, Hebe&apos;s... or "Dosa 350 10p"'
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* 3 Clean Tabs (hidden while searching so results start immediately) */}
          {!isSearching && (
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "quick", label: "Quick" },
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
                    className="h-8 rounded-lg text-xs font-semibold transition-colors truncate px-2 border"
                    style={
                      active
                        ? {
                            backgroundColor: "var(--sys-accent-2)",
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
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {/* Backfill day logged items with multiplier stepper + delete */}
          {isBackfill && targetDay.foods.length > 0 && (
            <div
              className="p-3 rounded-xl bg-[var(--surface-0)] border space-y-2"
              style={{ borderColor: "rgba(var(--sys-rgb), 0.4)" }}
            >
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span
                  className="font-semibold"
                  style={{ color: "var(--sys-accent)" }}
                >
                  Logged on {targetDateKey}
                </span>
                <span className="text-[var(--text-secondary)]">
                  {totals.proteinG}g P · {totals.kcal} kcal
                </span>
              </div>
              <div className="space-y-1.5">
                {targetDay.foods.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded-lg bg-[var(--surface-1)]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[var(--text-primary)] font-medium">
                        {entry.label}
                      </p>
                      <p className="font-mono text-[10px] text-[var(--text-muted)]">
                        {entry.proteinG}g P · {entry.kcal} kcal
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center gap-0.5 bg-[var(--surface-0)] rounded-lg p-0.5 border border-[var(--border-subtle)]">
                        <button
                          type="button"
                          onClick={() => stepLoggedEntry(entry, -0.5)}
                          className="w-6 h-6 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          aria-label={`Decrease ${entry.label}`}
                        >
                          <Minus size={11} />
                        </button>
                        <span className="font-mono text-[11px] font-semibold text-[var(--text-primary)] px-1 min-w-[24px] text-center">
                          {entry.multiplier || 1}x
                        </span>
                        <button
                          type="button"
                          onClick={() => stepLoggedEntry(entry, 0.5)}
                          className="w-6 h-6 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          aria-label={`Increase ${entry.label}`}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          store.removeFoodEntry(targetDateKey, entry.id)
                        }
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[#ef4444]"
                        aria-label={`Remove ${entry.label}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unified Smart Search Results Mode */}
          {isSearching && (
            <div className="space-y-2.5">
              {/* Highlighted Inline Macro Line Parser Card */}
              {parsedQueryMacro && (
                <div
                  className="p-3 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                    borderColor: "rgba(var(--sys-rgb), 0.45)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <p
                        className="text-[10px] font-mono uppercase tracking-wider font-semibold"
                        style={{ color: "var(--sys-accent)" }}
                      >
                        1-Tap Macro Parse
                      </p>
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        1-Tap Log: {parsedQueryMacro.label} ({parsedQueryMacro.kcal} kcal · {parsedQueryMacro.protein}g P)
                      </p>
                    </div>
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
                          { coords: { x: e.clientX, y: e.clientY } }
                        );
                        setQuery("");
                      }}
                      className="flex-1 min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 border"
                      style={{
                        backgroundColor: "var(--sys-accent-2)",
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
                            saveToo: true,
                            coords: { x: e.clientX, y: e.clientY },
                          }
                        );
                        setQuery("");
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-[var(--surface-0)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1"
                    >
                      <BookmarkPlus size={13} />
                      <span>+ Save &amp; Log</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Zero-Match Inline Quick Fallback */}
              {unifiedSearchResults.length === 0 && !parsedQueryMacro && (
                <div className="p-3.5 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      + Quick Log &quot;{trimmedQuery}&quot;
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      No catalog match - tap estimates below (defaults to {effectiveFallbackKcal} kcal / {effectiveFallbackProtein}g P)
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Calories (kcal)
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {KCAL_CHIPS.map((val) => {
                        const selected =
                          (fallbackKcal ?? effectiveFallbackKcal) === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setFallbackKcal(val)}
                            className="min-h-[36px] rounded-lg text-xs font-mono font-semibold border transition-colors"
                            style={
                              selected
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
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Protein (g)
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {PROTEIN_CHIPS.map((val) => {
                        const selected =
                          (fallbackProtein ?? effectiveFallbackProtein) === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setFallbackProtein(val)}
                            className="min-h-[36px] rounded-lg text-xs font-mono font-semibold border transition-colors"
                            style={
                              selected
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
                            {val}g
                          </button>
                        );
                      })}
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
                          { coords: { x: e.clientX, y: e.clientY } }
                        );
                        setQuery("");
                      }}
                      className="flex-1 min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border"
                      style={{
                        backgroundColor: "var(--sys-accent-2)",
                        borderColor: "rgba(var(--sys-rgb), 0.55)",
                        color: "var(--sys-cta-fg, #ffffff)",
                      }}
                    >
                      <Check size={14} />
                      <span>
                        Log Now ({effectiveFallbackKcal} / {effectiveFallbackProtein}g P)
                      </span>
                    </motion.button>
                    <button
                      type="button"
                      onClick={(e) => {
                        logCustomInstant(
                          trimmedQuery,
                          effectiveFallbackKcal,
                          effectiveFallbackProtein,
                          {
                            saveToo: true,
                            coords: { x: e.clientX, y: e.clientY },
                          }
                        );
                        setQuery("");
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1"
                    >
                      <BookmarkPlus size={13} />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Ranked Matches across ALL Presets + Saved Foods */}
              {unifiedSearchResults.map((item) =>
                item.kind === "preset"
                  ? renderPresetRow(item.preset)
                  : renderSavedRow(item.saved)
              )}
            </div>
          )}

          {/* Tab 1: Quick */}
          {!isSearching && tab === "quick" && (
            <div className="space-y-3.5">
              {/* 1. My Staples (1-Tap) */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                  My Staples (1-Tap)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {QUICK_STAPLE_CARDS.map((card) => {
                    const preset = FOOD_PRESETS.find((p) => p.id === card.id);
                    if (!preset) return null;
                    const matchedEntry = findLatestMatchingEntry(
                      targetDay.foods,
                      { presetId: preset.id }
                    );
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
                          <p className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                            {preset.kcal} / {preset.proteinG}g P
                          </p>
                        </div>

                        {matchedEntry ? (
                          <div className="flex items-center justify-between gap-1 bg-[var(--surface-1)] rounded-lg p-1 border border-[var(--border-subtle)]">
                            <button
                              type="button"
                              onClick={() =>
                                stepLoggedEntry(matchedEntry, -0.5)
                              }
                              className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Decrease ${card.title}`}
                            >
                              <Minus size={12} />
                            </button>
                            <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                              {matchedEntry.multiplier || 1}x
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                stepLoggedEntry(matchedEntry, 0.5)
                              }
                              className="w-7 h-7 rounded flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              aria-label={`Increase ${card.title}`}
                            >
                              <Plus size={12} />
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
                            className="w-full min-h-[38px] rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1 border border-[var(--border-subtle)] transition-colors"
                          >
                            <Plus size={13} />
                            <span>Log</span>
                          </motion.button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2. Repeat & Recent */}
              {(frequentFoods.length > 0 ||
                (yesterdayNonRaidCount > 0 && !isBackfill)) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      Repeat &amp; Recent
                    </span>
                    {yesterdayNonRaidCount > 0 && !isBackfill && (
                      <button
                        type="button"
                        onClick={handleRepeatYesterday}
                        className="px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors"
                        style={{
                          backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                          borderColor: "rgba(var(--sys-rgb), 0.42)",
                          color: "var(--sys-accent)",
                        }}
                      >
                        Repeat Yesterday ({yesterdayNonRaidCount})
                      </button>
                    )}
                  </div>
                  {frequentFoods.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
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
                              logCustomInstant(
                                ff.label,
                                ff.kcal,
                                ff.proteinG,
                                { coords: { x: e.clientX, y: e.clientY } }
                              );
                            }
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-full bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 inline-flex items-center gap-1.5"
                        >
                          <Plus size={11} />
                          <span className="truncate max-w-[125px]">
                            {ff.label}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {ff.proteinG}P/{ff.kcal}
                          </span>
                        </motion.button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 3. 2-Sec Rough Estimate */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                  2-Sec Rough Estimate
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ROUGH_LOG_PRESETS.map((r) => {
                    const matchedEntry = findLatestMatchingEntry(
                      targetDay.foods,
                      { roughLabel: r.label }
                    );
                    return (
                      <button
                        key={r.key}
                        type="button"
                        onClick={(e) =>
                          logCustomInstant(r.label, r.kcal, r.proteinG, {
                            isSeal: r.isSeal,
                            spot: "Rough Estimate",
                            coords: { x: e.clientX, y: e.clientY },
                          })
                        }
                        className="min-h-[44px] px-2.5 py-1.5 rounded-lg border text-left transition-colors bg-[var(--surface-0)]"
                        style={
                          matchedEntry
                            ? {
                                backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                                borderColor: "rgba(var(--sys-rgb), 0.45)",
                              }
                            : { borderColor: "var(--border-subtle)" }
                        }
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[var(--text-primary)]">
                          <span className="truncate">{r.label}</span>
                          {matchedEntry ? (
                            <span
                              className="font-mono text-[10px] shrink-0"
                              style={{ color: "var(--sys-accent)" }}
                            >
                              {matchedEntry.multiplier || 1}x
                            </span>
                          ) : (
                            <Plus
                              size={11}
                              className="text-[var(--text-muted)] shrink-0"
                            />
                          )}
                        </div>
                        <p className="text-[10px] font-mono text-[var(--text-muted)]">
                          {r.kcal} kcal / {r.proteinG}P
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Spots & Catalog */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    Spots &amp; Catalog
                  </p>
                  <p className="text-[10px] font-mono text-[var(--text-muted)]">
                    <span className="text-[#4ade80]">S</span> High-P ·{" "}
                    <span style={{ color: "var(--sys-accent)" }}>A</span> Balanced ·{" "}
                    <span className="text-[#fbbf24]">B</span> Moderate
                  </p>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {CATALOG_FILTERS.map((chip) => {
                    const active = catalogFilter === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setCatalogFilter(chip)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-medium border shrink-0 transition-colors"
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

          {/* Tab 2: Saved */}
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
                    className="h-9 px-4 rounded-xl text-xs font-semibold border"
                    style={{
                      backgroundColor: "var(--sys-accent-2)",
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

          {/* Tab 3: Custom */}
          {!isSearching && tab === "custom" && (
            <div className="space-y-3">
              {/* Quick Paste Macro Line Parser */}
              <div className="p-3 rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Paste Macro Line
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Chicken Bowl | 650 | 45P"
                    value={macroLineInput}
                    onChange={(e) => setMacroLineInput(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />
                  <button
                    type="button"
                    onClick={handleParseMacroLine}
                    disabled={!macroLineInput.trim()}
                    className="h-9 px-3 rounded-xl border text-xs font-semibold disabled:opacity-40 shrink-0"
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
                    className="col-span-2 px-3 py-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />
                  <input
                    type="text"
                    placeholder="Spot / Restaurant (optional)"
                    value={customSpot}
                    onChange={(e) => setCustomSpot(e.target.value)}
                    className="col-span-2 px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)]"
                  />

                  <div className="col-span-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] text-[var(--text-muted)]">
                        Calories (kcal)
                      </label>
                      <div className="flex items-center gap-1">
                        {KCAL_CHIPS.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCustomKcal(String(val))}
                            className="px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors"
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
                    </div>
                    <input
                      type="number"
                      min={0}
                      placeholder="420"
                      value={customKcal}
                      onChange={(e) => setCustomKcal(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                    />
                  </div>

                  <div className="col-span-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] text-[var(--text-muted)]">
                        Protein (g)
                      </label>
                      <div className="flex items-center gap-1">
                        {PROTEIN_CHIPS.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCustomProtein(String(val))}
                            className="px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors"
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
                    </div>
                    <input
                      type="number"
                      min={0}
                      placeholder="48"
                      value={customProtein}
                      onChange={(e) => setCustomProtein(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
                    />
                  </div>
                </div>
              </div>

              {/* Live Viability Meter */}
              <div className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-subtle)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles
                      size={13}
                      style={{ color: "var(--sys-accent)" }}
                    />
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
                        coords: { x: e.clientX, y: e.clientY },
                      }
                    );
                    setCustomLabel("");
                    setCustomSpot("");
                    setCustomKcal("");
                    setCustomProtein("");
                  }}
                  disabled={!customLabel.trim() || !hasCustomInput}
                  className="h-10 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] disabled:opacity-40 text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors inline-flex items-center justify-center gap-1"
                >
                  <BookmarkPlus size={13} />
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
                        coords: { x: e.clientX, y: e.clientY },
                      }
                    );
                    setCustomLabel("");
                    setCustomSpot("");
                    setCustomKcal("");
                    setCustomProtein("");
                  }}
                  disabled={!hasCustomInput}
                  className="h-10 rounded-xl disabled:opacity-40 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1 border"
                  style={{
                    backgroundColor: "var(--sys-accent-2)",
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

        {/* Sleek Sticky Logged Footer */}
        {targetDay.foods.length > 0 && (
          <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-mono tabular-nums font-semibold text-[var(--text-primary)] truncate">
                {isBackfill ? targetDateKey : "Today"} ({targetDay.foods.length}):{" "}
                {totals.proteinG}g P · {totals.kcal} kcal
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleUndoLastLogged}
                className="h-9 px-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
              >
                <RotateCcw size={12} />
                <span>Undo</span>
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={onClose}
                className="h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1 border"
                style={{
                  backgroundColor: "var(--sys-accent-2)",
                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                <Check size={13} />
                <span>Done</span>
              </motion.button>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
