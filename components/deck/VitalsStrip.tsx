"use client";

import { useState, useEffect } from "react";
import {
  Footprints,
  Beef,
  Flame,
  BookOpen,
  Droplets,
  Sparkles,
  Pill,
  Moon,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import { getDailyTotals, questFloorProteinG } from "@/lib/store/selectors";
import { dispatchCue, haptic } from "@/lib/sounds";

export type DailyTotals = ReturnType<typeof getDailyTotals>;

export interface VitalsStripProps {
  effectiveSteps: number;
  rawSteps: number;
  sportStepEquiv: number;
  stepTarget: number;
  hcStepsLive?: boolean;
  swimBeforeLiftViolation?: boolean;
  totals: DailyTotals;
  todayPages: number;
  readingMin: number;
  readingDmg: number;
  waterLiters: number;
  waterDone: boolean;
  electrolytesDone: boolean;
  creatineDone: boolean;
  sleepHours: number | null;
  sleepDebtHours7d: number;
  hasHighSodiumLink?: boolean;
  currentHour: number;
  onOpenSteps: () => void;
  onOpenFuel: () => void;
  onOpenReading: () => void;
  onOpenReadiness: () => void;
  onStepWater: (delta?: number) => void;
  onToggleRitual: (kind: "water" | "electrolytes" | "creatine") => void;
}

export function VitalsStrip({
  effectiveSteps,
  sportStepEquiv,
  stepTarget,
  hcStepsLive = false,
  swimBeforeLiftViolation = false,
  totals,
  todayPages,
  readingMin,
  readingDmg,
  waterLiters,
  waterDone,
  electrolytesDone,
  creatineDone,
  sleepHours,
  sleepDebtHours7d,
  hasHighSodiumLink = false,
  currentHour,
  onOpenSteps,
  onOpenFuel,
  onOpenReading,
  onOpenReadiness,
  onStepWater,
  onToggleRitual,
}: VitalsStripProps) {
  const [recentWaterStep, setRecentWaterStep] = useState(false);

  useEffect(() => {
    if (!recentWaterStep) return;
    const t = setTimeout(() => setRecentWaterStep(false), 5000);
    return () => clearTimeout(t);
  }, [recentWaterStep]);

  const isLateNight = currentHour >= 22 || currentHour < 4;
  const stepRatio = Math.max(0, Math.min(1, effectiveSteps / Math.max(1, stepTarget)));
  const stepsMet = effectiveSteps >= stepTarget;

  const floorP = questFloorProteinG(totals.targetProteinG);
  const proteinRatio = Math.max(
    0,
    Math.min(1, totals.proteinG / Math.max(1, totals.targetProteinG))
  );
  const proteinFloorTickPct = Math.max(
    0,
    Math.min(100, Math.round((floorP / Math.max(1, totals.targetProteinG)) * 100))
  );
  const proteinMet = totals.proteinG >= floorP;
  const proteinBehindWarn =
    !proteinMet &&
    currentHour >= 13 &&
    currentHour < 22 &&
    totals.proteinG < Math.max(110, totals.targetProteinG - 55);

  const kcalRatio = Math.max(
    0,
    Math.min(1, totals.kcal / Math.max(1, totals.targetKcal))
  );
  const isOverKcal = totals.kcal > totals.targetKcal + 150;
  const isLowFat = totals.fatG < 50 && totals.kcal >= 800;
  const isUnderCrashFloor =
    totals.kcal > 0 && totals.kcal < totals.crashFloorKcal;
  const fuelAmberWarning = !isOverKcal && (isLowFat || isUnderCrashFloor);

  const readRatio = Math.max(
    0,
    Math.min(1, todayPages / Math.max(1, readingMin))
  );
  const readMet = todayPages >= readingMin;

  const sleepWarn =
    (sleepHours !== null && sleepHours < 6.0) || sleepDebtHours7d >= 3.5;

  const handleWaterTap = () => {
    haptic("tap");
    dispatchCue("system_ping");
    if (waterLiters >= 4 && !isLateNight) {
      onStepWater(-1);
      setRecentWaterStep(false);
    } else {
      onStepWater(1);
      setRecentWaterStep(true);
    }
  };

  return (
    <section data-testid="vitals-strip" className="space-y-2">
      {/* 2x2 KPI Grid: 56px tile height x 2 + 8px gap = 120px total */}
      <div className="grid grid-cols-2 gap-2">
        {/* Tile 1: STEPS & SPORT */}
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenSteps();
          }}
          className="sys-panel flex min-h-[56px] flex-col justify-between rounded-xl px-2.5 py-2 text-left transition active:scale-[0.99]"
        >
          <div className="flex w-full items-center justify-between gap-1.5">
            <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
              <Footprints className="h-3 w-3 text-[var(--sys-accent-text,var(--sys-accent))]" />
              STEPS &amp; SPORT
            </span>
            <span
              className={`pointer-events-none shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                swimBeforeLiftViolation
                  ? "bg-amber-500/20 text-amber-200"
                  : hcStepsLive
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-white/10 text-[var(--text-3)]"
              }`}
            >
              {swimBeforeLiftViolation
                ? "Swim 0.5x"
                : hcStepsLive
                  ? "HC 7/7"
                  : "Manual"}
            </span>
          </div>

          <div className="mt-1 flex w-full items-baseline justify-between gap-1">
            <span className="font-mono text-[13px] font-extrabold tabular-nums text-[var(--text-1)]">
              {effectiveSteps.toLocaleString()}
            </span>
            <span className="truncate font-mono text-[10px] text-[var(--text-3)]">
              /{Math.round(stepTarget / 1000)}k
              {sportStepEquiv > 0
                ? ` (+${Math.round(sportStepEquiv / 100) / 10}k sp)`
                : ""}
            </span>
          </div>

          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
              style={{
                transform: `scaleX(${stepRatio})`,
                background: stepsMet
                  ? "var(--success, #10b981)"
                  : "var(--sys-accent-text, var(--sys-accent))",
              }}
            />
          </div>
        </button>

        {/* Tile 2: PROTEIN */}
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenFuel();
          }}
          className="sys-panel flex min-h-[56px] flex-col justify-between rounded-xl px-2.5 py-2 text-left transition active:scale-[0.99]"
        >
          <div className="flex w-full items-center justify-between gap-1.5">
            <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
              <Beef className="h-3 w-3 text-[var(--sys-accent-text,var(--sys-accent))]" />
              PROTEIN
            </span>
            <span
              className={`pointer-events-none shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                proteinMet
                  ? "bg-emerald-500/20 text-emerald-200"
                  : proteinBehindWarn
                    ? "bg-amber-500/20 text-amber-200"
                    : "bg-white/10 text-[var(--text-3)]"
              }`}
            >
              {proteinMet
                ? "Floor OK"
                : proteinBehindWarn
                  ? "Behind"
                  : totals.proteinG === 0
                    ? `Floor ${floorP}g`
                    : `${Math.max(0, floorP - totals.proteinG)}g to ${floorP}g`}
            </span>
          </div>

          <div className="mt-1 flex w-full items-baseline justify-between gap-1">
            <span className="font-mono text-[13px] font-extrabold tabular-nums text-[var(--text-1)]">
              {totals.proteinG}g
            </span>
            <span className="font-mono text-[10px] text-[var(--text-3)]">
              /{totals.targetProteinG}g
            </span>
          </div>

          <div className="relative mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
              style={{
                transform: `scaleX(${proteinRatio})`,
                background: proteinMet
                  ? "var(--success, #10b981)"
                  : proteinBehindWarn
                    ? "var(--warning, #f59e0b)"
                    : "var(--sys-accent-text, var(--sys-accent))",
              }}
            />
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white/55"
              style={{ left: `${proteinFloorTickPct}%` }}
            />
          </div>
        </button>

        {/* Tile 3: FUEL */}
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenFuel();
          }}
          className="sys-panel flex min-h-[56px] flex-col justify-between rounded-xl px-2.5 py-2 text-left transition active:scale-[0.99]"
        >
          <div className="flex w-full items-center justify-between gap-1.5">
            <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
              {fuelAmberWarning ? (
                <AlertTriangle className="h-3 w-3 text-amber-300" />
              ) : (
                <Flame className="h-3 w-3 text-[var(--sys-accent-text,var(--sys-accent))]" />
              )}
              FUEL
            </span>
            <span
              className={`pointer-events-none shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                isOverKcal
                  ? "bg-rose-500/20 text-rose-200"
                  : fuelAmberWarning
                    ? "bg-amber-500/20 text-amber-200"
                    : "bg-white/10 text-[var(--text-3)]"
              }`}
            >
              {isOverKcal
                ? `+${totals.kcal - totals.targetKcal}`
                : isLowFat
                  ? "Fat <50g"
                  : isUnderCrashFloor
                    ? `<${totals.crashFloorKcal} Floor`
                    : totals.fatG > 0
                      ? `${Math.round(totals.fatG)}g F`
                      : "Target"}
            </span>
          </div>

          <div className="mt-1 flex w-full items-baseline justify-between gap-1">
            <span className="font-mono text-[13px] font-extrabold tabular-nums text-[var(--text-1)]">
              {totals.kcal.toLocaleString()}
            </span>
            <span className="font-mono text-[10px] text-[var(--text-3)]">
              /{totals.targetKcal.toLocaleString()}
            </span>
          </div>

          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
              style={{
                transform: `scaleX(${kcalRatio})`,
                background: isOverKcal
                  ? "var(--danger, #f43f5e)"
                  : fuelAmberWarning
                    ? "var(--warning, #f59e0b)"
                    : "var(--sys-accent-text, var(--sys-accent))",
              }}
            />
          </div>
        </button>

        {/* Tile 4: READ (1-Tap ReadingSheet) */}
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenReading();
          }}
          className="sys-panel flex min-h-[56px] flex-col justify-between rounded-xl px-2.5 py-2 text-left transition active:scale-[0.99]"
        >
          <div className="flex w-full items-center justify-between gap-1.5">
            <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
              <BookOpen className="h-3 w-3 text-[var(--sys-accent-text,var(--sys-accent))]" />
              READ
            </span>
            <span
              className={`pointer-events-none shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                readMet
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "bg-white/10 text-[var(--text-3)]"
              }`}
            >
              {readMet ? `+${readingDmg} DMG · +15G` : "+5% Focus"}
            </span>
          </div>

          <div className="mt-1 flex w-full items-baseline justify-between gap-1">
            <span className="font-mono text-[13px] font-extrabold tabular-nums text-[var(--text-1)]">
              {todayPages}p
            </span>
            <span className="font-mono text-[10px] text-[var(--text-3)]">
              /{readingMin}p
            </span>
          </div>

          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full w-full origin-left rounded-full transition-transform duration-300 will-change-transform"
              style={{
                transform: `scaleX(${readRatio})`,
                background: readMet
                  ? "var(--success, #10b981)"
                  : "var(--sys-accent-text, var(--sys-accent))",
              }}
            />
          </div>
        </button>
      </div>

      {/* 44px Ritual Row: H2O / Salt-ORS / Creatine / Sleep */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={handleWaterTap}
          className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-1.5 font-mono text-[10px] font-bold transition ${
            waterDone
              ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--sys-accent-text,var(--sys-accent))]"
              : "border-white/12 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
          }`}
        >
          <Droplets className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            H2O {waterLiters}/4L
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onToggleRitual("electrolytes");
          }}
          className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-1.5 font-mono text-[10px] font-bold transition ${
            electrolytesDone
              ? "border-emerald-400/45 bg-emerald-500/18 text-emerald-100"
              : hasHighSodiumLink
                ? "border-amber-400/40 bg-amber-500/12 text-amber-200"
                : "border-white/12 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Salt/ORS</span>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onToggleRitual("creatine");
          }}
          className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-1.5 font-mono text-[10px] font-bold transition ${
            creatineDone
              ? "border-emerald-400/45 bg-emerald-500/18 text-emerald-100"
              : "border-white/12 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
          }`}
        >
          <Pill className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Creatine</span>
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onOpenReadiness();
          }}
          className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-1.5 font-mono text-[10px] font-bold transition ${
            sleepWarn
              ? "border-amber-400/45 bg-amber-500/18 text-amber-100"
              : sleepHours !== null
                ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.03] text-[var(--text-2)] hover:border-white/25"
          }`}
        >
          {sleepWarn ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          ) : (
            <Moon className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">
            {sleepHours !== null ? `${sleepHours.toFixed(1)}h` : "Sleep"}
          </span>
        </button>
      </div>

      {/* Transient 44px inline Undo Pill after Water Step */}
      {recentWaterStep && waterLiters > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] px-3 py-1">
          <span className="font-mono text-[11px] text-[var(--sys-accent-text,var(--sys-accent))]">
            Logged H2O ({waterLiters}/4L)
          </span>
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              onStepWater(-1);
              setRecentWaterStep(false);
            }}
            className="inline-flex min-h-[44px] min-w-[64px] items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 font-mono text-[11px] font-bold text-amber-200"
          >
            <RotateCcw className="h-3 w-3" />
            Undo
          </button>
        </div>
      )}
    </section>
  );
}
