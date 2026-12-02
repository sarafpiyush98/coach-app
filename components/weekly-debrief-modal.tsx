"use client";

import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Award,
  BookOpen,
  Copy,
  Dumbbell,
  Flame,
  Scale,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useToastStore } from "@/components/ui/system-toast";
import { buildAiCoachBrief } from "@/lib/analytics-engine";
import {
  computeWeeklyDebrief,
  EPOCH_BASELINE_KG,
  useMonarchStore,
} from "@/lib/monarch-store";
import { haptic, playSystemPing } from "@/lib/sounds";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import { useTodayKey } from "@/lib/use-today-key";
import {
  computeAdaptiveTdeeCheckin,
  DEFAULT_EMA_ALPHA,
  recomputeWeightTrend,
} from "@/lib/weight-engine";

interface WeeklyDebriefModalProps {
  open: boolean;
  onClose: () => void;
  onDismiss?: (weekKey: string) => void;
}

export function WeeklyDebriefModal({
  open,
  onClose,
  onDismiss,
}: WeeklyDebriefModalProps) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  useModalBackDismiss(open, onClose);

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

  const tdeeCheckin = useMemo(
    () =>
      computeAdaptiveTdeeCheckin(
        store.days,
        store.kcalTarget || 1800,
        weightTrend,
        todayKey
      ),
    [store.days, store.kcalTarget, weightTrend, todayKey]
  );

  async function handleCopyAiBrief() {
    haptic("tick");
    try {
      const brief = buildAiCoachBrief(store, todayKey);
      await navigator.clipboard.writeText(brief);
      playSystemPing();
      addToast({
        title: "AI COACH BRIEF COPIED",
        message: "14-day digest ready to paste.",
        variant: "info",
      });
    } catch {
      addToast({ title: "CLIPBOARD BLOCKED", variant: "danger" });
    }
  }

  function handleAcknowledge() {
    haptic("tick");
    playSystemPing();
    if (onDismiss) {
      onDismiss(debrief.weekKey);
    } else {
      store.dismissWeeklyDebrief(debrief.weekKey);
    }
    onClose();
  }

  const tonnageDeltaSign = debrief.tonnageDeltaKg > 0 ? "+" : "";
  const weightDeltaSign = debrief.weightDelta7dKg > 0 ? "+" : "";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Weekly Sovereign Report"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[76] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.93, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            style={
              {
                "--hud-corner-color": "rgba(var(--sys-rgb), 0.85)",
              } as React.CSSProperties
            }
            className="w-full max-w-md rounded-2xl system-window hud-corners p-5 space-y-3.5 max-h-[88vh] overflow-y-auto"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.2em]"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                    borderColor: "rgba(var(--sys-rgb), 0.45)",
                    color: "var(--sys-accent)",
                  }}
                >
                  <Sparkles size={11} />
                  <span>[ ! WEEKLY SOVEREIGN REPORT ]</span>
                </div>
                <p className="font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
                  Window: {debrief.weekStart.slice(5)} to {debrief.weekEnd.slice(5)}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--surface-2)]/80 flex items-center justify-center text-[var(--text-secondary)] hover:text-white shrink-0"
                aria-label="Close Weekly Report"
              >
                <X size={15} />
              </button>
            </div>

            {/* 1. Training & PRs */}
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
              <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] min-w-0">
                <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-between gap-1">
                  <span>CORE GATES</span>
                  <Dumbbell size={11} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
                </div>
                <div className="text-sm font-bold text-white mt-0.5 truncate">
                  {debrief.coreGatesCleared}/3 min · {debrief.totalWorkouts} sessions
                </div>
                <div className="text-[10px] text-[#fbbf24] mt-0.5 flex items-center gap-1">
                  <Award size={10} className="shrink-0" />
                  <span>{debrief.prsThisWeek} PRs hit</span>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] min-w-0">
                <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-between gap-1">
                  <span>TOTAL TONNAGE</span>
                  <Flame size={11} className="text-[#f59e0b] shrink-0" />
                </div>
                <div className="text-sm font-bold text-white mt-0.5 truncate">
                  {debrief.totalTonnageKg.toLocaleString("en-US")} kg
                </div>
                <div
                  className={`text-[10px] mt-0.5 truncate ${
                    debrief.tonnageDeltaKg >= 0 ? "text-[#4ade80]" : "text-[#fbbf24]"
                  }`}
                >
                  {debrief.prevWeekTonnageKg > 0 || debrief.tonnageDeltaKg !== 0
                    ? `${tonnageDeltaSign}${debrief.tonnageDeltaKg.toLocaleString("en-US")} kg vs prev wk`
                    : "Baseline week"}
                </div>
              </div>
            </div>

            {/* 2. Weight EMA + Adaptive TDEE */}
            <div
              className="p-3 rounded-xl bg-[var(--surface-0)]/85 border space-y-1.5"
              style={{ borderColor: "rgba(var(--sys-rgb), 0.3)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                  <Scale size={11} style={{ color: "var(--sys-accent)" }} /> WEIGHT EMA &amp; ADAPTIVE TDEE
                </span>
                <span className="font-mono tabular-nums text-xs font-bold text-[var(--text-primary)] shrink-0">
                  {debrief.weightEmaKg} kg{" "}
                  <span
                    className={
                      debrief.weightDelta7dKg <= 0 ? "text-[#4ade80]" : "text-[#fbbf24]"
                    }
                  >
                    ({weightDeltaSign}
                    {debrief.weightDelta7dKg} kg 7d)
                  </span>
                </span>
              </div>
              <p className="text-xs font-medium leading-snug" style={{ color: "var(--sys-accent)" }}>
                {tdeeCheckin.headline}
              </p>
            </div>

            {/* 3. Nutrition & OMAD Vault */}
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
              <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] min-w-0">
                <div className="text-[10px] text-[var(--text-muted)]">7D AVG INTAKE</div>
                <div className="text-sm font-bold text-white mt-0.5 truncate">
                  {debrief.avgKcal7d !== null ? `${debrief.avgKcal7d} kcal` : "--"}
                </div>
                <div className="text-[10px] text-[#4ade80] mt-0.5 truncate">
                  Avg Protein: {debrief.avgProtein7d !== null ? `${debrief.avgProtein7d}g` : "--"}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] min-w-0">
                <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-between gap-1">
                  <span>OMAD SEALS</span>
                  <ShieldCheck size={11} className="text-[#c4b5fd] shrink-0" />
                </div>
                <div className="text-sm font-bold text-[#c4b5fd] mt-0.5 truncate">
                  {debrief.omadSeals7d}/7 sealed
                </div>
                <div className="text-[10px] text-[#fbbf24] mt-0.5 truncate">
                  Swiggy Saved: Rs {debrief.swiggySavedRs.toLocaleString("en-US")}
                </div>
              </div>
            </div>

            {/* 4. Zone-2 Cardio & Reading */}
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
              <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] min-w-0">
                <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-between gap-1">
                  <span>ZONE-2 CARDIO</span>
                  <Activity size={11} className="text-[#22c55e] shrink-0" />
                </div>
                <div className="text-sm font-bold text-[#4ade80] mt-0.5">
                  {debrief.zone2Min7d}/{debrief.zone2TargetMin}m
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--surface-0)]/85 border border-[var(--border-subtle)] min-w-0">
                <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-between gap-1">
                  <span>READING</span>
                  <BookOpen size={11} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
                </div>
                <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                  {debrief.readingPages7d} pages
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleCopyAiBrief}
                className="h-10 rounded-xl border font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.45)",
                  color: "var(--sys-accent)",
                }}
              >
                <Copy size={13} />
                <span>Copy AI Coach Brief</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleAcknowledge}
                className="h-10 rounded-xl border font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-widest transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: "var(--sys-accent-2)",
                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                  color: "var(--sys-cta-fg, #ffffff)",
                  boxShadow: "0 0 18px rgba(var(--sys-rgb), 0.28)",
                }}
              >
                Acknowledge
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
