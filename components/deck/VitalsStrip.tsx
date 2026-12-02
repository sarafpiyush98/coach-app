"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Droplets, Moon, Pill, Zap } from "lucide-react";
import { SheetModal } from "@/components/deck/DeckModals";
import { useSystemFxStore } from "@/components/ui/system-fx";
import { useToastStore } from "@/components/ui/system-toast";
import { useMonarchStore, type DayRecord } from "@/lib/monarch-store";
import { playSystemPing } from "@/lib/sounds";

/** Top 3 Vitals cards (Steps/Movement, Protein, Calories) and 4-item daily Rituals strip. */
export function VitalsStrip({
  todayKey,
  today,
  totals,
  rawSteps,
  sportStepEquiv,
  effectiveSteps,
  stepTarget,
  onOpenSteps,
  onOpenFuel,
  onToggleRitual,
}: {
  todayKey: string;
  today: DayRecord;
  totals: {
    kcal: number;
    proteinG: number;
    targetKcal: number;
    targetProteinG: number;
  };
  rawSteps: number;
  sportStepEquiv: number;
  effectiveSteps: number;
  stepTarget: number;
  onOpenSteps: () => void;
  onOpenFuel: () => void;
  onToggleRitual: (
    kind: "water" | "electrolytes" | "creatine",
    label: string,
    coords?: { x?: number; y?: number }
  ) => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const spawnFloat = useSystemFxStore((s) => s.spawnFloat);
  const [sleepSheetOpen, setSleepSheetOpen] = useState(false);

  const waterLiters = today.waterLiters ?? (today.waterDone ? 4 : 0);
  const stepPct = Math.min(100, Math.round((effectiveSteps / Math.max(stepTarget, 1)) * 100));
  const proteinPct = Math.min(100, Math.round((totals.proteinG / totals.targetProteinG) * 100));
  const kcalPct = Math.min(100, Math.round((totals.kcal / totals.targetKcal) * 100));
  const overKcal = totals.kcal > totals.targetKcal + 150;

  function handleStepWater(coords?: { x?: number; y?: number }) {
    const res = store.stepWaterLiters(1);
    playSystemPing();
    if (res.waterDone && res.xpAwarded > 0) {
      spawnFloat({
        text: `+${res.xpAwarded} XP`,
        tone: "green",
        x: coords?.x,
        y: coords?.y,
      });
      addToast({
        title: `4L WATER LOCKED (+${res.xpAwarded} XP)`,
        variant: "success",
        duration: 1600,
      });
    }
  }

  return (
    <>
      {/* TODAY'S VITALS STRIP */}
      <section className="grid grid-cols-3 gap-2">
        <button
          onClick={onOpenSteps}
          className="rounded-2xl sys-panel p-3 sm:p-3.5 text-left hover:border-[var(--border-accent)] transition-colors min-w-0 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <span className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--sys-accent)] truncate">
              MARCH
            </span>
            {today.hcStepsLive && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#22c55e] shadow-[0_0_6px_rgba(34,197,94,0.75)] shrink-0"
                title="Live Health Connect telemetry"
              />
            )}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1 min-w-0 overflow-hidden">
            <span className="font-mono tabular-nums text-sm sm:text-base font-semibold text-[var(--text-primary)] shrink-0">
              {effectiveSteps.toLocaleString()}
            </span>
            <span className="font-mono text-[10px] sm:text-[11px] text-[var(--text-muted)] truncate">
              / {Math.round(stepTarget / 1000)}k
            </span>
          </div>
          {sportStepEquiv > 0 && (
            <p className="mt-0.5 font-mono text-[9px] text-[var(--sys-accent)] truncate opacity-90">
              Raw {(rawSteps / 1000).toFixed(1)}k + {(sportStepEquiv / 1000).toFixed(1)}k sport
            </p>
          )}
          <div className="mt-2.5 h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${stepPct > 0 ? "mana-bar-fill " : ""}${
                effectiveSteps >= 10000 ? "progress-green" : "progress-blue"
              }`}
              style={{ width: `${stepPct}%` }}
            />
          </div>
        </button>

        <button
          onClick={onOpenFuel}
          className="rounded-2xl sys-panel p-3 sm:p-3.5 text-left hover:border-[var(--border-accent)] transition-colors min-w-0 overflow-hidden"
        >
          <span className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--sys-accent)] block truncate">
            PROTEIN
          </span>
          <div className="mt-1.5 flex items-baseline gap-1 min-w-0 overflow-hidden">
            <span className="font-mono tabular-nums text-sm sm:text-base font-semibold text-[var(--text-primary)] shrink-0">
              {totals.proteinG}g
            </span>
            <span className="font-mono text-[10px] sm:text-[11px] text-[var(--text-muted)] truncate">
              / {totals.targetProteinG}g
            </span>
          </div>
          <div className="mt-2.5 h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${proteinPct > 0 ? "mana-bar-fill " : ""}${
                totals.proteinG >= totals.targetProteinG - 20 ? "progress-green" : "progress-blue"
              }`}
              style={{ width: `${proteinPct}%` }}
            />
          </div>
        </button>

        <button
          onClick={onOpenFuel}
          className="rounded-2xl sys-panel p-3 sm:p-3.5 text-left hover:border-[var(--border-accent)] transition-colors min-w-0 overflow-hidden"
        >
          <span className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--sys-accent)] block truncate">
            FUEL
          </span>
          <div className="mt-1.5 flex items-baseline gap-1 min-w-0 overflow-hidden">
            <span className="font-mono tabular-nums text-sm sm:text-base font-semibold text-[var(--text-primary)] shrink-0">
              {totals.kcal}
            </span>
            <span className="font-mono text-[10px] sm:text-[11px] text-[var(--text-muted)] truncate">
              / {totals.targetKcal}
            </span>
          </div>
          <div className="mt-2.5 h-1 rounded-full bg-[var(--surface-0)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${kcalPct > 0 ? "mana-bar-fill " : ""}${
                overKcal ? "progress-red" : "progress-blue"
              }`}
              style={{ width: `${kcalPct}%` }}
            />
          </div>
        </button>
      </section>

      {/* DAILY OMAD & HYDRATION RITUALS STRIP */}
      <section className="grid grid-cols-4 gap-1.5">
        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) => handleStepWater({ x: e.clientX, y: e.clientY })}
          className={`h-9 px-1 sm:px-2 rounded-xl border text-[10.5px] sm:text-[11px] font-medium inline-flex items-center justify-center gap-1 min-w-0 overflow-hidden transition-colors ${
            waterLiters >= 4
              ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80]"
              : waterLiters > 0
                ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                : "bg-[var(--surface-1)]/90 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Droplets size={12} className="shrink-0" />
          <span className="font-mono truncate">{waterLiters}/4L</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) =>
            onToggleRitual("electrolytes", "Electrolytes", { x: e.clientX, y: e.clientY })
          }
          className={`h-9 px-1 sm:px-2 rounded-xl border text-[10.5px] sm:text-[11px] font-medium inline-flex items-center justify-center gap-1 min-w-0 overflow-hidden transition-colors ${
            today.electrolytesDone
              ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
              : "bg-[var(--surface-1)]/90 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Zap size={12} className="shrink-0" />
          <span className="truncate">Salt/ORS</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.94 }}
          onClick={(e) =>
            onToggleRitual("creatine", "Creatine 5g", { x: e.clientX, y: e.clientY })
          }
          className={`h-9 px-1 sm:px-2 rounded-xl border text-[10.5px] sm:text-[11px] font-medium inline-flex items-center justify-center gap-1 min-w-0 overflow-hidden transition-colors ${
            today.creatineDone
              ? "bg-[#8b5cf6]/18 border-[#8b5cf6]/45 text-[#c4b5fd]"
              : "bg-[var(--surface-1)]/90 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Pill size={12} className="shrink-0" />
          <span className="truncate">Creatine</span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.94 }}
          type="button"
          onClick={() => setSleepSheetOpen(true)}
          className={`h-9 px-1 sm:px-2 rounded-xl border text-[10.5px] sm:text-[11px] font-mono inline-flex items-center justify-center gap-1 min-w-0 overflow-hidden transition-colors ${
            today.sleepHours && today.sleepHours < 5.5
              ? "bg-[#f59e0b]/15 border-[#f59e0b]/40 text-[#fbbf24]"
              : today.sleepHours
                ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                : "bg-[var(--surface-1)]/90 border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
          title="Tap to log or override sleep hours"
        >
          <Moon size={12} className="shrink-0" />
          <span className="truncate">{today.sleepHours ? `${today.sleepHours}h` : "Sleep"}</span>
        </motion.button>
      </section>

      {/* BOTTOM SHEET: MANUAL SLEEP OVERRIDE */}
      <SheetModal
        open={sleepSheetOpen}
        onClose={() => setSleepSheetOpen(false)}
        title="Manual sleep log"
      >
        <p className="text-xs text-[var(--text-secondary)]">
          Log last night&apos;s sleep hours manually (under 5.5h triggers Beru Low Mana recovery guard).
        </p>
        <div className="grid grid-cols-3 gap-2 font-mono text-xs">
          {(
            [
              { label: "<5h (4.5)", value: 4.5 },
              { label: "5.5h", value: 5.5 },
              { label: "6.5h", value: 6.5 },
              { label: "7.5h", value: 7.5 },
              { label: "8h+ (8.0)", value: 8.0 },
              { label: "Clear", value: null },
            ] as Array<{ label: string; value: number | null }>
          ).map((opt) => {
            const active =
              opt.value === null ? !today.sleepHours : today.sleepHours === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => {
                  store.setManualSleepHours(opt.value, todayKey);
                  playSystemPing();
                  setSleepSheetOpen(false);
                }}
                className={`py-2.5 px-2 rounded-xl border font-medium transition-colors ${
                  active
                    ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent)]"
                    : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--surface-3)]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </SheetModal>
    </>
  );
}
