"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Copy,
  Dumbbell,
  FileText,
  Flame,
  Footprints,
  Moon,
  Scale,
  ScrollText,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Utensils,
} from "lucide-react";
import { formatArenaTitle, formatSplitTitle } from "@/components/deck/GateCard";
import { WeeklyDebriefModal } from "@/components/weekly-debrief-modal";
import { useToastStore } from "@/components/ui/system-toast";
import {
  buildAiCoachBrief,
  compute14DayAdherence,
  computeWeeklyMuscleVolume,
  extractExerciseHistory,
  listTrackedExercises,
  type ExerciseHistoryPoint,
} from "@/lib/analytics-engine";
import {
  computeMovementBossDamage,
  computeMovementStepEquiv,
  createEmptyDay,
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  epley1Rm,
  getDailyReadingPages,
  getDailyTotals,
  isRealActivityDay,
  normalizeSplitId,
  useMonarchStore,
  type SessionEffort,
} from "@/lib/monarch-store";
import { haptic, playSystemPing } from "@/lib/sounds";
import { useTodayKey } from "@/lib/use-today-key";
import {
  DEFAULT_EMA_ALPHA,
  recomputeWeightTrend,
  shiftDateKey,
} from "@/lib/weight-engine";

function dateKeyToLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (y && m && d) {
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  return new Date();
}

function formatDateHeading(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "Today";
  if (dateKey === shiftDateKey(todayKey, -1)) return "Yesterday";
  const dt = dateKeyToLocalNoon(dateKey);
  return dt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function effortStyle(effort?: SessionEffort): {
  label: string;
  className: string;
} {
  if (effort === "easy") {
    return {
      label: "Easy",
      className: "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]",
    };
  }
  if (effort === "solid") {
    return {
      label: "Solid",
      className: "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]",
    };
  }
  if (effort === "grinder") {
    return {
      label: "Grinder",
      className: "bg-[#f59e0b]/15 border-[#f59e0b]/40 text-[#fcd34d]",
    };
  }
  if (effort === "fatigued") {
    return {
      label: "Fatigued",
      className: "bg-[#ef4444]/15 border-[#ef4444]/40 text-[#fca5a5]",
    };
  }
  return {
    label: "Logged",
    className:
      "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]",
  };
}

function LiftProgressionChart({
  points,
  height = 140,
}: {
  points: ExerciseHistoryPoint[];
  height?: number;
}) {
  if (points.length < 2) {
    const single = points[0];
    return (
      <div className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] px-4 py-6 text-center space-y-1.5">
        <p className="text-xs text-[var(--text-secondary)]">
          Log 2+ sessions of this lift to unlock its e1RM curve
        </p>
        {single && (
          <p className="font-mono tabular-nums text-[11px]" style={{ color: "var(--sys-accent)" }}>
            Latest ({single.date}): {single.topSetLabel} - e1RM {single.bestE1rm} kg
          </p>
        )}
      </div>
    );
  }

  const width = 360;
  const padL = 34;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const vals = points.map((p) => p.bestE1rm);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(rawMax - rawMin, 4);
  const minY = Math.floor((rawMin - span * 0.18) * 2) / 2;
  const maxY = Math.ceil((rawMax + span * 0.18) * 2) / 2;
  const yRange = Math.max(maxY - minY, 1);

  const xForIdx = (i: number) =>
    padL + (i / (points.length - 1)) * plotW;

  const yForVal = (v: number) =>
    padT + plotH - ((v - minY) / yRange) * plotH;

  const linePoints = points
    .map((pt, i) => `${xForIdx(i).toFixed(1)},${yForVal(pt.bestE1rm).toFixed(1)}`)
    .join(" ");

  const midY = Math.round(((minY + maxY) / 2) * 10) / 10;
  const gridVals = [maxY, midY, minY];

  const firstLabel = points[0]?.date.slice(5) ?? "";
  const midLabel = points[Math.floor(points.length / 2)]?.date.slice(5) ?? "";
  const lastLabel = points[points.length - 1]?.date.slice(5) ?? "";

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block"
        role="img"
        aria-label="Lift estimated 1RM progression chart"
      >
        <defs>
          <linearGradient id="liftArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--sys-accent)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--sys-accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {gridVals.map((gv, i) => {
          const y = yForVal(gv);
          return (
            <g key={i}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fill="#78829a"
                fontSize="9"
                fontFamily="var(--font-geist-mono)"
              >
                {gv.toFixed(1)}
              </text>
            </g>
          );
        })}

        <polygon
          points={`${xForIdx(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${linePoints} ${xForIdx(
            points.length - 1
          ).toFixed(1)},${(padT + plotH).toFixed(1)}`}
          fill="url(#liftArea)"
        />

        <polyline
          fill="none"
          stroke="var(--sys-accent)"
          strokeWidth={2.2}
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />

        {points.map((pt, i) => {
          const x = xForIdx(i);
          const y = yForVal(pt.bestE1rm);
          const isPeak = pt.bestE1rm >= rawMax;
          return (
            <circle
              key={`${pt.date}-${pt.timeIso}-${i}`}
              cx={x}
              cy={y}
              r={isPeak ? 4 : 3.2}
              fill={isPeak ? "#22c55e" : "var(--sys-accent)"}
              stroke="#0b0c10"
              strokeWidth={1.2}
            />
          );
        })}

        <text
          x={padL}
          y={height - 5}
          textAnchor="start"
          fill="#78829a"
          fontSize="9"
          fontFamily="var(--font-geist-mono)"
        >
          {firstLabel}
        </text>
        <text
          x={padL + plotW / 2}
          y={height - 5}
          textAnchor="middle"
          fill="#78829a"
          fontSize="9"
          fontFamily="var(--font-geist-mono)"
        >
          {midLabel}
        </text>
        <text
          x={width - padR}
          y={height - 5}
          textAnchor="end"
          fill="#78829a"
          fontSize="9"
          fontFamily="var(--font-geist-mono)"
        >
          {lastLabel}
        </text>
      </svg>
    </div>
  );
}

export default function ChronicleLogPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  const [overrideDate, setOverrideDate] = useState<string | null>(null);
  const [selectedExerciseKey, setSelectedExerciseKey] = useState<string>("");
  const [collapsedWorkouts, setCollapsedWorkouts] = useState<Record<string, boolean>>({});
  const [confirmDeleteWorkoutId, setConfirmDeleteWorkoutId] = useState<string | null>(null);
  const [debriefOpen, setDebriefOpen] = useState(false);

  useEffect(() => {
    if (!confirmDeleteWorkoutId) return;
    const t = setTimeout(() => setConfirmDeleteWorkoutId(null), 3000);
    return () => clearTimeout(t);
  }, [confirmDeleteWorkoutId]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const d = new URLSearchParams(window.location.search).get("date");
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
        setOverrideDate(d);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const selectedDate = overrideDate ?? todayKey;
  const refDate = useMemo(() => dateKeyToLocalNoon(todayKey), [todayKey]);

  const adherence = useMemo(
    () =>
      compute14DayAdherence(
        store.days,
        store.kcalTarget || 1800,
        store.proteinTargetG || 165,
        store.stepTarget || 12000,
        refDate,
        store.readingMinPages || 5
      ),
    [
      store.days,
      store.kcalTarget,
      store.proteinTargetG,
      store.stepTarget,
      store.readingMinPages,
      refDate,
    ]
  );

  const weightTrend = useMemo(
    () =>
      recomputeWeightTrend(
        store.days,
        EPOCH_BASELINE_KG,
        store.rawWeight,
        DEFAULT_EMA_ALPHA,
        todayKey
      ),
    [store.days, store.rawWeight, todayKey]
  );

  const last28Days = useMemo(() => {
    const readingMin = store.readingMinPages || 5;
    const cells: Array<{
      key: string;
      workout: boolean;
      seal: boolean;
      realActive: boolean;
      restOnly: boolean;
      isPreEpoch: boolean;
    }> = [];
    for (let i = 27; i >= 0; i--) {
      const key = shiftDateKey(todayKey, -i);
      const rec = store.days[key];
      const workout = Boolean(
        rec &&
          (rec.survivalFloorCleared ||
            rec.workouts.length > 0 ||
            rec.movements.length > 0)
      );
      const seal = Boolean(rec?.dinnerSkipped);
      const realActive = isRealActivityDay(rec, readingMin);
      const restOnly = Boolean(rec?.restDay && !realActive);
      cells.push({
        key,
        workout,
        seal,
        realActive,
        restOnly,
        isPreEpoch: key < EPOCH_START_DATE,
      });
    }
    return cells;
  }, [store.days, store.readingMinPages, todayKey]);

  const selectedDay = useMemo(
    () => store.days[selectedDate] ?? createEmptyDay(selectedDate),
    [store.days, selectedDate]
  );

  const selectedTotals = useMemo(
    () => getDailyTotals(selectedDay, store.kcalTarget, store.proteinTargetG),
    [selectedDay, store.kcalTarget, store.proteinTargetG]
  );

  const selectedSteps = useMemo(
    () => computeMovementStepEquiv(selectedDay),
    [selectedDay]
  );

  const selectedReadingPages = useMemo(
    () => getDailyReadingPages(selectedDay),
    [selectedDay]
  );

  const trackedExercises = useMemo(
    () => listTrackedExercises(store.days),
    [store.days]
  );

  const activeExerciseKey = useMemo(() => {
    if (
      selectedExerciseKey &&
      trackedExercises.some((ex) => ex.key === selectedExerciseKey)
    ) {
      return selectedExerciseKey;
    }
    const bench = trackedExercises.find((ex) => ex.key === "cg_bench_heavy");
    return bench?.key ?? trackedExercises[0]?.key ?? "";
  }, [selectedExerciseKey, trackedExercises]);

  const exerciseHistory = useMemo(
    () =>
      activeExerciseKey
        ? extractExerciseHistory(store.days, activeExerciseKey)
        : [],
    [store.days, activeExerciseKey]
  );

  const activeExerciseMeta = useMemo(
    () => trackedExercises.find((ex) => ex.key === activeExerciseKey) ?? null,
    [trackedExercises, activeExerciseKey]
  );

  const exerciseStats = useMemo(() => {
    if (exerciseHistory.length === 0) return null;
    const vals = exerciseHistory.map((p) => p.bestE1rm);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const latest = exerciseHistory[exerciseHistory.length - 1];
    const recent = [...exerciseHistory].reverse().slice(0, 4);
    return { min, max, latest, recent };
  }, [exerciseHistory]);

  const weeklyVolume = useMemo(
    () => computeWeeklyMuscleVolume(store.days, refDate),
    [store.days, refDate]
  );

  async function handleCopyAiBrief() {
    haptic("tick");
    try {
      const brief = buildAiCoachBrief(store, todayKey);
      await navigator.clipboard.writeText(brief);
      playSystemPing();
      addToast({ title: "14-DAY AI BRIEF COPIED", variant: "info" });
    } catch {
      addToast({ title: "CLIPBOARD BLOCKED", variant: "danger" });
    }
  }

  function toggleWorkoutExpanded(workoutId: string) {
    haptic("tick");
    setCollapsedWorkouts((prev) => ({
      ...prev,
      [workoutId]: !prev[workoutId],
    }));
  }

  const selectedIsRealActive = isRealActivityDay(
    selectedDay,
    store.readingMinPages || 5
  );
  const selectedHasWorkout =
    selectedDay.survivalFloorCleared ||
    selectedDay.workouts.length > 0 ||
    selectedDay.movements.length > 0;
  const selectedStatusBadge =
    selectedHasWorkout && selectedDay.dinnerSkipped
      ? {
          label: "Workout + Seal",
          cls: "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]",
        }
      : selectedIsRealActive
        ? {
            label: "Active",
            cls: "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]",
          }
        : selectedDay.restDay
          ? {
              label: "Rest Day",
              cls: "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--sys-accent)]",
            }
          : {
              label: "Unlogged",
              cls: "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]",
            };

  const selectedEma = weightTrend.emaByDate[selectedDate] ?? null;

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-5 pt-6 pb-24 space-y-5">
      {/* HEADER + WEEKLY REVIEW + 1-TAP AI BRIEF */}
      <header className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <h1 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5 min-w-0">
            <ScrollText size={18} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
            <span className="truncate">Hunter&apos;s Chronicle</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] truncate">
            28d history, lift curves &amp; muscle volume
          </p>
        </div>
        <div className="flex items-center flex-wrap gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              haptic("tick");
              playSystemPing();
              setDebriefOpen(true);
            }}
            className="h-8 px-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white hover:border-[var(--border-accent)] transition-colors inline-flex items-center gap-1 font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider whitespace-nowrap"
          >
            <FileText size={11} />
            <span>Weekly Review</span>
          </button>
          <button
            type="button"
            onClick={handleCopyAiBrief}
            className="h-8 px-2 rounded-xl border transition-opacity hover:opacity-90 inline-flex items-center gap-1 font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider whitespace-nowrap"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.14)",
              borderColor: "rgba(var(--sys-rgb), 0.42)",
              color: "var(--sys-accent)",
            }}
          >
            <Copy size={11} />
            <span>AI Brief</span>
          </button>
        </div>
      </header>

      {/* SECTION 1: 14-DAY COMPLIANCE STRIP */}
      <section className="rounded-2xl monarch-card p-4 space-y-3 min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
          <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            14-Day Compliance
          </p>
          <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
            {adherence.startDate.slice(5)} -&gt; {adherence.endDate.slice(5)} ({adherence.windowDays}d)
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span>WORKOUTS</span>
              <Dumbbell size={11} style={{ color: "var(--sys-accent)" }} />
            </div>
            <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
              {adherence.workoutsCount}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {adherence.readingHitDays}/{adherence.windowDays}d read floor
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span>PROTEIN HIT</span>
              <Flame
                size={11}
                className={adherence.loggedDays === 0 ? "text-[var(--text-muted)]" : "text-[#4ade80]"}
              />
            </div>
            <div
              className={`text-base font-bold mt-0.5 ${
                adherence.loggedDays === 0 ? "text-[var(--text-muted)]" : "text-[#4ade80]"
              }`}
            >
              {adherence.loggedDays === 0 ? "--" : `${adherence.proteinHitRatePct}%`}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {adherence.loggedDays === 0
                ? "0 logged days"
                : `${adherence.proteinHitDays}/${adherence.windowDays}d floor hit`}
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span>OMAD SEAL</span>
              <ShieldCheck
                size={11}
                className={adherence.loggedDays === 0 ? "text-[var(--text-muted)]" : "text-[#c4b5fd]"}
              />
            </div>
            <div
              className={`text-base font-bold mt-0.5 ${
                adherence.loggedDays === 0 ? "text-[var(--text-muted)]" : "text-[#c4b5fd]"
              }`}
            >
              {adherence.loggedDays === 0 ? "--" : `${adherence.omadSealRatePct}%`}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              {adherence.loggedDays === 0
                ? "0 logged days"
                : `${adherence.omadSealedDays}/${adherence.windowDays}d sealed`}
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span>AVG EFF STEPS</span>
              <Footprints size={11} className="text-[#fbbf24]" />
            </div>
            <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
              {adherence.avgEffectiveSteps.toLocaleString("en-US")}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] truncate">
              raw: {adherence.avgRawSteps.toLocaleString("en-US")}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: INTERACTIVE 28-DAY CHRONICLE CALENDAR + INSPECTOR */}
      <section className="rounded-2xl monarch-card p-4 space-y-4 min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
          <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            28-Day Chronicle Grid
          </p>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[9px] font-mono text-[var(--text-muted)] min-w-0">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-[#22c55e]/60" /> W+Seal
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-xs"
                style={{ backgroundColor: "rgba(var(--sys-rgb), 0.65)" }}
              />{" "}
              Active
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-xs"
                style={{ backgroundColor: "rgba(var(--sys-rgb), 0.28)" }}
              />{" "}
              Rest
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {last28Days.map((cell) => {
            const isSelected = cell.key === selectedDate;
            const isToday = cell.key === todayKey;
            const isActiveCell = !(cell.workout && cell.seal) && cell.realActive;
            const isRestCell = !(cell.workout && cell.seal) && !cell.realActive && cell.restOnly;
            const colorCls =
              cell.workout && cell.seal
                ? "bg-[#22c55e]/20 border-[#22c55e]/50 text-[#4ade80]"
                : isActiveCell || isRestCell
                  ? ""
                  : `bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)] ${
                      cell.isPreEpoch ? "opacity-50" : ""
                    }`;
            const cellStyle = isActiveCell
              ? {
                  backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                  borderColor: "rgba(var(--sys-rgb), 0.5)",
                  color: "var(--sys-accent)",
                }
              : isRestCell
                ? {
                    backgroundColor: "rgba(var(--sys-rgb), 0.09)",
                    borderColor: "rgba(var(--sys-rgb), 0.3)",
                    color: "var(--sys-accent)",
                  }
                : undefined;
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => {
                  haptic("tick");
                  setOverrideDate(cell.key);
                }}
                aria-label={`Inspect ${cell.key}`}
                aria-pressed={isSelected}
                style={cellStyle}
                className={`relative h-8 min-w-0 rounded-lg border flex items-center justify-center font-mono tabular-nums text-[10px] transition-all ${colorCls} ${
                  isSelected
                    ? "ring-2 ring-[var(--sys-accent)] ring-offset-1 ring-offset-[var(--surface-0)]"
                    : "hover:border-[var(--border-accent)]"
                }`}
              >
                {cell.key.slice(8)}
                {isToday && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#fbbf24]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* INLINE DAY INSPECTOR */}
        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-[family-name:var(--font-rajdhani)] text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  {formatDateHeading(selectedDate, todayKey)}
                </h2>
                <span className="font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                  {selectedDate}
                </span>
              </div>
            </div>
            <span
              className={`shrink-0 px-2 py-0.5 rounded-full border font-mono text-[10px] ${selectedStatusBadge.cls}`}
            >
              {selectedStatusBadge.label}
            </span>
          </div>

          {/* Selected Day Vitals */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono tabular-nums">
            <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
              <div className="text-[9px] text-[var(--text-muted)] flex items-center gap-1">
                <Scale size={10} style={{ color: "var(--sys-accent)" }} /> WT
              </div>
              <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5 truncate">
                {selectedDay.scaleWeightKg ? `${selectedDay.scaleWeightKg}kg` : "-"}
              </div>
              {selectedEma !== null && (
                <div className="text-[9px] text-[var(--text-muted)] truncate">
                  ema {selectedEma}
                </div>
              )}
            </div>

            <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
              <div className="text-[9px] text-[var(--text-muted)] flex items-center gap-1">
                <Moon size={10} className="text-[#c4b5fd]" /> SLEEP
              </div>
              <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5 truncate">
                {selectedDay.sleepHours ? `${selectedDay.sleepHours}h` : "-"}
              </div>
              <div className="text-[9px] text-[var(--text-muted)] truncate">
                {selectedDay.waterLiters ? `${selectedDay.waterLiters}L H2O` : "H2O -"}
              </div>
            </div>

            <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
              <div className="text-[9px] text-[var(--text-muted)] flex items-center gap-1">
                <Footprints size={10} className="text-[#4ade80]" /> STEPS
              </div>
              <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5 truncate">
                {selectedSteps.effectiveSteps > 0
                  ? selectedSteps.effectiveSteps.toLocaleString("en-US")
                  : "-"}
              </div>
              {selectedSteps.sportStepEquiv > 0 ? (
                <div className="text-[9px] text-[var(--text-muted)] truncate">
                  {selectedSteps.rawSteps.toLocaleString("en-US")}+
                  {selectedSteps.sportStepEquiv.toLocaleString("en-US")}
                </div>
              ) : (
                <div className="text-[9px] text-[var(--text-muted)] truncate">raw</div>
              )}
            </div>

            <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
              <div className="text-[9px] text-[var(--text-muted)] flex items-center gap-1">
                <BookOpen size={10} className="text-[#fbbf24]" /> READ
              </div>
              <div className="text-xs font-bold text-[var(--text-primary)] mt-0.5 truncate">
                {selectedReadingPages > 0 ? `${selectedReadingPages}p` : "-"}
              </div>
              <div className="text-[9px] text-[var(--text-muted)] truncate">
                {(selectedDay.readingLogs ?? []).length} log(s)
              </div>
            </div>
          </div>

          {/* Workouts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
                <Dumbbell size={12} style={{ color: "var(--sys-accent)" }} /> Workouts (
                {selectedDay.workouts.length})
              </p>
              {selectedDay.survivalFloorCleared &&
                selectedDay.workouts.length === 0 && (
                  <span className="font-mono text-[10px] text-[#4ade80]">
                    5m No-Skip Floor Cleared
                  </span>
                )}
            </div>

            {selectedDay.workouts.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)] px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                {selectedDay.survivalFloorCleared
                  ? "5m No-Skip survival floor logged."
                  : "No gate workouts logged on this date."}
              </p>
            ) : (
              <div className="space-y-2">
                {selectedDay.workouts.map((wo) => {
                  const isExpanded = !collapsedWorkouts[wo.id];
                  const eff = effortStyle(wo.effort);
                  const splitLabel = formatSplitTitle(
                    normalizeSplitId(wo.split as unknown as string)
                  );
                  const arenaLabel = formatArenaTitle(wo.arena);
                  const hasExercises = (wo.exercises?.length ?? 0) > 0;
                  const hasLegacyBench =
                    !hasExercises &&
                    Boolean(wo.benchWeightKg && wo.benchWeightKg > 0 && wo.benchReps);

                  return (
                    <div
                      key={wo.id}
                      className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 p-3 hover:bg-[var(--surface-2)]/40 transition-colors">
                        <button
                          type="button"
                          onClick={() => toggleWorkoutExpanded(wo.id)}
                          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                {splitLabel}
                              </span>
                              <span className="text-[10px] text-[var(--text-muted)]">
                                - {arenaLabel}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded border font-mono text-[9px] ${eff.className}`}
                              >
                                {eff.label}
                              </span>
                            </div>
                            <div className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] mt-0.5">
                              {wo.setsCompleted} sets
                              {wo.durationMin ? ` · ${wo.durationMin}m` : ""}
                              {wo.tonnageKg ? ` · ${wo.tonnageKg.toLocaleString("en-US")} kg` : ""}
                              {` · +${wo.xpAwarded} XP`}
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp
                              size={14}
                              className="text-[var(--text-muted)] shrink-0"
                            />
                          ) : (
                            <ChevronDown
                              size={14}
                              className="text-[var(--text-muted)] shrink-0"
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            haptic("tick");
                            if (confirmDeleteWorkoutId !== wo.id) {
                              setConfirmDeleteWorkoutId(wo.id);
                              playSystemPing();
                              return;
                            }
                            setConfirmDeleteWorkoutId(null);
                            store.removeWorkoutEntry(selectedDate, wo.id);
                            playSystemPing();
                            addToast({ title: "WORKOUT REMOVED", variant: "info" });
                          }}
                          aria-label={
                            confirmDeleteWorkoutId === wo.id
                              ? `Confirm delete ${splitLabel}`
                              : `Delete ${splitLabel}`
                          }
                          title={
                            confirmDeleteWorkoutId === wo.id
                              ? "Tap again to permanently remove workout"
                              : "Delete workout"
                          }
                          className={`shrink-0 h-7 px-2 rounded-lg border flex items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                            confirmDeleteWorkoutId === wo.id
                              ? "bg-[#ef4444]/20 border-[#ef4444]/50 text-[#fca5a5]"
                              : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[#fca5a5] hover:border-[#ef4444]/40"
                          }`}
                        >
                          <Trash2 size={12} />
                          {confirmDeleteWorkoutId === wo.id && <span>Confirm?</span>}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="px-3 pb-3 pt-1 border-t border-[var(--border-subtle)] space-y-2">
                          {hasExercises ? (
                            wo.exercises!.map((ex) => {
                              const sets = ex.sets ?? [];
                              let topW = 0;
                              let topR = 0;
                              let bestScore = -1;
                              for (const s of sets) {
                                const sc =
                                  s.weightKg > 0
                                    ? epley1Rm(s.weightKg, s.reps)
                                    : s.reps;
                                if (sc > bestScore) {
                                  bestScore = sc;
                                  topW = s.weightKg;
                                  topR = s.reps;
                                }
                              }
                              const topLabel =
                                topR > 0
                                  ? topW > 0
                                    ? `${topW}kg x ${topR}`
                                    : `BW x ${topR}`
                                  : "Logged";
                              return (
                                <div
                                  key={ex.key}
                                  className="p-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] space-y-1"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                                        {ex.name}
                                        {ex.swapped ? " (Swap)" : ""}
                                      </p>
                                      <p className="text-[9px] text-[var(--text-muted)]">
                                        {ex.muscleGroup}
                                      </p>
                                    </div>
                                    <div className="shrink-0 text-right font-mono tabular-nums text-[10px]">
                                      <span className="font-semibold" style={{ color: "var(--sys-accent)" }}>
                                        {topLabel}
                                      </span>
                                      {ex.tonnageKg > 0 && (
                                        <span className="text-[var(--text-muted)]">
                                          {" "}
                                          · {Math.round(ex.tonnageKg)}kg
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {sets.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {sets.map((s) => (
                                        <span
                                          key={s.setNumber}
                                          className="px-1.5 py-0.5 rounded bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-[9px] text-[var(--text-secondary)]"
                                        >
                                          S{s.setNumber}:{" "}
                                          {s.weightKg > 0
                                            ? `${s.weightKg}x${s.reps}`
                                            : `BWx${s.reps}`}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          ) : hasLegacyBench ? (
                            <div className="p-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-between font-mono tabular-nums text-[11px]">
                              <span className="text-[var(--text-primary)]">
                                Flat Barbell Bench Press
                              </span>
                              <span style={{ color: "var(--sys-accent)" }}>
                                {wo.benchWeightKg}kg x {wo.benchReps} (e1RM{" "}
                                {wo.e1rm ??
                                  epley1Rm(wo.benchWeightKg!, wo.benchReps!)}
                                kg)
                              </span>
                            </div>
                          ) : (
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Completed {wo.setsCompleted} sets ({eff.label}).
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Movements */}
          <div className="space-y-1.5">
            <p className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
              <Activity size={12} className="text-[#4ade80]" /> Movements (
              {selectedDay.movements.length})
            </p>
            {selectedDay.movements.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)] px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                No cardio/sport sessions logged on this date.
              </p>
            ) : (
              <div className="space-y-1.5">
                {selectedDay.movements.map((mv) => (
                  <div
                    key={mv.id}
                    className="px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--text-primary)] truncate">
                        {mv.label}
                      </p>
                      <p className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
                        +{computeMovementBossDamage(mv.kind).toLocaleString()} DMG · +{mv.xpAwarded} XP
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        haptic("tick");
                        store.removeMovementEntry(selectedDate, mv.id);
                        playSystemPing();
                        addToast({ title: "MOVEMENT REMOVED", variant: "info" });
                      }}
                      aria-label={`Delete ${mv.label}`}
                      className="shrink-0 h-7 w-7 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[#fca5a5] hover:border-[#ef4444]/40 transition-colors"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Meals */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
                <Utensils size={12} className="text-[#fbbf24]" /> Meals (
                {selectedDay.foods.length})
              </p>
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-[10px]">
                <span className="text-[var(--text-secondary)]">
                  {Math.round(selectedTotals.kcal)} kcal ·{" "}
                  {Math.round(selectedTotals.proteinG)}g P
                </span>
                {selectedDay.dinnerSkipped && (
                  <span className="px-1.5 py-0.5 rounded bg-[#8b5cf6]/20 border border-[#8b5cf6]/40 text-[#c4b5fd] text-[9px]">
                    SEALED
                  </span>
                )}
              </div>
            </div>

            {selectedDay.foods.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)] px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                No meals logged on this date.
              </p>
            ) : (
              <div className="space-y-1.5">
                {selectedDay.foods.map((food) => (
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
                        {Math.round(food.proteinG)}P /{" "}
                        {Math.round(food.carbsG ?? 0)}C /{" "}
                        {Math.round(food.fatG ?? 0)}F · {Math.round(food.kcal)} kcal
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        haptic("tick");
                        store.removeFoodEntry(selectedDate, food.id);
                        playSystemPing();
                        addToast({ title: "MEAL REMOVED", variant: "info" });
                      }}
                      aria-label={`Delete ${food.label}`}
                      className="shrink-0 h-7 w-7 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)] hover:text-[#fca5a5] hover:border-[#ef4444]/40 transition-colors"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Reading Logs (shown when logged) */}
          {(selectedDay.readingLogs?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <p className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] flex items-center gap-1.5">
                <BookOpen size={12} className="text-[#fbbf24]" /> Reading (
                {selectedReadingPages}p)
              </p>
              <div className="space-y-1">
                {selectedDay.readingLogs!.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[var(--text-primary)] truncate">
                      {entry.bookTitle}
                    </span>
                    <span className="font-mono tabular-nums text-[10px] text-[#fbbf24] shrink-0">
                      p.{entry.fromPage} -&gt; {entry.toPage} (+{entry.pagesDelta}p)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 3: STRENGTH PROGRESSION CURVES */}
      <section className="rounded-2xl monarch-card p-4 space-y-3 min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p
              className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5"
              style={{ color: "var(--sys-accent)" }}
            >
              <TrendingUp size={13} /> Strength e1RM Curves
            </p>
            {activeExerciseMeta && (
              <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {activeExerciseMeta.name} ({activeExerciseMeta.muscleGroup})
              </p>
            )}
          </div>
          {exerciseStats && (
            <div className="shrink-0 text-right font-mono tabular-nums">
              <div className="text-xs font-bold text-[#4ade80]">
                Peak {exerciseStats.max} kg
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                Latest {exerciseStats.latest.bestE1rm} · Min {exerciseStats.min}
              </div>
            </div>
          )}
        </div>

        {trackedExercises.length === 0 ? (
          <div className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] px-4 py-6 text-center text-xs text-[var(--text-secondary)]">
            Complete a workout inside Combat HUD to track lift e1RM curves.
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {trackedExercises.map((ex) => {
                const isActive = ex.key === activeExerciseKey;
                return (
                  <button
                    key={ex.key}
                    type="button"
                    onClick={() => {
                      haptic("tick");
                      setSelectedExerciseKey(ex.key);
                    }}
                    className={`shrink-0 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition-colors ${
                      isActive
                        ? ""
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                    style={
                      isActive
                        ? {
                            backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                            borderColor: "rgba(var(--sys-rgb), 0.55)",
                            color: "var(--sys-accent)",
                          }
                        : undefined
                    }
                  >
                    <span>{ex.name}</span>
                    <span className="ml-1.5 font-mono tabular-nums text-[10px] opacity-75">
                      {ex.sessions}x
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
              <LiftProgressionChart points={exerciseHistory} height={140} />
            </div>

            {exerciseStats && (
              <div className="space-y-1">
                {exerciseStats.recent.map((pt, idx) => {
                  const eff = effortStyle(pt.effort);
                  return (
                    <div
                      key={`${pt.date}-${pt.timeIso}-${idx}`}
                      className="px-3 py-1.5 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0 font-mono tabular-nums">
                        <span className="text-[var(--text-muted)] shrink-0">
                          {pt.date.slice(5)}
                        </span>
                        <span className="text-[var(--text-primary)] truncate">
                          {pt.topSetLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                        <span className="text-[10px]" style={{ color: "var(--sys-accent)" }}>
                          {pt.bestE1rm}kg
                        </span>
                        {pt.effort && (
                          <span
                            className={`px-1.5 py-0.2 rounded border text-[9px] ${eff.className}`}
                          >
                            {eff.label}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      {/* SECTION 4: WEEKLY MUSCLE-GROUP VOLUME */}
      <section className="rounded-2xl monarch-card p-4 space-y-3 min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
          <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            Weekly Muscle Volume
          </p>
          <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
            {weeklyVolume.weekStart.slice(5)} -&gt; {weeklyVolume.weekEnd.slice(5)} ·{" "}
            {weeklyVolume.totalSets} sets
          </span>
        </div>

        <div
          className={`px-3 py-2 rounded-xl border text-[11px] leading-snug ${
            weeklyVolume.laggingMuscles.length > 0
              ? "bg-[#f59e0b]/10 border-[#f59e0b]/35 text-[#fcd34d]"
              : "bg-[#22c55e]/10 border-[#22c55e]/35 text-[#4ade80]"
          }`}
        >
          {weeklyVolume.laggingMuscles.length > 0
            ? `Priority for FB+ / U+L: ${weeklyVolume.laggingMuscles.join(", ")}`
            : "All 10 muscle groups are within target weekly set volume."}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {weeklyVolume.buckets.map((bucket) => {
            const barClass =
              bucket.status === "optimal"
                ? "progress-green"
                : bucket.status === "high"
                  ? "progress-blue"
                  : "progress-gold";
            const textColor =
              bucket.status === "optimal"
                ? "text-[#4ade80]"
                : bucket.status === "high"
                  ? ""
                  : "text-[#fcd34d]";
            return (
              <div
                key={bucket.muscle}
                className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1.5 min-w-0"
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {bucket.muscle}
                  </span>
                  <span
                    className={`font-mono tabular-nums text-[10px] font-semibold shrink-0 ${textColor}`}
                    style={
                      bucket.status === "high"
                        ? { color: "var(--sys-accent)" }
                        : undefined
                    }
                  >
                    {bucket.sets} / {bucket.targetMin}-{bucket.targetMax}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                  <div
                    className={`h-full ${barClass} transition-all duration-300`}
                    style={{ width: `${Math.max(bucket.sets > 0 ? 6 : 0, bucket.pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <WeeklyDebriefModal
        open={debriefOpen}
        onClose={() => setDebriefOpen(false)}
      />
    </div>
  );
}
