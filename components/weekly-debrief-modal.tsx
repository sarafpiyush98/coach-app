"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  Copy,
  Check,
  ShieldAlert,
  Sparkles,
  SlidersHorizontal,
  Lock,
} from "lucide-react";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { useMonarchStore } from "@/lib/monarch-store";
import { useTodayKey } from "@/lib/use-today-key";
import { computeWeeklyDebrief } from "@/lib/store/selectors";
import {
  computeAdaptiveTdeeCheckin,
  recomputeWeightTrend,
} from "@/lib/weight-engine";
import { computeAuthoritativeReadinessAndFatigue } from "@/lib/boss-engine";
import {
  buildAiCoachBrief,
  computeStealthEnduranceReadiness,
} from "@/lib/analytics-engine";
import { haptic, playQuestComplete } from "@/lib/sounds";
import { useToastStore } from "@/components/ui/system-toast";

export interface WeeklyDebriefModalProps {
  open: boolean;
  onClose: () => void;
  onDismiss?: () => void;
}

export function WeeklyDebriefModal({
  open,
  onClose,
  onDismiss,
}: WeeklyDebriefModalProps) {
  useModalBackDismiss(open, onClose);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="sys-modal-scrim fixed inset-0 z-50 flex items-end justify-center bg-[rgba(4,7,15,0.82)] p-3 sm:items-center"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 24, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="sys-panel-modal sys-panel max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[var(--surface-1,#0d1323)] p-4 space-y-3 shadow-2xl"
          >
            <WeeklyDebriefBody onClose={onClose} onDismiss={onDismiss} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function WeeklyDebriefBody({
  onClose,
  onDismiss,
}: {
  onClose: () => void;
  onDismiss?: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  const [fallbackBriefOpen, setFallbackBriefOpen] = useState(false);
  const [selectedRedGate, setSelectedRedGate] = useState<
    "frost_tundra" | "demon_forge"
  >("frost_tundra");

  const debrief = useMemo(
    () =>
      computeWeeklyDebrief({
        days: store.days,
        rawWeight: store.rawWeight,
        weightEma: store.weightEma,
        lastDebriefWeekKey: store.lastDebriefWeekKey,
      }),
    [store.days, store.rawWeight, store.weightEma, store.lastDebriefWeekKey]
  );

  const weightTrend = useMemo(
    () => recomputeWeightTrend(store.days),
    [store.days]
  );

  const tdeeCheckin = useMemo(
    () =>
      computeAdaptiveTdeeCheckin(
        store.days,
        store.kcalTarget,
        weightTrend,
        todayKey,
        store.lastTdeeCheckinDate
      ),
    [store.days, store.kcalTarget, weightTrend, todayKey, store.lastTdeeCheckinDate]
  );

  const readiness = useMemo(
    () => computeAuthoritativeReadinessAndFatigue(store, new Date()),
    [store]
  );

  const endurance = useMemo(
    () => computeStealthEnduranceReadiness(store, new Date()),
    [store]
  );

  const briefText = useMemo(
    () => buildAiCoachBrief(store, todayKey),
    [store, todayKey]
  );

  // Day-0 clean mask: when zero intake/workouts/seals recorded in the window
  const isDayZeroCalibrating =
    debrief.avgKcal7d === null &&
    debrief.totalWorkouts === 0 &&
    debrief.omadSeals7d === 0;

  const autoLockBlueGate =
    readiness.fatigueBand === "STRAINED" ||
    readiness.fatigueBand === "CRITICAL" ||
    readiness.sleepDebtHours7d >= 3.5;

  const currentContract = store.redGateByWeek?.[debrief.weekKey];

  const handleApplyTdee = () => {
    if (
      tdeeCheckin.status === "calibrating" ||
      tdeeCheckin.cooldownActive ||
      tdeeCheckin.recommendedKcal === null
    ) {
      return;
    }
    const nextTarget = tdeeCheckin.recommendedKcal;
    store.setTargets({ kcalTarget: nextTarget });
    useMonarchStore.setState((state) => ({
      ...state,
      lastTdeeCheckinDate: todayKey,
    }));
    haptic("victory");
    playQuestComplete();
    addToast({
      title: `Audit Log: Daily Kcal Target Updated -> ${nextTarget} kcal`,
      message: `7-day adaptive TDEE check-in locked (cooldown 7d active).`,
      variant: "xp",
    });
  };

  const handleSelectGateContract = (
    kind: "red_gate" | "blue_gate",
    preset: "frost_tundra" | "demon_forge" | "shadow_sanctuary"
  ) => {
    const committedWorkouts =
      preset === "shadow_sanctuary" ? 2 : preset === "demon_forge" ? 4 : 3;
    const committedZone2Min =
      preset === "demon_forge" ? 120 : 90;
    store.setWeeklyGateContract({
      weekKey: debrief.weekKey,
      kind,
      committedWorkouts,
      committedZone2Min,
    });
    if (preset === "frost_tundra" || preset === "demon_forge") {
      setSelectedRedGate(preset);
    }
    haptic("tap");
    addToast({
      title:
        kind === "blue_gate"
          ? "Blue Gate: Shadow Sanctuary Locked"
          : preset === "demon_forge"
            ? "Red Gate: Demon Forge Locked"
            : "Red Gate: Frost Tundra Locked",
      message: `${committedWorkouts}+ core lifts · ${committedZone2Min}m Zone-2 committed.`,
      variant: "system",
    });
  };

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(briefText);
      haptic("tap");
      addToast({
        title: "Coach Brief v2 Copied",
        message: "Ready to paste into AI Coach.",
        variant: "system",
      });
    } catch {
      setFallbackBriefOpen(true);
    }
  };

  return (
    <>
      {/* Header + 44x44 Close */}
      <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--sys-accent-text,var(--sys-accent))]">
            [ WEEKLY SYSTEM DEBRIEF - {debrief.weekKey} ]
          </div>
          <h2 className="mt-0.5 text-[16px] font-extrabold text-[var(--text-1)]">
            {debrief.weekStart.slice(5)} to {debrief.weekEnd.slice(5)} Summary
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            onClose();
          }}
          aria-label="Close Weekly Debrief"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-[var(--text-2)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 1-Line Fatigue / Sleep 7d / Expedition (Vessel) Telemetry Pill */}
      <div className="rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] px-3 py-2 font-mono text-[10px] font-bold text-[var(--text-1)]">
        Fatigue: {readiness.fatigueBand} ({readiness.fatigueScore}) · Sleep 7d
        Debt: {readiness.sleepDebtHours7d.toFixed(1)}h · Expedition:{" "}
        {endurance.score}/100 Vessel
      </div>

      {/* Core Metrics Grid (with Day-0 "--" clean mask) */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            CORE GATES (3+ MIN TARGET)
          </div>
          <div className="mt-0.5 font-mono text-[16px] font-extrabold text-[var(--text-1)]">
            {debrief.coreGatesCleared}/4 splits
          </div>
          <div className="font-mono text-[10px] text-[var(--text-3)]">
            Total Lifts: {isDayZeroCalibrating ? "--" : debrief.totalWorkouts} ·
            PRs: {isDayZeroCalibrating ? "--" : debrief.prsThisWeek}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            EMA WEIGHT / 7D DELTA
          </div>
          <div className="mt-0.5 font-mono text-[16px] font-extrabold text-[var(--text-1)]">
            {isDayZeroCalibrating ? "--" : `${debrief.weightEmaKg.toFixed(1)} kg`}
          </div>
          <div className="font-mono text-[10px] text-[var(--text-3)]">
            Delta:{" "}
            {isDayZeroCalibrating
              ? "--"
              : `${debrief.weightDelta7dKg >= 0 ? "+" : ""}${debrief.weightDelta7dKg.toFixed(2)} kg`}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            AVG KCAL / PROTEIN
          </div>
          <div className="mt-0.5 font-mono text-[15px] font-extrabold text-[var(--text-1)]">
            {isDayZeroCalibrating || debrief.avgKcal7d === null
              ? "--"
              : `${debrief.avgKcal7d} kcal`}
          </div>
          <div className="font-mono text-[10px] text-[var(--text-3)]">
            Protein:{" "}
            {isDayZeroCalibrating || debrief.avgProtein7d === null
              ? "--"
              : `${debrief.avgProtein7d}g/day`}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            ZONE-2 &amp; READING (7D)
          </div>
          <div className="mt-0.5 font-mono text-[15px] font-extrabold text-[var(--text-1)]">
            {isDayZeroCalibrating
              ? "--"
              : `${debrief.zone2Min7d}/${debrief.zone2TargetMin}m`}
          </div>
          <div className="font-mono text-[10px] text-[var(--text-3)]">
            Tomes: {isDayZeroCalibrating ? "--" : `${debrief.readingPages7d}p`} ·
            OMAD: {isDayZeroCalibrating ? "--" : `${debrief.omadSeals7d}d`}
          </div>
        </div>
      </div>

      {/* Live Adaptive TDEE Check-in (7d cooldown + Calibrating mask) */}
      <div className="rounded-xl border border-white/12 bg-white/[0.03] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[var(--text-2)]">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--sys-accent-text,var(--sys-accent))]" />
            ADAPTIVE TDEE CHECK-IN
          </span>
          <span className="pointer-events-none font-mono text-[10px] text-[var(--text-3)]">
            {tdeeCheckin.status === "calibrating"
              ? "CALIBRATING"
              : tdeeCheckin.cooldownActive
                ? `COOLDOWN (${tdeeCheckin.daysUntilNextCheckin}d)`
                : "READY"}
          </span>
        </div>

        <div className="text-[12px] text-[var(--text-2)]">
          {tdeeCheckin.status === "calibrating"
            ? tdeeCheckin.detail
            : tdeeCheckin.status === "audit_logs"
              ? `${tdeeCheckin.headline}: ${tdeeCheckin.detail}`
              : `${tdeeCheckin.estimatedTdeeKcal ? `Est. TDEE: ${tdeeCheckin.estimatedTdeeKcal} kcal -> ` : ""}Suggested target ${tdeeCheckin.recommendedKcal} kcal (${tdeeCheckin.deltaKcal >= 0 ? "+" : ""}${tdeeCheckin.deltaKcal} kcal).`}
        </div>

        <button
          type="button"
          disabled={
            tdeeCheckin.status === "calibrating" ||
            Boolean(tdeeCheckin.cooldownActive)
          }
          onClick={handleApplyTdee}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-1)] disabled:opacity-45"
        >
          {tdeeCheckin.cooldownActive ? (
            <>
              <Lock className="h-3.5 w-3.5" />
              TARGET LOCKED ({tdeeCheckin.daysUntilNextCheckin ?? 7}D COOLDOWN)
            </>
          ) : tdeeCheckin.status !== "calibrating" ? (
            <>
              <Check className="h-3.5 w-3.5" />
              APPLY {tdeeCheckin.recommendedKcal} KCAL TARGET
            </>
          ) : (
            "CALIBRATING (NEEDS >=10 WEIGH-INS)"
          )}
        </button>
      </div>

      {/* Next-Week Red / Blue Gate Contract */}
      <div className="rounded-xl border border-white/12 bg-white/[0.03] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-bold uppercase text-[var(--text-2)]">
            NEXT WEEK GATE CONTRACT
          </span>
          {currentContract && (
            <span className="pointer-events-none rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-200">
              {currentContract.kind === "blue_gate"
                ? "BLUE GATE ACTIVE"
                : "RED GATE ACTIVE"}
            </span>
          )}
        </div>

        {autoLockBlueGate ? (
          <div className="space-y-2">
            <div className="flex items-start gap-2 text-[11px] text-amber-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Fatigue ({readiness.fatigueBand}) / 7d Sleep Debt (
                {readiness.sleepDebtHours7d.toFixed(1)}h) auto-locks Blue Gate:
                Shadow Sanctuary (2-3 lifts, 90m Z2, Sleep priority).
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                handleSelectGateContract("blue_gate", "shadow_sanctuary")
              }
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock Blue Gate: Shadow Sanctuary
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                handleSelectGateContract("red_gate", "frost_tundra")
              }
              className={`min-h-[44px] rounded-xl border px-2.5 py-1.5 text-left ${
                currentContract?.kind === "red_gate" &&
                selectedRedGate === "frost_tundra"
                  ? "border-rose-400/55 bg-rose-500/18 text-rose-100"
                  : "border-white/12 bg-white/[0.04] text-[var(--text-2)]"
              }`}
            >
              <div className="font-mono text-[10px] font-bold uppercase">
                Red Gate: Frost Tundra
              </div>
              <div className="text-[9px] text-[var(--text-3)]">
                3+ core lifts · 90m Zone-2
              </div>
            </button>
            <button
              type="button"
              onClick={() =>
                handleSelectGateContract("red_gate", "demon_forge")
              }
              className={`min-h-[44px] rounded-xl border px-2.5 py-1.5 text-left ${
                currentContract?.kind === "red_gate" &&
                selectedRedGate === "demon_forge"
                  ? "border-rose-400/55 bg-rose-500/18 text-rose-100"
                  : "border-white/12 bg-white/[0.04] text-[var(--text-2)]"
              }`}
            >
              <div className="font-mono text-[10px] font-bold uppercase">
                Red Gate: Demon Forge
              </div>
              <div className="text-[9px] text-[var(--text-3)]">
                4 core lifts · 120m Zone-2
              </div>
            </button>
          </div>
        )}
      </div>

      {/* Inline Clipboard Fallback Textarea if Clipboard Blocked */}
      {fallbackBriefOpen && (
        <div className="space-y-1.5">
          <textarea
            readOnly
            rows={6}
            value={briefText}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-xl border border-white/15 bg-black/45 p-2.5 font-mono text-[10px] text-[var(--text-1)]"
          />
        </div>
      )}

      {/* 44px Footer Buttons */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={handleCopyBrief}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
        >
          <Copy className="h-3.5 w-3.5" />
          COPY BRIEF
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("tap");
            store.dismissWeeklyDebrief(debrief.weekKey);
            onDismiss?.();
            onClose();
          }}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl font-mono text-[11px] font-extrabold uppercase"
          style={{
            background:
              "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
            color: "var(--sys-cta-fg, #ffffff)",
          }}
        >
          <Sparkles className="h-3.5 w-3.5" />
          LOCK &amp; ACKNOWLEDGE
        </button>
      </div>
    </>
  );
}
