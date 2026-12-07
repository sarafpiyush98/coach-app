"use client";

import { useEffect, useId, useMemo, useState, useSyncExternalStore, type MouseEvent } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Dumbbell,
  FileText,
  Flame,
  Footprints,
  Moon,
  Plus,
  Scale,
  Shield,
  Sparkles,
  Trash2,
  TrendingUp,
  Utensils,
} from "lucide-react";
import { useToastStore } from "@/components/ui/system-toast";
import { WeeklyDebriefModal } from "@/components/weekly-debrief-modal";
import {
  buildAiCoachBrief,
  compute14DayAdherence,
  computeExerciseProgressionTarget,
  computeStealthEnduranceReadiness,
  computeWeeklyMuscleVolume,
  detectExerciseStalls,
  extractExerciseHistory,
  listTrackedExercises,
  TECHNIQUE_FACTOR,
  type ExerciseHistoryPoint,
} from "@/lib/analytics-engine";
import { computeFloorGatedArmorBreak, computePlayerIdentity } from "@/lib/boss-engine";
import {
  CORE_SPLIT_ORDER,
  FOOD_PRESETS,
  formatArenaTitle,
  formatSplitTitle,
  getAllWorkoutCatalogSpecs,
} from "@/lib/monarch-catalog";
import {
  createEmptyDay,
  EPOCH_BASELINE_KG,
  normalizeSplitId,
  useMonarchStore,
} from "@/lib/monarch-store";
import { haptic, playQuestComplete, playSystemPing } from "@/lib/sounds";
import {
  computeBestHistoricalStreaks,
  computeMovementStepEquiv,
  computeStreakAndCombo,
  effectiveCrashFloor,
  EPOCH_START_DATE,
  FAT_FLOOR_G,
  getDailyReadingPages,
  getDailyTotals,
  isOmadWindowAdhered,
  isRealActivityDay,
  MOVEMENT_PRESETS,
  questFloorProteinG,
} from "@/lib/store/selectors";
import type { MovementKind, SessionEffort } from "@/lib/store/types";
import { useTodayKey } from "@/lib/use-today-key";
import {
  DEFAULT_EMA_ALPHA,
  diffCalendarDays,
  recomputeWeightTrend,
  shiftDateKey,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
} from "@/lib/weight-engine";

type LiftMetricMode = "peak" | "rolling28d" | "stall";
type VitalsSheetKind = "wt" | "sleep_h2o" | "steps_sport" | "reading" | "meal" | null;

const noopSubscribe = () => () => {};

function getUrlDateSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("date");
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  return raw;
}

function dateKeyToLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (y && m && d) {
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  return new Date();
}

function getMondayOfDate(dateKey: string): string {
  const dt = dateKeyToLocalNoon(dateKey);
  const dow = dt.getDay();
  const diffFromMon = dow === 0 ? -6 : 1 - dow;
  return shiftDateKey(dateKey, diffFromMon);
}

function isPrimaryCompoundKey(key: string): boolean {
  const k = key.toLowerCase();
  return (
    k.includes("bench") ||
    k.includes("press") ||
    k.includes("row") ||
    k.includes("pulldown") ||
    k.includes("pullup") ||
    k.includes("squat") ||
    k.includes("rdl") ||
    k.includes("deadlift") ||
    k.includes("hip_thrust")
  );
}

const EFFORT_OPTIONS: Array<{ id: SessionEffort; label: string; cls: string }> = [
  { id: "easy", label: "Easy", cls: "border-[#22c55e]/45 text-[#4ade80] bg-[#22c55e]/12" },
  { id: "solid", label: "Solid", cls: "border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))] bg-[var(--surface-2)]" },
  { id: "grinder", label: "Grinder", cls: "border-[#f59e0b]/45 text-[#fbbf24] bg-[#f59e0b]/12" },
  { id: "fatigued", label: "Fatigued", cls: "border-[#ef4444]/45 text-[var(--danger-text,#fca5a5)] bg-[#ef4444]/12" },
];

const QUICK_MOVEMENT_LIST: MovementKind[] = [
  "badminton_1h",
  "badminton_2h",
  "cg_swim",
  "zone2_jog",
  "pack_incline",
  "brisk_walk",
  "sunrise_trek",
];

function LiftProgressionChart({
  points,
  height = 140,
}: {
  points: ExerciseHistoryPoint[];
  height?: number;
}) {
  const gradientId = useId();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (!points || points.length === 0) {
    return (
      <div className="h-[120px] flex items-center justify-center text-[11px] font-mono text-[var(--text-muted)]">
        No logged sets yet for this exercise.
      </div>
    );
  }

  const width = 360;
  const padL = 34;
  const padR = 12;
  const padT = 14;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const vals = points.map((p) => p.bestE1rm);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(rawMax - rawMin, 4);
  const minY = Math.floor(Math.max(0, rawMin - span * 0.2));
  const maxY = Math.ceil(rawMax + span * 0.2);
  const yRange = Math.max(maxY - minY, 1);

  const xForIdx = (i: number) =>
    points.length === 1
      ? padL + plotW / 2
      : padL + (i / (points.length - 1)) * plotW;
  const yForVal = (v: number) =>
    padT + plotH - ((v - minY) / yRange) * plotH;

  const polyPoints = points
    .map((p, i) => `${xForIdx(i).toFixed(1)},${yForVal(p.bestE1rm).toFixed(1)}`)
    .join(" ");

  const activeIdx =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < points.length
      ? selectedIdx
      : null;
  const activePt = activeIdx !== null ? points[activeIdx] : null;

  function handleChartTap(e: MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const viewX = ((e.clientX - rect.left) / rect.width) * width;
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(xForIdx(i) - viewX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setSelectedIdx((prev) => (prev === bestIdx ? null : bestIdx));
  }

  return (
    <div className="w-full space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-h-[44px] h-auto block cursor-pointer select-none"
        role="img"
        aria-label="Lift e1RM progression curve"
        onClick={handleChartTap}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--sys-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--sys-accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {[maxY, Math.round((minY + maxY) / 2), minY].map((gv, idx) => {
          const y = yForVal(gv);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="9"
                fontFamily="var(--font-geist-mono)"
              >
                {gv}
              </text>
            </g>
          );
        })}

        {points.length > 1 && (
          <polygon
            points={`${xForIdx(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${polyPoints} ${xForIdx(
              points.length - 1
            ).toFixed(1)},${(padT + plotH).toFixed(1)}`}
            fill={`url(#${gradientId})`}
          />
        )}

        <polyline
          fill="none"
          stroke="var(--sys-accent)"
          strokeWidth={2.2}
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polyPoints}
        />

        {activeIdx !== null && (
          <line
            x1={xForIdx(activeIdx)}
            y1={padT}
            x2={xForIdx(activeIdx)}
            y2={padT + plotH}
            stroke="var(--sys-accent)"
            strokeOpacity={0.5}
            strokeDasharray="2 2"
          />
        )}

        {points.map((pt, i) => (
          <circle
            key={`${pt.date}-${i}`}
            cx={xForIdx(i)}
            cy={yForVal(pt.bestE1rm)}
            r={activeIdx === i ? 4.8 : 3.2}
            fill={activeIdx === i ? "var(--sys-pr-border,#fbbf24)" : "var(--sys-accent)"}
            stroke="var(--surface-0)"
            strokeWidth={1.3}
          />
        ))}

        <text
          x={padL}
          y={height - 5}
          textAnchor="start"
          fill="var(--text-muted)"
          fontSize="9"
          fontFamily="var(--font-geist-mono)"
        >
          {points[0].date.slice(5)}
        </text>
        <text
          x={width - padR}
          y={height - 5}
          textAnchor="end"
          fill="var(--text-muted)"
          fontSize="9"
          fontFamily="var(--font-geist-mono)"
        >
          {points[points.length - 1].date.slice(5)}
        </text>
      </svg>

      {activePt && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[11px] font-mono">
          <div className="min-w-0 truncate text-[var(--text-secondary)]">
            <span className="font-bold text-[var(--text-primary)]">{activePt.date}</span>
            {" - "}
            {activePt.topWeightKg <= 0
              ? `${activePt.topReps} reps (BW)`
              : `${activePt.topSetLabel} (${activePt.bestE1rm} kg e1RM)`}
          </div>
          <button
            type="button"
            onClick={() => setSelectedIdx(null)}
            className="min-h-[44px] min-w-[44px] px-2 text-[10px] font-bold uppercase text-[var(--text-muted)] shrink-0"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

export default function ChronicleLogPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();
  const refDate = useMemo(() => dateKeyToLocalNoon(todayKey), [todayKey]);

  const urlDate = useSyncExternalStore(noopSubscribe, getUrlDateSnapshot, () => null);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const rawDate = pickedDate ?? urlDate ?? todayKey;
  const selectedDate =
    rawDate < EPOCH_START_DATE
      ? EPOCH_START_DATE
      : rawDate > todayKey
        ? todayKey
        : rawDate;
  const isToday = selectedDate === todayKey;

  const [showAllEpoch, setShowAllEpoch] = useState(false);
  const [debriefOpen, setDebriefOpen] = useState(false);
  const [briefModalText, setBriefModalText] = useState<string | null>(null);
  const [vitalsModal, setVitalsModal] = useState<VitalsSheetKind>(null);
  const [expeditionOpen, setExpeditionOpen] = useState(false);

  // Two-tap Confirm delete tracking
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [expandedWorkouts, setExpandedWorkouts] = useState<Record<string, boolean>>({});

  // Strength curve filters
  const [compoundsOnly, setCompoundsOnly] = useState(true);
  const [includeSwaps, setIncludeSwaps] = useState(true);
  const [liftMetricMode, setLiftMetricMode] = useState<LiftMetricMode>("peak");
  const [selectedExerciseKey, setSelectedExerciseKey] = useState<string>("");

  // Backfill modal form state
  const [wtInput, setWtInput] = useState("");
  const [bfInput, setBfInput] = useState("");
  const [bwInput, setBwInput] = useState("");
  const [waistInput, setWaistInput] = useState("");
  const [sleepInput, setSleepInput] = useState("");
  const [caffeineInput, setCaffeineInput] = useState("100");
  const [stepsInput, setStepsInput] = useState("");
  const [customMealLabel, setCustomMealLabel] = useState("");
  const [customMealKcal, setCustomMealKcal] = useState("");
  const [customMealProtein, setCustomMealProtein] = useState("");

  // Pure IST late-night >= 22:00 detector without impure render Clock call
  const [isLateNightIst, setIsLateNightIst] = useState(false);
  useEffect(() => {
    const checkIstNight = () => {
      const istStr = new Date().toLocaleTimeString("en-GB", {
        timeZone: "Asia/Kolkata",
        hour12: false,
        hour: "2-digit",
      });
      const hr = Number.parseInt(istStr, 10);
      setIsLateNightIst(Number.isFinite(hr) && hr >= 22);
    };
    const t0 = window.setTimeout(checkIstNight, 0);
    const iv = window.setInterval(checkIstNight, 60_000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(iv);
    };
  }, []);

  const streak = useMemo(
    () => computeStreakAndCombo(store.days, refDate),
    [store.days, refDate]
  );

  const adh = useMemo(
    () =>
      compute14DayAdherence(
        store.days,
        store.kcalTarget,
        store.proteinTargetG,
        store.stepTarget,
        refDate,
        store.readingMinPages
      ),
    [store.days, store.kcalTarget, store.proteinTargetG, store.stepTarget, refDate, store.readingMinPages]
  );

  const adhExtras = useMemo(() => {
    const span = adh.windowDays;
    let fatOkDays = 0;
    const hitSplits = new Set<string>();
    for (let i = 0; i < span; i++) {
      const dt = shiftDateKey(adh.endDate, -i);
      const day = store.days[dt];
      if (!day) continue;
      const tot = getDailyTotals(day, store.kcalTarget, store.proteinTargetG);
      if ((day.foods?.length ?? 0) > 0 && tot.fatG >= FAT_FLOOR_G) {
        fatOkDays += 1;
      }
      for (const wo of day.workouts ?? []) {
        const norm = normalizeSplitId(wo.split as unknown as string);
        if (CORE_SPLIT_ORDER.includes(norm)) {
          hitSplits.add(norm);
        }
      }
    }
    return { fatOkDays, coreHits: hitSplits.size };
  }, [adh.endDate, adh.windowDays, store.days, store.kcalTarget, store.proteinTargetG]);

  const weightTrend = useMemo(
    () =>
      recomputeWeightTrend(
        store.days,
        EPOCH_BASELINE_KG,
        store.rawWeight,
        DEFAULT_EMA_ALPHA,
        todayKey,
        { minDateKey: EPOCH_START_DATE }
      ),
    [store.days, store.rawWeight, todayKey]
  );

  // Mon-Sun Epoch-Clamped Calendar Grid
  const calendarWeeks = useMemo(() => {
    const firstMon = getMondayOfDate(EPOCH_START_DATE);
    const todayMon = getMondayOfDate(todayKey);
    const lastSun = shiftDateKey(todayMon, 6);
    const weeks: string[][] = [];
    let cursor = firstMon;
    while (cursor <= lastSun) {
      const row: string[] = [];
      for (let i = 0; i < 7; i++) {
        row.push(shiftDateKey(cursor, i));
      }
      weeks.push(row);
      cursor = shiftDateKey(cursor, 7);
    }
    return weeks;
  }, [todayKey]);

  const visibleWeeks = useMemo(
    () =>
      showAllEpoch || calendarWeeks.length <= 4
        ? calendarWeeks
        : calendarWeeks.slice(-4),
    [calendarWeeks, showAllEpoch]
  );

  // Selected Day Inspector state
  const selectedDay = store.days[selectedDate] ?? createEmptyDay(selectedDate);
  const selectedTotals = getDailyTotals(selectedDay, store.kcalTarget, store.proteinTargetG);
  const selectedCrashFloor = effectiveCrashFloor(selectedDay);
  const selectedArmorBreak = computeFloorGatedArmorBreak(
    selectedDay,
    store.kcalTarget,
    store.proteinTargetG
  );
  const selectedOmadOk = isOmadWindowAdhered(selectedDay, store.kcalTarget);
  const selectedReadingPages = getDailyReadingPages(selectedDay);
  const selectedStepsCalc = computeMovementStepEquiv(selectedDay);
  const selectedSportStepEquiv = selectedStepsCalc.sportStepEquiv;
  const selectedEffSteps = selectedStepsCalc.effectiveSteps;
  const selectedCaffeineMg = (selectedDay.caffeineLogs ?? []).reduce(
    (sum, c) => sum + (c.mg || 0),
    0
  );
  const selectedSleepHrs = selectedDay.sleepUnionHours ?? selectedDay.sleepHours ?? null;

  // Strength Curves
  const allTracked = useMemo(() => listTrackedExercises(store.days), [store.days]);
  const filteredTracked = useMemo(() => {
    const list = compoundsOnly
      ? allTracked.filter((ex) => isPrimaryCompoundKey(ex.key))
      : allTracked;
    return list.length > 0 ? list : allTracked;
  }, [allTracked, compoundsOnly]);

  const activeExerciseKey =
    selectedExerciseKey && filteredTracked.some((x) => x.key === selectedExerciseKey)
      ? selectedExerciseKey
      : filteredTracked[0]?.key ?? "";

  const rawExerciseHistory = useMemo(
    () => extractExerciseHistory(store.days, activeExerciseKey),
    [store.days, activeExerciseKey]
  );
  const exerciseHistory = useMemo(
    () =>
      includeSwaps
        ? rawExerciseHistory
        : rawExerciseHistory.filter((pt) => !pt.swapped),
    [rawExerciseHistory, includeSwaps]
  );

  const stallsByKey = useMemo(
    () => detectExerciseStalls(store.days, weightTrend.weeklyRateKg, todayKey),
    [store.days, weightTrend.weeklyRateKg, todayKey]
  );

  const catalogSpecs = useMemo(() => getAllWorkoutCatalogSpecs(), []);
  const activeSpec = useMemo(
    () =>
      catalogSpecs.find((s) => (s.ex.progressKey ?? s.ex.id) === activeExerciseKey) ??
      catalogSpecs.find((s) => s.ex.id === activeExerciseKey),
    [catalogSpecs, activeExerciseKey]
  );

  const activeStall = stallsByKey[activeExerciseKey];
  const progressionTarget = useMemo(() => {
    if (!activeSpec) return null;
    return computeExerciseProgressionTarget({
      ex: activeSpec.ex,
      history: exerciseHistory,
      arena: store.arena,
      lowMana: store.lowMana,
      spotterConfirmed: store.benchBest?.spotterConfirmed,
      stallState: activeStall?.state,
    });
  }, [activeSpec, exerciseHistory, store.arena, store.lowMana, store.benchBest, activeStall]);

  const peakE1rm =
    exerciseHistory.length > 0 ? Math.max(...exerciseHistory.map((p) => p.bestE1rm)) : 0;
  const rolling28Cutoff = shiftDateKey(todayKey, -28);
  const rolling28Pts = exerciseHistory.filter((p) => p.date >= rolling28Cutoff);
  const rolling28Peak =
    rolling28Pts.length > 0 ? Math.max(...rolling28Pts.map((p) => p.bestE1rm)) : 0;

  // Weekly Muscle Volume (Cut-scaled)
  const isDeloadRecent = Boolean(
    store.lastDeloadDate && diffCalendarDays(store.lastDeloadDate, todayKey) < 7
  );
  const weeklyVolume = useMemo(
    () => computeWeeklyMuscleVolume(store.days, refDate, { isDeload: isDeloadRecent, isCut: true }),
    [store.days, refDate, isDeloadRecent]
  );

  // Expedition Telemetry (<= 4 rows)
  const expedition = useMemo(
    () => computeStealthEnduranceReadiness(store, refDate),
    [store, refDate]
  );

  async function handleCopyBrief() {
    const brief = buildAiCoachBrief(store, todayKey);
    try {
      await navigator.clipboard.writeText(brief);
      haptic("tick");
      playSystemPing();
      addToast({ title: "AI COACH BRIEF V2 COPIED", variant: "success" });
    } catch {
      setBriefModalText(brief);
    }
  }

  function handleConfirmDelete(
    key: string,
    label: string,
    action: () => void
  ) {
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      haptic("tick");
      return;
    }
    setConfirmDeleteKey(null);
    const beforeState = useMonarchStore.getState();
    const beforeXp = beforeState.earnedXp;
    const beforeGold = computePlayerIdentity(beforeState).goldBalance;
    action();
    const afterState = useMonarchStore.getState();
    const xpLost = Math.max(0, beforeXp - afterState.earnedXp);
    const goldLost = Math.max(0, beforeGold - computePlayerIdentity(afterState).goldBalance);
    haptic("set");
    playSystemPing();
    addToast({
      title: `${label} REMOVED`,
      message: `-${xpLost} XP · -${goldLost} G ledger reconciled`,
      variant: "info",
      duration: 2800,
    });
  }

  function openVitalsModal(kind: Exclude<VitalsSheetKind, null>) {
    haptic("tick");
    setConfirmDeleteKey(null);
    if (kind === "wt") {
      setWtInput(selectedDay.scaleWeightKg ? String(selectedDay.scaleWeightKg) : "");
      setBfInput(selectedDay.bodyFatPct ? String(selectedDay.bodyFatPct) : "");
      setBwInput(selectedDay.bodyWaterPct ? String(selectedDay.bodyWaterPct) : "");
      setWaistInput(selectedDay.waistCm ? String(selectedDay.waistCm) : "");
    } else if (kind === "sleep_h2o") {
      setSleepInput(selectedSleepHrs ? String(selectedSleepHrs) : "");
    } else if (kind === "steps_sport") {
      setStepsInput(String(selectedDay.samsungSteps ?? 0));
    }
    setVitalsModal(kind);
  }

  const activeBook =
    (store.books ?? []).find((b) => b.id === store.activeBookId) ?? store.books?.[0];

  return (
    <main className="min-h-dvh pb-[calc(80px+env(safe-area-inset-bottom))] px-3 sm:px-4 pt-3 max-w-xl mx-auto space-y-3 overflow-x-hidden">
      {/* 2-Row Zero-Ellipsis Header */}
      <header className="space-y-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarDays size={18} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} className="shrink-0" />
            <h1 className="font-[family-name:var(--font-rajdhani)] text-lg sm:text-xl font-bold uppercase tracking-wider text-[var(--text-primary)] whitespace-nowrap">
              HUNTER&apos;S CHRONICLE
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptic("tick");
                setDebriefOpen(true);
              }}
              className="min-h-[44px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[11px] font-mono font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1"
            >
              <FileText size={12} />
              <span>Review</span>
            </button>
            <button
              type="button"
              onClick={handleCopyBrief}
              className="min-h-[44px] px-2.5 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-[11px] font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))] inline-flex items-center gap-1"
            >
              <Copy size={12} />
              <span>AI Brief</span>
            </button>
          </div>
        </div>
        <p className="text-[11px] font-mono text-[var(--text-muted)]">
          Epoch &gt;= {EPOCH_START_DATE} · Inspecting {selectedDate}
        </p>
      </header>

      {/* SECTION 1: 14-DAY TELEMETRY & TRAJECTORY STRIP */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            {adh.windowDays}-DAY TELEMETRY ({adh.startDate.slice(5)}..{adh.endDate.slice(5)})
          </span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {adh.windowDays}d window
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 font-mono">
          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">WORKOUTS</div>
            <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
              {adh.workoutsCount} · Core {adhExtras.coreHits}/{CORE_SPLIT_ORDER.length}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {adh.loggedDays}/{adh.windowDays}d active logs
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">PROTEIN &amp; FAT FLOOR</div>
            <div className="text-sm font-bold text-[#4ade80] mt-0.5 tabular-nums">
              {adh.proteinHitDays}/{adh.windowDays}d ({adh.proteinHitRatePct}%)
            </div>
            <div className="text-[10px] text-[var(--text-muted)] leading-snug">
              Fat&gt;={FAT_FLOOR_G}g: {adhExtras.fatOkDays}/{adh.windowDays}d · {adh.avgKcalLogged ?? "--"} kcal
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">OMAD WINDOW</div>
            <div className="text-sm font-bold text-[var(--omad-accent,#c4b5fd)] mt-0.5 tabular-nums">
              {adh.omadSealedDays}/{adh.windowDays}d ({adh.omadSealRatePct}%)
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {streak.activeStreak}d streak ·{" "}
              {Math.max(
                store.bestActiveStreak ?? 0,
                streak.activeStreak,
                computeBestHistoricalStreaks(store.days).bestActiveStreak
              )}
              d best
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] uppercase">STEPS / SLEEP / READ</div>
            <div className="text-sm font-bold text-[var(--sys-accent-text,var(--sys-accent))] mt-0.5 tabular-nums">
              {adh.avgEffectiveSteps.toLocaleString()} eff/d
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {adh.avgSleepHours ?? "--"}h sleep · Read {adh.readingHitDays}/{adh.windowDays}d
            </div>
          </div>
        </div>

        {/* Wrapping Trajectory Strip */}
        <div className="px-2.5 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span className="text-[var(--text-secondary)] [font-variant-ligatures:none]">
            Start {EPOCH_BASELINE_KG} kg -&gt; EMA{" "}
            <strong className="text-[var(--text-primary)]">{weightTrend.latestEmaKg.toFixed(1)} kg</strong>
          </span>
          <span className="text-[#4ade80]">
            Best {weightTrend.bestEmaKg.toFixed(1)} kg
          </span>
        </div>
      </section>

      {/* SECTION 2: MON-SUN EPOCH-CLAMPED CHRONICLE GRID (44px cells, 4W | All Epoch) */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            CHRONICLE GRID (MON-SUN)
          </span>
          {calendarWeeks.length > 4 && (
            <button
              type="button"
              onClick={() => {
                haptic("tick");
                setShowAllEpoch((v) => !v);
              }}
              className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[11px] font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))]"
            >
              {showAllEpoch ? "4W View" : `All Epoch (${calendarWeeks.length}W)`}
            </button>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1 text-center font-mono text-[9px] text-[var(--text-muted)]">
          {["M", "T", "W", "T", "F", "S", "S"].map((lbl, idx) => (
            <div key={idx}>{lbl}</div>
          ))}
        </div>

        <div className="space-y-1">
          {visibleWeeks.map((week) => (
            <div key={week[0]} className="grid grid-cols-7 gap-1">
              {week.map((dt) => {
                const inEpoch = dt >= EPOCH_START_DATE && dt <= todayKey;
                if (!inEpoch) {
                  return (
                    <div
                      key={dt}
                      className="min-h-[44px] rounded-lg border border-[var(--border-subtle)]/35 bg-[var(--surface-0)]/55 flex items-center justify-center font-mono text-[10px] text-[var(--text-muted)]/65"
                    >
                      {Number(dt.slice(8))}
                    </div>
                  );
                }

                const rec = store.days[dt];
                const isSelected = dt === selectedDate;
                const hasWo = (rec?.workouts?.length ?? 0) > 0;
                const hasFloor = Boolean(rec?.survivalFloorCleared);
                const omadOk = isOmadWindowAdhered(rec, store.kcalTarget);
                const isAmnesty = Boolean(rec?.amnestyTagged || rec?.nightBridgeUsed);
                const isActive = isRealActivityDay(rec, store.readingMinPages);

                let cellCls = "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]";
                if (hasWo && omadOk) {
                  cellCls = "bg-[#22c55e]/16 border-[#22c55e]/45 text-[#4ade80]";
                } else if (isAmnesty) {
                  cellCls = "bg-[#f59e0b]/14 border-[#f59e0b]/45 text-[#fbbf24]";
                } else if (hasWo || hasFloor) {
                  cellCls = "bg-[#8b5cf6]/14 border-[#8b5cf6]/45 text-[var(--omad-accent,#c4b5fd)]";
                } else if (isActive) {
                  cellCls = "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-primary)]";
                }

                return (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => {
                      haptic("tick");
                      setConfirmDeleteKey(null);
                      setPickedDate(dt);
                    }}
                    aria-label={`Inspect ${dt}`}
                    aria-pressed={isSelected}
                    className={`min-h-[44px] w-full rounded-lg border font-mono text-[11px] flex flex-col items-center justify-center gap-0.5 transition-all ${cellCls} ${
                      isSelected ? "ring-2 ring-[var(--sys-accent)]" : ""
                    }`}
                  >
                    <span className="leading-none font-bold">{Number(dt.slice(8))}</span>
                    <span className="flex items-center gap-0.5">
                      {(hasWo || hasFloor) && (
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                      )}
                      {omadOk && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--omad-accent,#8b5cf6)]" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 3: DAY INSPECTOR */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-3 min-w-0">
        {/* < Prev / Date / Next > / Today */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            disabled={selectedDate <= EPOCH_START_DATE}
            onClick={() => {
              haptic("tick");
              setPickedDate(shiftDateKey(selectedDate, -1));
            }}
            aria-label="Previous day"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] flex items-center justify-center disabled:opacity-35"
          >
            <ChevronLeft size={16} />
          </button>

          <div className="min-w-0 text-center">
            <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
              {selectedDate}
            </div>
            <div className="text-[10px] font-mono text-[var(--text-muted)]">
              {isToday ? "TODAY" : selectedDay.restDay ? "REST DAY" : "LOG ARCHIVE"}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isToday && (
              <button
                type="button"
                onClick={() => {
                  haptic("tick");
                  setPickedDate(todayKey);
                }}
                className="min-h-[44px] px-2.5 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-[11px] font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))]"
              >
                Today
              </button>
            )}
            <button
              type="button"
              disabled={selectedDate >= todayKey}
              onClick={() => {
                haptic("tick");
                setPickedDate(shiftDateKey(selectedDate, 1));
              }}
              aria-label="Next day"
              className="min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] flex items-center justify-center disabled:opacity-35"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* Armor Break & Shadow Guard Status Strip */}
        <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span
            className={`font-bold flex items-center gap-1 ${
              selectedArmorBreak.tier === "SHATTERED"
                ? "text-[#4ade80]"
                : selectedArmorBreak.tier === "CRACKED"
                  ? "text-[#fbbf24]"
                  : "text-[var(--text-secondary)]"
            }`}
          >
            <Shield size={12} />
            <span>
              Armor: {selectedArmorBreak.tier} (Floor {selectedCrashFloor} kcal /{" "}
              {questFloorProteinG(store.proteinTargetG)}g P / {FAT_FLOOR_G}g F)
            </span>
          </span>
          <span className="text-[var(--omad-accent,#c4b5fd)] flex items-center gap-1">
            <Flame size={12} />
            <span>
              Vanguard Guard: {streak.phoenixUsedThisWeek ? "SPENT" : "ARMED"}
            </span>
          </span>
        </div>

        {/* 4 Interactive Backfill Vitals Tiles (min-h-[76px], H2O >= 11px) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
          <button
            type="button"
            onClick={() => openVitalsModal("wt")}
            className="min-h-[76px] p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-left flex flex-col justify-between min-w-0 hover:border-[var(--border-accent)] transition-colors"
          >
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Scale size={11} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} />
              <span>WT</span>
            </div>
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
              {selectedDay.manualWeightOverride
                ? `${selectedDay.manualWeightOverride.toFixed(1)} kg*`
                : selectedDay.scaleWeightKg
                  ? `${selectedDay.scaleWeightKg.toFixed(1)} kg`
                  : "--"}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {selectedDay.waistCm ? `${selectedDay.waistCm} cm` : selectedDay.bodyFatPct ? `${selectedDay.bodyFatPct}% BF` : "Tap to log"}
            </div>
          </button>

          <button
            type="button"
            onClick={() => openVitalsModal("sleep_h2o")}
            className="min-h-[76px] p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-left flex flex-col justify-between min-w-0 hover:border-[var(--border-accent)] transition-colors"
          >
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Moon size={11} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} />
              <span>SLEEP</span>
            </div>
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
              {selectedSleepHrs !== null ? `${selectedSleepHrs.toFixed(1)}h` : "--"}
              {selectedDay.napMinutes && selectedDay.napMinutes > 0
                ? ` +${selectedDay.napMinutes}m`
                : ""}
            </div>
            <div className="text-[11px] text-[var(--sys-accent-text,var(--sys-accent))] truncate font-semibold">
              H2O {selectedDay.waterLiters ?? (selectedDay.waterDone ? 4 : 0)}L · Caf {selectedCaffeineMg}mg
            </div>
          </button>

          <button
            type="button"
            onClick={() => openVitalsModal("steps_sport")}
            className="min-h-[76px] p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-left flex flex-col justify-between min-w-0 hover:border-[var(--border-accent)] transition-colors"
          >
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Footprints size={11} className="text-[#4ade80]" />
              <span>STEPS &amp; SPORT</span>
            </div>
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
              {selectedEffSteps.toLocaleString()}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {selectedSportStepEquiv > 0
                ? `${(selectedDay.samsungSteps ?? 0).toLocaleString()}+${selectedSportStepEquiv.toLocaleString()}`
                : "Tap sport/steps"}
            </div>
          </button>

          <button
            type="button"
            onClick={() => openVitalsModal("reading")}
            className="min-h-[76px] p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-left flex flex-col justify-between min-w-0 hover:border-[var(--border-accent)] transition-colors"
          >
            <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <BookOpen size={11} className="text-[#fbbf24]" />
              <span>READ</span>
            </div>
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
              {selectedReadingPages > 0 ? `${selectedReadingPages}p` : "--"}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {(selectedDay.readingLogs ?? []).length} log(s)
            </div>
          </button>
        </div>

        {/* Workouts List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
              <Dumbbell size={13} style={{ color: "var(--sys-accent)" }} />
              <span>Workouts ({selectedDay.workouts.length})</span>
            </p>
            {selectedDay.survivalFloorCleared && selectedDay.workouts.length === 0 && (
              <span className="font-mono text-[10px] text-[#4ade80]">
                5m Gear-1 Flow Cleared
              </span>
            )}
          </div>

          {selectedDay.workouts.length === 0 ? (
            <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
              {selectedDay.survivalFloorCleared
                ? "5m Gear-1 Flow minimum session logged."
                : "No gate workouts logged on this date."}
            </div>
          ) : (
            <div className="space-y-2">
              {selectedDay.workouts.map((wo) => {
                const isExpanded = Boolean(expandedWorkouts[wo.id]);
                const delKey = `wo:${wo.id}`;
                const isConfirmDel = confirmDeleteKey === delKey;
                const splitLabel = formatSplitTitle(normalizeSplitId(wo.split as unknown as string));
                const arenaLabel = formatArenaTitle(wo.arena);

                return (
                  <div
                    key={wo.id}
                    className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 p-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWorkouts((prev) => ({ ...prev, [wo.id]: !isExpanded }))
                        }
                        aria-expanded={isExpanded}
                        className="flex-1 min-w-0 min-h-[44px] text-left flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {splitLabel} · {arenaLabel}
                          </div>
                          <div className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                            {wo.setsCompleted} sets · +{wo.xpAwarded} XP
                            {wo.tonnageKg ? ` · ${Math.round(wo.tonnageKg)} kg` : ""}
                          </div>
                        </div>
                        {isExpanded ? (
                          <ChevronUp size={14} className="shrink-0 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronDown size={14} className="shrink-0 text-[var(--text-muted)]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmDelete(delKey, "WORKOUT", () =>
                            store.removeWorkoutEntry(selectedDate, wo.id)
                          )
                        }
                        aria-label={`Delete ${splitLabel}`}
                        className={`min-h-[44px] px-2.5 shrink-0 rounded-xl border text-[11px] font-mono font-bold inline-flex items-center justify-center gap-1 ${
                          isConfirmDel
                            ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                            : "min-w-[44px] bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        {isConfirmDel ? <span>Confirm?</span> : <Trash2 size={14} />}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-2 border-t border-[var(--border-subtle)] space-y-2.5 text-[11px]">
                        {/* 44px EXERTION TELEMETRY Pills */}
                        <div className="space-y-1">
                          <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                            EXERTION TELEMETRY
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {EFFORT_OPTIONS.map((opt) => {
                              const active = wo.effort === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    haptic("tick");
                                    store.setWorkoutEffort(selectedDate, wo.id, opt.id);
                                  }}
                                  className={`min-h-[44px] px-1 rounded-xl border text-[10px] font-mono font-bold ${
                                    active
                                      ? opt.cls
                                      : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Combat Meta / Spotter / Joint Flags */}
                        <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                          {wo.combatMeta?.armorState && (
                            <span className="px-2 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
                              Armor {wo.combatMeta.armorState}
                            </span>
                          )}
                          {wo.combatMeta?.cappedDamage && (
                            <span className="px-2 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
                              DMG {wo.combatMeta.cappedDamage}
                            </span>
                          )}
                          {wo.spotterConfirmed && (
                            <span className="px-2 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/40 text-[#4ade80]">
                              Spotter Confirmed
                            </span>
                          )}
                          {(wo.jointFlags?.length ?? 0) > 0 && (
                            <span className="px-2 py-0.5 rounded bg-[#f59e0b]/15 border border-[#f59e0b]/40 text-[#fbbf24]">
                              Flags: {wo.jointFlags?.join(", ")}
                            </span>
                          )}
                          {wo.techniqueUsed && wo.techniqueUsed !== "standard" && (
                            <span className="px-2 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
                              {wo.techniqueUsed} (x{TECHNIQUE_FACTOR[wo.techniqueUsed]})
                            </span>
                          )}
                        </div>

                        {/* Exercises List */}
                        {(wo.exercises ?? []).map((ex) => (
                          <div
                            key={`${wo.id}-${ex.key}`}
                            className="p-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] space-y-1 font-mono"
                          >
                            <div className="flex justify-between gap-2">
                              <span className="font-bold text-[var(--text-primary)] truncate">
                                {ex.name}
                              </span>
                              <span className="text-[10px] text-[var(--sys-accent-text,var(--sys-accent))] shrink-0">
                                Best {ex.bestE1rm} kg e1RM
                              </span>
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {ex.sets
                                .map((s) =>
                                  s.weightKg <= 0
                                    ? `${s.reps} reps`
                                    : `${s.weightKg}x${s.reps}`
                                )
                                .join(" · ")}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sports / Movements List */}
        {(selectedDay.movements ?? []).length > 0 && (
          <div className="space-y-1.5">
            <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
              Cardio &amp; Sport ({selectedDay.movements.length})
            </p>
            {selectedDay.movements.map((mv) => {
              const delKey = `mv:${mv.id}`;
              const isConfirmDel = confirmDeleteKey === delKey;
              return (
                <div
                  key={mv.id}
                  className="px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-[var(--text-primary)] truncate">{mv.label}</p>
                    <p className="font-mono text-[10px] text-[var(--text-muted)]">
                      {mv.durationMin ? `${mv.durationMin}m · ` : ""}+{mv.xpAwarded} XP
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleConfirmDelete(delKey, "MOVEMENT", () =>
                        store.removeMovementEntry(selectedDate, mv.id)
                      )
                    }
                    aria-label={`Delete ${mv.label}`}
                    className={`min-h-[44px] px-2.5 shrink-0 rounded-xl border text-[11px] font-mono font-bold inline-flex items-center justify-center ${
                      isConfirmDel
                        ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                        : "min-w-[44px] bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                    }`}
                  >
                    {isConfirmDel ? "Confirm?" : <Trash2 size={14} />}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Meals & OMAD Controls */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
              <Utensils size={12} className="text-[#4ade80]" />
              <span>
                Fuel ({selectedTotals.kcal} kcal · {selectedTotals.proteinG}g P · {selectedTotals.fatG}g F)
              </span>
            </p>
            <button
              type="button"
              onClick={() => openVitalsModal("meal")}
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-[11px] font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))] inline-flex items-center gap-1"
            >
              <Plus size={12} />
              <span>Add Meal</span>
            </button>
          </div>

          {selectedOmadOk ? (
            <div className="p-2.5 rounded-xl bg-[#8b5cf6]/12 border border-[#8b5cf6]/40 flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-[var(--omad-accent,#c4b5fd)] font-bold">
                OMAD Window Sealed ({selectedDay.dinnerSkipped ? "Early Seal" : `<= ${selectedCrashFloor}..${store.kcalTarget}`})
              </span>
              {selectedDay.dinnerSkipped && (
                <button
                  type="button"
                  onClick={() => {
                    store.unsealOmad(selectedDate);
                    haptic("set");
                    addToast({ title: "OMAD UNSEALED", variant: "info" });
                  }}
                  className="min-h-[44px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[10px] font-bold text-[var(--text-secondary)]"
                >
                  Unseal
                </button>
              )}
            </div>
          ) : (
            isToday && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = store.lockDinnerSkip();
                    haptic("seal");
                    playQuestComplete();
                    addToast({
                      title: res.alreadyLocked ? "ALREADY SEALED" : "OMAD SEALED",
                      message: res.xpAwarded > 0 ? `+${res.xpAwarded} XP` : undefined,
                      variant: "quest",
                    });
                  }}
                  className="flex-1 min-h-[44px] rounded-xl border border-[#8b5cf6]/45 bg-[#8b5cf6]/15 text-[var(--omad-accent,#e9d5ff)] text-xs font-mono font-bold"
                >
                  Lock Dinner Skip (Seal OMAD)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    store.setTodayDinnerOutMode(!selectedDay.dinnerOutMode, selectedDate);
                    haptic("tick");
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-mono font-bold ${
                    selectedDay.dinnerOutMode
                      ? "bg-[#f59e0b]/18 border-[#f59e0b]/50 text-[#fbbf24]"
                      : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {selectedDay.dinnerOutMode ? "Party / Out ON" : "Party / Out"}
                </button>
              </div>
            )
          )}

          {selectedDay.foods.length === 0 ? (
            <p className="text-[11px] text-[var(--text-muted)] px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
              No meals logged on this date.
            </p>
          ) : (
            <div className="space-y-1.5">
              {selectedDay.foods.map((food) => {
                const delKey = `food:${food.id}`;
                const isConfirmDel = confirmDeleteKey === delKey;
                return (
                  <div
                    key={food.id}
                    className="px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--text-primary)] truncate">
                        {food.label}
                        {food.multiplier !== 1 ? ` (${food.multiplier}x)` : ""}
                      </p>
                      <p className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
                        {Math.round(food.proteinG)}P / {Math.round(food.fatG ?? 0)}F ·{" "}
                        {Math.round(food.kcal)} kcal
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleConfirmDelete(delKey, "MEAL", () =>
                          store.removeFoodEntry(selectedDate, food.id)
                        )
                      }
                      aria-label={`Delete ${food.label}`}
                      className={`min-h-[44px] px-2.5 shrink-0 rounded-xl border text-[11px] font-mono font-bold inline-flex items-center justify-center ${
                        isConfirmDel
                          ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                          : "min-w-[44px] bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {isConfirmDel ? "Confirm?" : <Trash2 size={14} />}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Reading Logs */}
        {(selectedDay.readingLogs?.length ?? 0) > 0 && (
          <div className="space-y-1.5">
            <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
              Reading ({selectedReadingPages}p)
            </p>
            {selectedDay.readingLogs!.map((entry) => {
              const delKey = `read:${entry.id}`;
              const isConfirmDel = confirmDeleteKey === delKey;
              return (
                <div
                  key={entry.id}
                  className="px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-[var(--text-primary)] truncate">{entry.bookTitle}</div>
                    <div className="font-mono text-[10px] text-[#fbbf24] [font-variant-ligatures:none]">
                      p.{entry.fromPage} -&gt; {entry.toPage} (+{entry.pagesDelta}p)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleConfirmDelete(delKey, "READING", () =>
                        store.removeReadingEntry(selectedDate, entry.id)
                      )
                    }
                    aria-label={`Delete reading log ${entry.bookTitle}`}
                    className={`min-h-[44px] px-2.5 shrink-0 rounded-xl border text-[11px] font-mono font-bold inline-flex items-center justify-center ${
                      isConfirmDel
                        ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                        : "min-w-[44px] bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                    }`}
                  >
                    {isConfirmDel ? "Confirm?" : <Trash2 size={14} />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 4: STRENGTH e1RM PROGRESSION CURVES */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <h2
              className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5"
              style={{ color: "var(--sys-accent)" }}
            >
              <TrendingUp size={13} />
              <span>STRENGTH e1RM CURVES</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
              {filteredTracked.find((x) => x.key === activeExerciseKey)?.name ?? "Select lift"}
            </p>
          </div>
          {exerciseHistory.length > 0 && (
            <div className="text-right font-mono tabular-nums shrink-0">
              <div className="text-xs font-bold text-[#4ade80]">
                {liftMetricMode === "peak"
                  ? `Peak ${peakE1rm} kg`
                  : liftMetricMode === "rolling28d"
                    ? `28d ${rolling28Peak} kg`
                    : activeStall?.state ?? "CLIMBING"}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                Latest {exerciseHistory[exerciseHistory.length - 1].bestE1rm} kg
              </div>
            </div>
          )}
        </div>

        {/* Mode & Swap Chips (min-h-[44px]) */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCompoundsOnly((v) => !v)}
            className={`min-h-[44px] px-3 rounded-xl border text-[11px] font-mono font-bold ${
              compoundsOnly
                ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
            }`}
          >
            {compoundsOnly ? "Primary Compounds" : "All Logged"}
          </button>

          <button
            type="button"
            onClick={() => setIncludeSwaps((v) => !v)}
            className={`min-h-[44px] px-3 rounded-xl border text-[11px] font-mono font-bold ${
              includeSwaps
                ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
          >
            {includeSwaps ? "Swaps: Included" : "Swaps: Excluded"}
          </button>
        </div>

        {/* Peak | 28d Rolling | Stall State Pills */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: "peak" as LiftMetricMode, label: "All-Time Peak" },
              { id: "rolling28d" as LiftMetricMode, label: "28d Rolling" },
              { id: "stall" as LiftMetricMode, label: "Stall State" },
            ]
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setLiftMetricMode(m.id)}
              className={`min-h-[44px] px-2 rounded-xl border text-[11px] font-mono font-bold ${
                liftMetricMode === m.id
                  ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
                  : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {filteredTracked.length === 0 ? (
          <div className="p-4 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-center text-xs font-mono text-[var(--text-muted)]">
            Complete a strength set inside Combat HUD to populate e1RM curves.
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {filteredTracked.map((ex) => {
                const active = ex.key === activeExerciseKey;
                return (
                  <button
                    key={ex.key}
                    type="button"
                    onClick={() => {
                      haptic("tick");
                      setSelectedExerciseKey(ex.key);
                    }}
                    className={`min-h-[44px] shrink-0 px-3 rounded-xl border text-[11px] font-mono font-semibold ${
                      active
                        ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {ex.name} ({ex.sessions}x)
                  </button>
                );
              })}
            </div>

            {progressionTarget && (
              <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1 text-[11px] font-mono">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--sys-accent-text,var(--sys-accent))]">
                    {progressionTarget.badge}
                  </span>
                  <span className="text-[var(--text-primary)] [font-variant-ligatures:none]">
                    {progressionTarget.nextWeightKg <= 0
                      ? `Target: ${progressionTarget.nextRepsTarget} reps (BW)`
                      : `Target: ${progressionTarget.nextWeightKg} kg x ${progressionTarget.nextRepsTarget}`}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--text-muted)]">{progressionTarget.reason}</p>
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
              <LiftProgressionChart points={exerciseHistory} height={140} />
            </div>

            {/* 48px Session Rows */}
            <div className="space-y-1">
              {exerciseHistory.slice(-5).reverse().map((pt, idx) => (
                <div
                  key={`${pt.date}-${pt.timeIso}-${idx}`}
                  className="min-h-[48px] px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px] font-mono"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="text-[var(--text-muted)] shrink-0">{pt.date.slice(5)}</span>
                    <span className="text-[var(--text-primary)] truncate">
                      {pt.topWeightKg <= 0
                        ? `${pt.topReps} reps (BW)`
                        : pt.topSetLabel}
                    </span>
                  </div>
                  <span className="font-bold text-[var(--sys-accent-text,var(--sys-accent))] shrink-0">
                    {pt.topWeightKg <= 0 ? `${pt.totalSets} sets` : `${pt.bestE1rm} kg`}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* SECTION 5: WEEKLY MUSCLE VOLUME (Cut-scaled MV..MRV, proRatedMin, scaleX bars) */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            WEEKLY MUSCLE VOLUME (CUT SCALED)
          </h2>
          <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
            {weeklyVolume.totalSets} sets · {weeklyVolume.weekStart.slice(5)}..{weeklyVolume.weekEnd.slice(5)}
          </span>
        </div>

        <div className="space-y-2">
          {weeklyVolume.buckets.map((bucket) => {
            const scaleMax = Math.max(
              1,
              weeklyVolume.isDeloadBand ? bucket.mev : bucket.mrv
            );
            const ratio = Math.min(1, bucket.sets / scaleMax);
            const isUnderPace = bucket.status === "under" && bucket.sets < bucket.proRatedMin;

            const barColor = bucket.isOverMrv
              ? "var(--danger-text, #ef4444)"
              : bucket.status === "high"
                ? "var(--omad-accent, #8b5cf6)"
                : bucket.status === "optimal"
                  ? "#22c55e"
                  : isUnderPace
                    ? "#f59e0b"
                    : "var(--sys-accent)";

            return (
              <div
                key={bucket.muscle}
                className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1 font-mono"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-[var(--text-primary)] flex items-center gap-1">
                    {isUnderPace && <AlertTriangle size={11} className="text-[#fbbf24]" />}
                    <span>{bucket.muscle}</span>
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {bucket.sets} / {bucket.targetMin}-{scaleMax} sets
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className="h-full w-full origin-left transition-transform duration-300"
                    style={{
                      transform: `scaleX(${ratio})`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[9px] text-[var(--text-muted)]">
                  <span>
                    MV {bucket.mv} · MEV {bucket.mev} · MAV {bucket.mavLow}-{bucket.mavHigh} · MRV {bucket.mrv}
                  </span>
                  {bucket.isOverMrv && (
                    <span className="text-[var(--danger-text,#fca5a5)] font-bold">
                      OVER MRV (0.25x)
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 6: COLLAPSED <=4-ROW EXPEDITION TELEMETRY (OPT-IN) */}
      <section className="rounded-2xl sys-panel p-3.5 min-w-0">
        <button
          type="button"
          onClick={() => {
            haptic("tick");
            setExpeditionOpen((v) => !v);
          }}
          aria-expanded={expeditionOpen}
          className="w-full min-h-[44px] flex items-center justify-between gap-2 text-left"
        >
          <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
            <Activity size={13} style={{ color: "var(--sys-accent)" }} />
            <span>EXPEDITION TELEMETRY (OPT-IN)</span>
          </span>
          <span className="font-mono text-xs text-[var(--sys-accent-text,var(--sys-accent))] flex items-center gap-1 shrink-0">
            <span>{expedition.score}/100</span>
            {expeditionOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        {expeditionOpen && (
          <div className="pt-2.5 mt-2 border-t border-[var(--border-subtle)] space-y-1.5 text-[11px] font-mono">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Readiness Summary</span>
              <span className="text-[var(--text-primary)] truncate">{expedition.score}/100</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Zone-2 Engine</span>
              <span className="text-[var(--text-primary)]">{expedition.zone2Pts}/30 pts</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">NEAT Steps Base</span>
              <span className="text-[var(--text-primary)]">{expedition.stepsPts}/20 pts</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--text-muted)]">Sleep &amp; RHR/Breath Guard</span>
              <span className="text-[var(--text-primary)]">
                {expedition.sleepRecoveryPts}/15 · {expedition.rhrBreathPts}/20 pts
              </span>
            </div>
          </div>
        )}
      </section>

      {/* BRIEF V2 CLIPBOARD FALLBACK MODAL */}
      {briefModalText && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        >
          <div className="sys-panel-modal w-full max-w-md rounded-2xl p-4 border border-[var(--border-accent)] space-y-3">
            <div className="sys-eyebrow text-xs text-[var(--sys-accent-text,var(--sys-accent))]">
              AI COACH BRIEF V2 (SELECT &amp; COPY)
            </div>
            <textarea
              readOnly
              rows={9}
              value={briefModalText}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={() => setBriefModalText(null)}
              className="w-full min-h-[44px] rounded-xl bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-xs font-extrabold"
            >
              CLOSE
            </button>
          </div>
        </div>
      )}

      {/* INLINE BACKFILL VITALS / QUICK-LOG MODAL */}
      {vitalsModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-3 bg-black/75 backdrop-blur-sm"
        >
          <div className="sys-panel-modal w-full max-w-md rounded-2xl p-4 border border-[var(--border-accent)] space-y-3 max-h-[85dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="sys-eyebrow text-xs text-[var(--sys-accent-text,var(--sys-accent))]">
                {selectedDate} · BACKFILL ({vitalsModal.toUpperCase()})
              </span>
              <button
                type="button"
                onClick={() => setVitalsModal(null)}
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[var(--surface-2)] text-xs font-mono font-bold"
              >
                Close
              </button>
            </div>

            {vitalsModal === "wt" && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.1"
                    min={WEIGHT_MIN_KG}
                    max={WEIGHT_MAX_KG}
                    placeholder="Weight kg"
                    value={wtInput}
                    onChange={(e) => setWtInput(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min={50}
                    max={200}
                    placeholder="Waist cm (opt)"
                    value={waistInput}
                    onChange={(e) => setWaistInput(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min={4}
                    max={55}
                    placeholder="Body Fat % (opt)"
                    value={bfInput}
                    onChange={(e) => setBfInput(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min={30}
                    max={80}
                    placeholder="Body Water % (opt)"
                    value={bwInput}
                    onChange={(e) => setBwInput(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const kg = Number(wtInput);
                    if (Number.isFinite(kg) && kg >= WEIGHT_MIN_KG && kg <= WEIGHT_MAX_KG) {
                      store.logScaleWeight(
                        kg,
                        bfInput ? Number(bfInput) : null,
                        bwInput ? Number(bwInput) : null,
                        selectedDate
                      );
                    }
                    if (waistInput) {
                      const cm = Number(waistInput);
                      if (Number.isFinite(cm) && cm >= 50 && cm <= 200) {
                        store.logWaistCm(cm, selectedDate);
                      }
                    }
                    haptic("set");
                    playSystemPing();
                    setVitalsModal(null);
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-xs font-extrabold"
                >
                  Save Vitals for {selectedDate}
                </button>
              </div>
            )}

            {vitalsModal === "sleep_h2o" && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="0.25"
                    min={1}
                    max={16}
                    placeholder="Sleep hours (e.g. 7.5)"
                    value={sleepInput}
                    onChange={(e) => setSleepInput(e.target.value)}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const hrs = Number(sleepInput);
                      if (Number.isFinite(hrs) && hrs >= 0.5 && hrs <= 18) {
                        store.setManualSleepHours(hrs, selectedDate);
                        haptic("set");
                        addToast({ title: "SLEEP SAVED", message: `${hrs}h on ${selectedDate}`, variant: "success" });
                      }
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-xs font-extrabold"
                  >
                    Save Sleep
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="number"
                    min={20}
                    max={400}
                    value={caffeineInput}
                    onChange={(e) => setCaffeineInput(e.target.value)}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const mg = Math.max(10, Math.min(400, Number(caffeineInput) || 100));
                      store.logCaffeine(mg, "Coffee/Tea", selectedDate);
                      haptic("tick");
                      addToast({ title: `+${mg}mg CAFFEINE`, variant: "info" });
                    }}
                    className="min-h-[44px] px-3 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] font-mono text-xs font-bold"
                  >
                    Log Caffeine
                  </button>
                </div>

                {isToday && (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                    {isLateNightIst ? (
                      <p className="text-[11px] font-mono text-[#fbbf24]">
                        Late night (&gt;=22:00 IST): hydration prompts suppressed to protect sleep continuity.
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            store.stepWaterLiters(0.5);
                            haptic("tick");
                          }}
                          className="flex-1 min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] font-mono text-xs font-bold text-[var(--sys-accent-text,var(--sys-accent))]"
                        >
                          H2O +0.5L ({selectedDay.waterLiters ?? 0}L)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            store.toggleDailyRitual("creatine");
                            haptic("tick");
                          }}
                          className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] font-mono text-xs font-bold"
                        >
                          Creatine {selectedDay.creatineDone ? "ON" : "OFF"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {vitalsModal === "steps_sport" && (
              <div className="space-y-3">
                {isToday && (
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      max={60000}
                      value={stepsInput}
                      onChange={(e) => setStepsInput(e.target.value)}
                      className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const n = Math.max(0, Math.round(Number(stepsInput) || 0));
                        store.setSamsungSteps(n, true);
                        haptic("set");
                        addToast({ title: "STEPS UPDATED", message: `${n.toLocaleString()} steps`, variant: "success" });
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-xs font-extrabold"
                    >
                      Set Steps
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {QUICK_MOVEMENT_LIST.map((kind) => {
                    const preset = MOVEMENT_PRESETS[kind];
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => {
                          const res = store.logQuickMovement(kind, selectedDate);
                          haptic("quest");
                          playSystemPing();
                          addToast({
                            title: preset.label.toUpperCase(),
                            message: `+${res.xpAwarded} XP on ${selectedDate}`,
                            variant: "success",
                          });
                        }}
                        className="min-h-[44px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[11px] font-mono text-left"
                      >
                        <div className="font-bold text-[var(--text-primary)] truncate">
                          + {preset.label}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          +{preset.xp} XP
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {vitalsModal === "reading" && (
              <div className="space-y-2.5">
                {activeBook && isToday ? (
                  <>
                    <div className="text-xs font-mono text-[var(--text-secondary)]">
                      Active: <strong className="text-[var(--text-primary)]">{activeBook.title}</strong> (p.{activeBook.currentPage})
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {[5, 10].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => {
                            const res = store.logBookPagesDelta(activeBook.id, delta);
                            haptic("set");
                            playSystemPing();
                            addToast({
                              title: `+${res.pagesDelta} PAGES`,
                              message: res.xpAwarded > 0 ? `+${res.xpAwarded} XP` : "Logged",
                              variant: "success",
                            });
                          }}
                          className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] font-mono text-xs font-bold text-[#fbbf24]"
                        >
                          +{delta} Pages Today
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] font-mono text-[var(--text-muted)]">
                    Total logged on {selectedDate}: {selectedReadingPages} pages. Use the Home Reading sheet on Today to log new chapters.
                  </p>
                )}
              </div>
            )}

            {vitalsModal === "meal" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    QUICK PRESETS ({selectedDate})
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {FOOD_PRESETS.slice(0, 6).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          const res = store.logFoodPreset(preset.id, 1, undefined, selectedDate);
                          haptic("set");
                          playSystemPing();
                          addToast({
                            title: res.label.toUpperCase(),
                            message: `${preset.kcal} kcal · ${preset.proteinG}g P`,
                            variant: "success",
                          });
                        }}
                        className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] flex items-center justify-between gap-2 text-[11px] font-mono"
                      >
                        <span className="truncate font-bold text-[var(--text-primary)]">
                          {preset.shortLabel}
                        </span>
                        <span className="shrink-0 text-[var(--text-muted)]">
                          {preset.kcal} kcal · {preset.proteinG}g P
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    CUSTOM BACKFILL ENTRY
                  </div>
                  <input
                    type="text"
                    placeholder="Meal label (e.g. Grilled Chicken 250g)"
                    value={customMealLabel}
                    onChange={(e) => setCustomMealLabel(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={1}
                      max={3000}
                      placeholder="Kcal"
                      value={customMealKcal}
                      onChange={(e) => setCustomMealKcal(e.target.value)}
                      className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      max={300}
                      placeholder="Protein g"
                      value={customMealProtein}
                      onChange={(e) => setCustomMealProtein(e.target.value)}
                      className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const label = customMealLabel.trim();
                      const kcal = Number(customMealKcal);
                      const pro = Number(customMealProtein);
                      if (!label || !Number.isFinite(kcal) || kcal <= 0) return;
                      store.logCustomFood(
                        label,
                        Math.round(kcal),
                        Number.isFinite(pro) ? Math.max(0, Math.round(pro)) : 0,
                        undefined,
                        selectedDate
                      );
                      setCustomMealLabel("");
                      setCustomMealKcal("");
                      setCustomMealProtein("");
                      haptic("set");
                      playSystemPing();
                      addToast({ title: "CUSTOM MEAL LOGGED", message: `${label} on ${selectedDate}`, variant: "success" });
                    }}
                    className="w-full min-h-[44px] rounded-xl bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-xs font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Sparkles size={13} />
                    <span>Log Custom Meal</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {debriefOpen && (
        <WeeklyDebriefModal open={debriefOpen} onClose={() => setDebriefOpen(false)} />
      )}
    </main>
  );
}
