"use client";

import { useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bluetooth, Sparkles, Trash2, X } from "lucide-react";
import { MuteToggle } from "@/components/mute-toggle";
import { WeightTrendChart } from "@/components/weight-trend-chart";
import { useToastStore } from "@/components/ui/system-toast";
import { formatArenaTitle } from "@/components/deck/GateCard";
import { canUseWebBluetooth, readBleScaleWeight } from "@/lib/ble-scale";
import { CONTEXT_LIST, CONTEXTS, type ContextId } from "@/lib/monarch-catalog";
import {
  computeMovementStepEquiv,
  createEmptyDay,
  EPOCH_START_DATE,
  MOVEMENT_PRESETS,
  useMonarchStore,
  type MovementKind,
} from "@/lib/monarch-store";
import { shiftDateKey, type WeightSeriesPoint } from "@/lib/weight-engine";
import { playQuestComplete, playSystemPing } from "@/lib/sounds";

const noopSubscribe = () => () => {};

/** Shared bottom-sheet / centered dialog modal container for Command Deck sheets. */
export function SheetModal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--surface-1)] border-t sm:border border-[var(--border-accent)] p-5 pb-8 sm:pb-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">{title}</h3>
              <button
                onClick={onClose}
                className="h-8 w-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-secondary)] hover:text-white"
                aria-label={`Close ${title}`}
              >
                <X size={16} />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function DateTargetSwitcher({
  value,
  todayKey,
  yesterdayKey,
  canPickYesterday,
  ariaLabel,
  onChange,
}: {
  value: string;
  todayKey: string;
  yesterdayKey: string;
  canPickYesterday: boolean;
  ariaLabel: string;
  onChange: (dateKey: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange(todayKey)}
        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors ${
          value === todayKey
            ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd]"
            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        Today
      </button>
      <button
        type="button"
        disabled={!canPickYesterday}
        onClick={() => onChange(yesterdayKey)}
        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors disabled:opacity-40 ${
          value === yesterdayKey
            ? "bg-[#3b6cf6]/20 border-[#3b6cf6]/50 text-[#93c5fd]"
            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        }`}
      >
        Yesterday
      </button>
      <input
        type="date"
        aria-label={ariaLabel}
        min={EPOCH_START_DATE}
        max={todayKey}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (v && v >= EPOCH_START_DATE && v <= todayKey) {
            onChange(v);
          }
        }}
        className="ml-auto h-7 px-2 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)] focus:outline-none focus:border-[var(--border-accent)]"
      />
    </div>
  );
}

function WeightSheetBody({
  todayKey,
  yesterdayKey,
  canPickYesterday,
  weightTrend,
  onClose,
}: {
  todayKey: string;
  yesterdayKey: string;
  canPickYesterday: boolean;
  weightTrend: {
    series14d: WeightSeriesPoint[];
    fluctuationNote: string;
  };
  onClose: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const bleReady = useSyncExternalStore(noopSubscribe, canUseWebBluetooth, () => false);

  const [weightTargetDateKey, setWeightTargetDateKey] = useState<string>(todayKey);
  const [draftWeight, setDraftWeight] = useState<number>(store.rawWeight);
  const [weightTouched, setWeightTouched] = useState(false);
  const [draftBf, setDraftBf] = useState<string>(
    store.bodyFatPct ? String(store.bodyFatPct) : ""
  );
  const [draftBw, setDraftBw] = useState<string>(
    store.bodyWaterPct ? String(store.bodyWaterPct) : ""
  );
  const [draftWaist, setDraftWaist] = useState<string>(
    store.days[todayKey]?.waistCm ? String(store.days[todayKey].waistCm) : ""
  );
  const [bleBusy, setBleBusy] = useState(false);
  const [blePendingConfirmKg, setBlePendingConfirmKg] = useState<number | null>(null);

  function parseDraftWaist(): { valid: boolean; value: number | null } {
    const trimmed = draftWaist.trim();
    if (!trimmed) return { valid: true, value: null };
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n < 50 || n > 180) {
      return { valid: false, value: null };
    }
    return { valid: true, value: Math.round(n * 10) / 10 };
  }

  function handleSaveWeight(overrideKg?: number) {
    const waistParsed = parseDraftWaist();
    if (!waistParsed.valid) {
      addToast({
        title: "INVALID WAIST (CM)",
        message: "Enter a waist measurement between 50 and 180 cm.",
        variant: "warning",
      });
      return;
    }

    const kgToSave = overrideKg ?? draftWeight;
    const bfNum = draftBf.trim() ? Number(draftBf) : null;
    const bwNum = draftBw.trim() ? Number(draftBw) : null;
    const isBackfill = weightTargetDateKey !== todayKey;

    if (waistParsed.value !== null && !overrideKg && !weightTouched && kgToSave <= 0) {
      const wRes = store.logWaistCm(waistParsed.value, weightTargetDateKey);
      if (wRes.ok) {
        playSystemPing();
        onClose();
        addToast({
          title: `WAIST LOGGED: ${wRes.waistCm} CM${isBackfill ? ` (${weightTargetDateKey})` : ""}`,
          message: "Bi-weekly waist measurement saved.",
          variant: "info",
        });
      }
      return;
    }

    const res = store.logScaleWeight(kgToSave, bfNum, bwNum, weightTargetDateKey);
    if (waistParsed.value !== null) {
      store.logWaistCm(waistParsed.value, weightTargetDateKey);
    }
    playSystemPing();
    setBlePendingConfirmKg(null);
    onClose();
    addToast({
      title: `TREND UPDATED: ${res.ema} KG${isBackfill ? ` (${weightTargetDateKey})` : ""}`,
      message: `Raw ${res.raw} kg${bfNum ? ` · ${bfNum}% BF` : ""}${waistParsed.value ? ` · ${waistParsed.value} cm` : ""} smoothed deterministically`,
      variant: "info",
    });
  }

  function handleSaveWaistOnly() {
    const waistParsed = parseDraftWaist();
    if (!waistParsed.valid || waistParsed.value === null) {
      addToast({
        title: "INVALID WAIST (CM)",
        message: "Enter a waist measurement between 50 and 180 cm.",
        variant: "warning",
      });
      return;
    }
    const wRes = store.logWaistCm(waistParsed.value, weightTargetDateKey);
    if (!wRes.ok) return;
    playSystemPing();
    onClose();
    const isBackfill = weightTargetDateKey !== todayKey;
    addToast({
      title: `WAIST LOGGED: ${wRes.waistCm} CM${isBackfill ? ` (${weightTargetDateKey})` : ""}`,
      message: "Bi-weekly waist measurement saved.",
      variant: "info",
    });
  }

  async function handleBleScan() {
    if (bleBusy) return;
    setBleBusy(true);
    setBlePendingConfirmKg(null);
    try {
      const reading = await readBleScaleWeight();
      setDraftWeight(reading.weightKg);
      if (Math.abs(reading.weightKg - store.rawWeight) > 12) {
        setBlePendingConfirmKg(reading.weightKg);
        playSystemPing();
        addToast({
          title: `CONFIRM SCALE READ: ${reading.weightKg} KG`,
          message: "Large jump from last weight - confirm inside Weight sheet.",
          variant: "warning",
        });
        return;
      }
      handleSaveWeight(reading.weightKg);
    } catch (err) {
      addToast({
        title: "BLE SCALE READ CANCELLED",
        message: err instanceof Error ? err.message : "Could not read Bluetooth scale.",
        variant: "warning",
      });
    } finally {
      setBleBusy(false);
    }
  }

  return (
    <>
      <DateTargetSwitcher
        value={weightTargetDateKey}
        todayKey={todayKey}
        yesterdayKey={yesterdayKey}
        canPickYesterday={canPickYesterday}
        ariaLabel="Log weight date"
        onChange={setWeightTargetDateKey}
      />

      <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-primary)]">
            Trend: <span className="font-mono text-[#60a5fa]">{store.weightEma} kg</span>
          </span>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Best {store.bestWeightEma} kg · Raw {store.rawWeight} kg
          </span>
        </div>
        <WeightTrendChart series={weightTrend.series14d} height={110} compact />
        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
          {weightTrend.fluctuationNote}
        </p>
      </div>

      {blePendingConfirmKg !== null && (
        <div className="p-3 rounded-xl bg-[#f59e0b]/15 border border-[#f59e0b]/40 space-y-2">
          <p className="text-xs font-semibold text-[#fbbf24]">
            BLE Scale read {blePendingConfirmKg} kg (large delta from {store.rawWeight} kg)
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => handleSaveWeight(blePendingConfirmKg)}
              className="flex-1 h-9 rounded-lg bg-[#f59e0b] text-[#0b0c10] text-xs font-semibold"
            >
              Confirm {blePendingConfirmKg} kg
            </button>
            <button
              onClick={() => setBlePendingConfirmKg(null)}
              className="h-9 px-3 rounded-lg bg-[var(--surface-2)] text-xs text-[var(--text-secondary)]"
            >
              Ignore
            </button>
          </div>
        </div>
      )}

      <div className="p-3.5 rounded-xl bg-[var(--surface-0)] flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-[var(--text-secondary)]">Raw weigh-in (kg)</p>
          <p className="text-[11px] text-[var(--text-muted)]">
            Alpha 0.14 deterministic EMA
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-sm">
          <button
            onClick={() => {
              setWeightTouched(true);
              setDraftWeight((w) => Math.round((w - 0.2) * 10) / 10);
            }}
            className="h-9 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text-primary)]"
          >
            -0.2
          </button>
          <span className="min-w-[54px] text-center font-semibold">
            {draftWeight.toFixed(1)}
          </span>
          <button
            onClick={() => {
              setWeightTouched(true);
              setDraftWeight((w) => Math.round((w + 0.2) * 10) / 10);
            }}
            className="h-9 px-3 rounded-lg bg-[var(--surface-2)] text-[var(--text-primary)]"
          >
            +0.2
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <input
          type="number"
          step="0.1"
          placeholder="OKOK BF %"
          value={draftBf}
          onChange={(e) => setDraftBf(e.target.value)}
          className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs min-w-0"
        />
        <input
          type="number"
          step="0.1"
          placeholder="Water %"
          value={draftBw}
          onChange={(e) => setDraftBw(e.target.value)}
          className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs min-w-0"
        />
        <input
          type="number"
          step="0.1"
          min={50}
          max={180}
          placeholder={store.latestWaistCm ? `Waist (${store.latestWaistCm})` : "Waist (cm)"}
          aria-label="Waist (cm)"
          value={draftWaist}
          onChange={(e) => setDraftWaist(e.target.value)}
          className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs min-w-0"
        />
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => handleSaveWeight()}
          className="flex-1 h-11 rounded-xl bg-[#3b6cf6] text-white text-sm font-semibold"
        >
          {draftWaist.trim() ? "Save weight & waist" : "Save weight"}
        </button>
        {!weightTouched && draftWaist.trim() !== "" && (
          <button
            type="button"
            onClick={handleSaveWaistOnly}
            className="h-11 px-3.5 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] text-xs font-medium shrink-0"
          >
            Waist only
          </button>
        )}
        {bleReady && (
          <button
            onClick={handleBleScan}
            disabled={bleBusy}
            className="h-11 px-4 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Bluetooth size={14} className="text-[#4ade80]" />
            <span>{bleBusy ? "Stabilizing..." : "Scan BLE Scale"}</span>
          </button>
        )}
      </div>
    </>
  );
}

function StepsSheetBody({
  todayKey,
  yesterdayKey,
  canPickYesterday,
  samsungSteps,
  onQuickMove,
  onClose,
}: {
  todayKey: string;
  yesterdayKey: string;
  canPickYesterday: boolean;
  samsungSteps: number;
  onQuickMove: (
    kind: MovementKind,
    coords?: { x?: number; y?: number },
    targetDateKey?: string
  ) => void;
  onClose: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const [stepsTargetDateKey, setStepsTargetDateKey] = useState<string>(todayKey);

  const stepsTargetDay =
    store.days[stepsTargetDateKey] ?? createEmptyDay(stepsTargetDateKey);
  const targetStepEquiv = computeMovementStepEquiv(stepsTargetDay);
  const targetMovements = stepsTargetDay.movements ?? [];
  const isStepsToday = stepsTargetDateKey === todayKey;

  function handleSetSamsungSteps(steps: number, allowLower = false) {
    const res = store.setSamsungSteps(steps, allowLower);
    playQuestComplete();
    addToast({
      title: `SAMSUNG STEPS: ${steps.toLocaleString()}`,
      message:
        res.xpAwarded > 0
          ? `Milestone cleared · +${res.verticalGainM}m Kili · +${res.xpAwarded} XP`
          : allowLower && steps === 0
            ? "Manual test steps cleared to 0."
            : "Step count synced cleanly.",
      variant: "success",
    });
  }

  return (
    <>
      <DateTargetSwitcher
        value={stepsTargetDateKey}
        todayKey={todayKey}
        yesterdayKey={yesterdayKey}
        canPickYesterday={canPickYesterday}
        ariaLabel="Log movement date"
        onChange={setStepsTargetDateKey}
      />

      <div className="p-3.5 rounded-xl bg-[var(--surface-0)] flex items-center justify-between">
        <div>
          <p className="text-xs text-[var(--text-secondary)]">
            {isStepsToday && stepsTargetDay.hcStepsLive
              ? "Samsung Health (Live) + Sport Equiv"
              : `Movement (${stepsTargetDateKey})`}
          </p>
          <p className="font-mono tabular-nums text-lg font-semibold text-[var(--text-primary)] mt-0.5">
            {targetStepEquiv.effectiveSteps.toLocaleString()} /{" "}
            {store.stepTarget.toLocaleString()}
          </p>
          {targetStepEquiv.sportStepEquiv > 0 && (
            <p className="font-mono text-[11px] text-[#93c5fd] mt-0.5">
              Raw {targetStepEquiv.rawSteps.toLocaleString()} +{" "}
              {targetStepEquiv.sportStepEquiv.toLocaleString()} sport eq
            </p>
          )}
        </div>
        {isStepsToday && stepsTargetDay.hcStepsLive && (
          <span className="px-2.5 py-1 rounded-full bg-[#22c55e]/15 text-[#4ade80] text-xs font-medium">
            Live
          </span>
        )}
      </div>

      {targetMovements.length > 0 && (
        <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1.5">
          <p className="text-[11px] font-medium text-[var(--text-secondary)]">
            Logged activities ({stepsTargetDateKey})
          </p>
          <div className="space-y-1.5">
            {targetMovements.map((mv) => {
              const eq = MOVEMENT_PRESETS[mv.kind]?.stepEquiv ?? 0;
              return (
                <div
                  key={mv.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] text-xs"
                >
                  <div className="min-w-0">
                    <span className="text-[var(--text-primary)] font-medium truncate block">
                      {mv.label}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      +{mv.verticalGainM}m · +{mv.xpAwarded} XP
                      {eq > 0 ? ` · +${(eq / 1000).toFixed(1)}k eq` : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => store.removeMovementEntry(stepsTargetDateKey, mv.id)}
                    className="p-1.5 text-[var(--text-muted)] hover:text-[#ef4444] shrink-0"
                    aria-label={`Delete ${mv.label}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <p className="text-xs font-medium text-[var(--text-secondary)] mb-2">
          Log activity (+Kilimanjaro vertical &amp; Zone-2 min)
        </p>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(MOVEMENT_PRESETS) as MovementKind[]).map((kind) => {
            const mp = MOVEMENT_PRESETS[kind];
            return (
              <button
                key={kind}
                onClick={() => {
                  onQuickMove(kind, undefined, stepsTargetDateKey);
                  if (isStepsToday) onClose();
                }}
                className="p-3 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-left transition-colors"
              >
                <p className="text-xs font-medium text-[var(--text-primary)]">{mp.label}</p>
                <p className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">
                  +{mp.verticalGainM}m · +{mp.xp} XP
                  {mp.stepEquiv > 0 ? ` · +${(mp.stepEquiv / 1000).toFixed(1)}k eq` : ""}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {isStepsToday && !stepsTargetDay.hcStepsLive && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <p className="text-xs text-[var(--text-muted)] mb-2">Manual step override</p>
          <div className="grid grid-cols-4 gap-2 font-mono text-xs">
            {samsungSteps > 0 ? (
              <button
                onClick={() => handleSetSamsungSteps(0, true)}
                className="py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
              >
                Reset 0
              </button>
            ) : (
              <div />
            )}
            <button
              onClick={() => handleSetSamsungSteps(samsungSteps + 2500)}
              className="py-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)]"
            >
              +2.5k
            </button>
            <button
              onClick={() => handleSetSamsungSteps(Math.max(samsungSteps, 10000))}
              className="py-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)]"
            >
              10k
            </button>
            <button
              onClick={() => handleSetSamsungSteps(Math.max(samsungSteps, 15000))}
              className="py-2 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)]"
            >
              15k
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** Command Deck utility sheets: Weight & 14d Trend, Steps & Activity, and Context & Modes. */
export function DeckModals({
  todayKey,
  samsungSteps,
  weightTrend,
  weightEditorOpen,
  onCloseWeight,
  stepsSheetOpen,
  onCloseSteps,
  contextSheetOpen,
  onCloseContext,
  onQuickMove,
  onToggleLowMana,
}: {
  todayKey: string;
  samsungSteps: number;
  weightTrend: {
    series14d: WeightSeriesPoint[];
    fluctuationNote: string;
  };
  weightEditorOpen: boolean;
  onCloseWeight: () => void;
  stepsSheetOpen: boolean;
  onCloseSteps: () => void;
  contextSheetOpen: boolean;
  onCloseContext: () => void;
  onQuickMove: (
    kind: MovementKind,
    coords?: { x?: number; y?: number },
    targetDateKey?: string
  ) => void;
  onToggleLowMana: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  const yesterdayKey = shiftDateKey(todayKey, -1);
  const canPickYesterday = yesterdayKey >= EPOCH_START_DATE;

  function handleSelectContext(ctxId: ContextId) {
    const targetArena =
      ctxId === "travel"
        ? "Hotel"
        : store.arena === "nomad_hotel"
          ? formatArenaTitle(CONTEXTS[ctxId].defaultArena)
          : formatArenaTitle(store.arena);
    store.setContext(ctxId);
    playSystemPing();
    addToast({
      title: `CONTEXT: ${CONTEXTS[ctxId].label}`,
      message: `Arena: ${targetArena} · Fuel picks updated`,
      variant: "info",
      duration: 2200,
    });
  }

  function handleToggleDebloat() {
    const next = !store.debloatMode;
    store.toggleDebloat();
    playSystemPing();
    addToast({
      title: next ? "36H DE-BLOAT MODE ON" : "36H DE-BLOAT MODE OFF",
      message: next
        ? "Hydration & clean protein guard active."
        : "De-bloat guard cleared.",
      variant: "info",
      duration: 2400,
    });
  }

  return (
    <>
      {/* BOTTOM SHEET: SCALE & BODY COMP (TREND-SHIELDED) */}
      <SheetModal
        open={weightEditorOpen}
        onClose={onCloseWeight}
        title="Weight & 14d Trend"
      >
        <WeightSheetBody
          todayKey={todayKey}
          yesterdayKey={yesterdayKey}
          canPickYesterday={canPickYesterday}
          weightTrend={weightTrend}
          onClose={onCloseWeight}
        />
      </SheetModal>

      {/* BOTTOM SHEET: MOVEMENT & STEPS */}
      <SheetModal
        open={stepsSheetOpen}
        onClose={onCloseSteps}
        title="Steps & activity"
      >
        <StepsSheetBody
          todayKey={todayKey}
          yesterdayKey={yesterdayKey}
          canPickYesterday={canPickYesterday}
          samsungSteps={samsungSteps}
          onQuickMove={onQuickMove}
          onClose={onCloseSteps}
        />
      </SheetModal>

      {/* BOTTOM SHEET: CONTEXT & MODES */}
      <SheetModal
        open={contextSheetOpen}
        onClose={onCloseContext}
        title="Context & modes"
      >
        <div className="grid grid-cols-2 gap-2">
          {CONTEXT_LIST.map((ctx) => {
            const active = store.context === ctx.id;
            return (
              <button
                key={ctx.id}
                onClick={() => handleSelectContext(ctx.id)}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  active
                    ? "bg-[var(--surface-2)] border-[#3b6cf6] text-[var(--text-primary)]"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                <p className="text-xs font-semibold">{ctx.label}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{ctx.sub}</p>
              </button>
            );
          })}
        </div>

        <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[#60a5fa]">
              {CONTEXTS[store.context].label} rules
            </span>
            <span className="font-mono text-[var(--text-muted)]">
              Arena: {formatArenaTitle(store.arena)}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-snug">
            {CONTEXTS[store.context].avoidNote}
          </p>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            onClick={onToggleLowMana}
            className="w-full p-3 rounded-xl bg-[var(--surface-0)] flex items-center justify-between text-left"
          >
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Low mana mode (Beru)
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Short sleep -&gt; 2 sets @ RIR 2-3 (no failure)
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                store.lowMana
                  ? "bg-[#8b5cf6]/25 text-[#c4b5fd]"
                  : "bg-[var(--surface-2)] text-[var(--text-muted)]"
              }`}
            >
              {store.lowMana ? "On" : "Off"}
            </span>
          </button>

          <button
            onClick={handleToggleDebloat}
            className="w-full p-3 rounded-xl bg-[var(--surface-0)] flex items-center justify-between text-left"
          >
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                36h de-bloat mode (Tusk)
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Highlights hydration &amp; lean food guard
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                store.debloatMode
                  ? "bg-[#f59e0b]/20 text-[#fbbf24]"
                  : "bg-[var(--surface-2)] text-[var(--text-muted)]"
              }`}
            >
              {store.debloatMode ? "On" : "Off"}
            </span>
          </button>

          <div className="w-full p-3 rounded-xl bg-[var(--surface-0)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-[#60a5fa]" />
              <div>
                <p className="text-xs font-medium text-[var(--text-primary)]">Sound cues</p>
                <p className="text-[11px] text-[var(--text-muted)]">Set timer chime &amp; completion tones</p>
              </div>
            </div>
            <MuteToggle />
          </div>
        </div>
      </SheetModal>
    </>
  );
}
