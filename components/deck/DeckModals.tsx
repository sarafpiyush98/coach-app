"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  X,
  Trash2,
  RotateCcw,
  HeartPulse,
  ShieldCheck,
  Bluetooth,
  Scale,
  AlertTriangle,
  Volume2,
  VolumeX,
  Smartphone,
  Wind,
  Coffee,
  Moon,
  Sparkles,
  Copy,
  Check,
  Utensils,
} from "lucide-react";
import { CONTEXT_LIST } from "@/lib/catalog/workouts";
import { formatArenaTitle } from "@/components/deck/GateCard";
import {
  canUseWebBluetooth,
  readBleScaleWeight,
} from "@/lib/ble-scale";
import { useModalBackDismiss } from "@/lib/use-modal-back";
import {
  getNativeHealthConnectStatus,
  isNativeApk,
  requestNativeHealthConnectPermissions,
  syncNativeHealthConnect,
} from "@/lib/native-bridge";
import { useTodayKey } from "@/lib/use-today-key";
import {
  useMonarchStore,
} from "@/lib/monarch-store";
import {
  computeAuthoritativeReadinessAndFatigue,
} from "@/lib/boss-engine";
import {
  MOVEMENT_PRESETS,
  computeMovementStepEquiv,
  computeWaistTrend,
  createEmptyDay,
} from "@/lib/store/selectors";
import {
  WEIGHT_ANOMALY_JUMP_KG,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  recomputeWeightTrend,
  shiftDateKey,
} from "@/lib/weight-engine";
import {
  type HapticMode,
  type MovementKind,
} from "@/lib/store/types";
import {
  getHapticMode,
  haptic,
  isMuted,
  playOmadSeal,
  playQuestComplete,
  playSystemPing,
} from "@/lib/sounds";
import { useToastStore } from "@/components/ui/system-toast";
import { emitVfx } from "@/lib/vfx-bus";

const subscribeClientEnv = () => () => {};
const useClientCapability = <T,>(getter: () => T, fallback: T): T =>
  useSyncExternalStore(subscribeClientEnv, getter, () => fallback);

export interface SheetModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function SheetModal({
  open,
  onClose,
  title,
  subtitle,
  children,
}: SheetModalProps) {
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
            className="sys-panel-modal sys-panel max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[var(--surface-1,#0d1323)] p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="min-w-0">
                <h2 className="truncate text-[16px] font-extrabold tracking-tight text-[var(--text-1)]">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 truncate font-mono text-[10px] text-[var(--text-3)]">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onClose();
                }}
                aria-label={`Close ${title}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-[var(--text-2)] hover:border-white/25"
              >
                <X className="h-4 w-4" />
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
  targetDateKey,
  todayKey,
  yesterdayKey,
  onSelectDateKey,
}: {
  targetDateKey: string;
  todayKey: string;
  yesterdayKey: string;
  onSelectDateKey: (key: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        onClick={() => {
          haptic("tap");
          onSelectDateKey(todayKey);
        }}
        className={`min-h-[44px] rounded-xl border px-3 font-mono text-[11px] font-bold uppercase transition ${
          targetDateKey === todayKey
            ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] text-[var(--text-1)]"
            : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
        }`}
      >
        Today ({todayKey.slice(5)})
      </button>
      <button
        type="button"
        onClick={() => {
          haptic("tap");
          onSelectDateKey(yesterdayKey);
        }}
        className={`min-h-[44px] rounded-xl border px-3 font-mono text-[11px] font-bold uppercase transition ${
          targetDateKey === yesterdayKey
            ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] text-[var(--text-1)]"
            : "border-white/12 bg-white/[0.03] text-[var(--text-3)]"
        }`}
      >
        Yesterday ({yesterdayKey.slice(5)})
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. StepsSheetBody (Stay open, inline Undo, 7 durations, Jagdish Guard, HC 7/7)
// ---------------------------------------------------------------------------
const DURATION_CHIPS = [15, 20, 30, 45, 60, 90, 120] as const;

const SPORT_OPTIONS: Array<{
  kind: MovementKind;
  label: string;
  minMinutes: number;
  classA: boolean;
}> = [
  { kind: "brisk_walk", label: "Brisk Walk", minMinutes: 25, classA: true },
  { kind: "badminton_1h", label: "Badminton", minMinutes: 20, classA: false },
  { kind: "cg_swim", label: "CG Pool Swim", minMinutes: 15, classA: false },
  { kind: "zone2_jog", label: "Zone-2 Jog", minMinutes: 20, classA: true },
  { kind: "pack_incline", label: "Pack Incline", minMinutes: 25, classA: true },
  { kind: "sunrise_trek", label: "Sunrise Trek", minMinutes: 25, classA: true },
];

export function StepsSheetBody({
  onClose,
}: {
  onClose: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);

  const [targetDateKey, setTargetDateKey] = useState<string>(todayKey);
  const [durationMin, setDurationMin] = useState<number>(30);
  const [recentMvId, setRecentMvId] = useState<string | null>(null);
  const [jagdishConfirmPending, setJagdishConfirmPending] = useState(false);

  const onNativeApk = useClientCapability(() => isNativeApk(), false);
  const hcStatusRaw = useClientCapability(
    () => (isNativeApk() ? JSON.stringify(getNativeHealthConnectStatus()) : ""),
    ""
  );
  const hcStatus = useMemo(() => {
    if (!hcStatusRaw) return null;
    try {
      return JSON.parse(hcStatusRaw) as ReturnType<
        typeof getNativeHealthConnectStatus
      >;
    } catch {
      return null;
    }
  }, [hcStatusRaw]);

  const day = store.days[targetDateKey] ?? createEmptyDay(targetDateKey);
  const stepStats = computeMovementStepEquiv(day);
  const pedometerActive = Boolean(day.hcStepsLive || stepStats.rawSteps >= 2500);
  const isToday = targetDateKey === todayKey;

  const [manualStepInput, setManualStepInput] = useState<string>(
    String(stepStats.rawSteps || "")
  );

  const previewStepEquiv = (opt: (typeof SPORT_OPTIONS)[number]) => {
    if (opt.kind === "cg_swim") return 0;
    if (opt.classA && pedometerActive) return 0;
    if (opt.kind === "badminton_1h" || opt.kind === "badminton_2h") {
      return Math.min(
        12000,
        Math.round((Math.min(90, durationMin) / 60) * 6000)
      );
    }
    return MOVEMENT_PRESETS[opt.kind]?.stepEquiv ?? 0;
  };

  const commitMovement = (kind: MovementKind, markSwimViolation = false) => {
    const resolvedKind: MovementKind =
      kind === "badminton_1h" && durationMin >= 90 ? "badminton_2h" : kind;
    const res = store.logQuickMovement(resolvedKind, targetDateKey);

    // Patch durationMin (and optional swimBeforeLiftViolation / swimSportMin) cleanly on the new entry
    let createdId: string | null = null;
    useMonarchStore.setState((state) => {
      const targetDay = state.days[targetDateKey];
      if (!targetDay || targetDay.movements.length === 0) return state;
      const movements = [...targetDay.movements];
      const idx = movements.length - 1;
      const last = movements[idx];
      createdId = last.id;

      movements[idx] = {
        ...last,
        durationMin,
        swimBeforeLiftViolation: markSwimViolation || undefined,
      };

      const nextSwimSportMin =
        resolvedKind === "cg_swim"
          ? Math.max(0, (targetDay.swimSportMin ?? 0) - 45 + durationMin)
          : targetDay.swimSportMin;

      return {
        ...state,
        days: {
          ...state.days,
          [targetDateKey]: {
            ...targetDay,
            movements,
            swimSportMin: nextSwimSportMin,
            swimBeforeLiftViolation: markSwimViolation
              ? true
              : targetDay.swimBeforeLiftViolation,
            dayRevision: (targetDay.dayRevision ?? 0) + 1,
          },
        },
      };
    });

    if (createdId) setRecentMvId(createdId);
    setJagdishConfirmPending(false);
    haptic("set");
    playSystemPing();
    addToast({
      title: `${MOVEMENT_PRESETS[resolvedKind].label} logged (${durationMin}m)`,
      message: `+${res.xpAwarded} XP · +${res.bossDamageDealt} Boss DMG`,
      variant: "xp",
    });
  };

  const handleSportClick = (opt: (typeof SPORT_OPTIONS)[number]) => {
    if (durationMin < opt.minMinutes) {
      haptic("tap");
      addToast({
        title: `Minimum ${opt.minMinutes}m required`,
        message: `${opt.label} requires at least ${opt.minMinutes} minutes.`,
        variant: "system",
      });
      return;
    }
    // Jagdish Lift-Before-Swim Guard on Today when no workout done and not a Rest Day
    const needsLiftFirstWarning =
      opt.kind === "cg_swim" &&
      isToday &&
      (day.workouts ?? []).length === 0 &&
      !day.restDay;
    if (needsLiftFirstWarning) {
      haptic("tap");
      setJagdishConfirmPending(true);
      return;
    }
    commitMovement(opt.kind, false);
  };

  const handleSaveManualSteps = () => {
    const parsed = Math.max(0, Math.min(60000, Math.round(Number(manualStepInput) || 0)));
    if (isToday) {
      store.setSamsungSteps(parsed, true);
    } else {
      useMonarchStore.setState((state) => {
        const prev = state.days[targetDateKey] ?? createEmptyDay(targetDateKey);
        return {
          ...state,
          days: {
            ...state.days,
            [targetDateKey]: {
              ...prev,
              samsungSteps: parsed,
              hcStepsLive: false,
              dayRevision: (prev.dayRevision ?? 0) + 1,
            },
          },
        };
      });
    }
    haptic("tap");
    addToast({
      title: `Steps updated (${targetDateKey.slice(5)})`,
      message: `${parsed.toLocaleString()} steps recorded.`,
      variant: "system",
    });
  };

  return (
    <div className="space-y-3">
      <DateTargetSwitcher
        targetDateKey={targetDateKey}
        todayKey={todayKey}
        yesterdayKey={yesterdayKey}
        onSelectDateKey={(nextKey) => {
          setTargetDateKey(nextKey);
          const nextDay = store.days[nextKey];
          setManualStepInput(String(nextDay?.samsungSteps ?? 0));
          setJagdishConfirmPending(false);
        }}
      />

      {/* Effective Steps Telemetry & Health Connect Action */}
      <div className="rounded-xl border border-white/10 bg-black/25 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] tracking-wider uppercase text-[var(--text-3)]">
              EFFECTIVE STEPS ({targetDateKey.slice(5)})
            </div>
            <div className="font-mono text-[20px] font-extrabold tabular-nums text-[var(--text-1)]">
              {stepStats.effectiveSteps.toLocaleString()}{" "}
              <span className="text-[12px] font-normal text-[var(--text-3)]">
                / {store.stepTarget.toLocaleString()}
              </span>
            </div>
            <div className="font-mono text-[10px] text-[var(--text-3)]">
              Pedometer: {stepStats.rawSteps.toLocaleString()} · Sport eq:{" "}
              {stepStats.sportStepEquiv.toLocaleString()}
              {day.swimBeforeLiftViolation ? " (Swim 0.5x Cap)" : ""}
            </div>
          </div>

          {onNativeApk ? (
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                if (hcStatus && hcStatus.grantedCount >= hcStatus.requiredCount) {
                  syncNativeHealthConnect(14);
                  addToast({
                    title: "Health Connect Sync Requested",
                    message: "Pulling 14-day steps, sleep & sports...",
                    variant: "system",
                  });
                } else {
                  requestNativeHealthConnectPermissions();
                }
              }}
              className="min-h-[44px] shrink-0 rounded-xl border border-emerald-400/45 bg-emerald-500/18 px-3 font-mono text-[11px] font-bold uppercase text-emerald-100"
            >
              {hcStatus && hcStatus.grantedCount >= hcStatus.requiredCount
                ? `Sync HC (${hcStatus.grantedCount}/${hcStatus.requiredCount})`
                : `Grant ${hcStatus?.grantedCount ?? 0}/7 HC`}
            </button>
          ) : (
            <span className="pointer-events-none rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 font-mono text-[10px] text-[var(--text-3)]">
              Web Mode
            </span>
          )}
        </div>
      </div>

      {/* 7 Duration Chips */}
      <div>
        <div className="mb-1.5 font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
          DURATION ({durationMin}m)
        </div>
        <div className="grid grid-cols-4 gap-2">
          {DURATION_CHIPS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                haptic("tap");
                setDurationMin(m);
              }}
              className={`min-h-[44px] rounded-xl border font-mono text-[11px] font-bold transition ${
                durationMin === m
                  ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                  : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
              }`}
            >
              {m}m
            </button>
          ))}
        </div>
      </div>

      {/* Jagdish Lift-Before-Swim Inline Confirmation */}
      {jagdishConfirmPending && (
        <div className="space-y-2 rounded-xl border border-amber-400/50 bg-amber-500/15 p-3">
          <div className="flex items-start gap-2 text-[12px] font-semibold text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>
              Jagdish Guard: Lift BEFORE Swim when training today. Swimming first
              drops today&apos;s workout &amp; boss damage by 0.5x.
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => commitMovement("cg_swim", true)}
              className="min-h-[44px] rounded-xl border border-amber-400/55 bg-amber-500/25 px-2.5 font-mono text-[10px] font-bold uppercase text-amber-100"
            >
              Swim Anyway (0.5x Cap)
            </button>
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                setJagdishConfirmPending(false);
              }}
              className="min-h-[44px] rounded-xl border border-white/15 bg-white/[0.06] px-2.5 font-mono text-[10px] font-bold uppercase text-[var(--text-1)]"
            >
              Cancel - Lift First
            </button>
          </div>
        </div>
      )}

      {/* Sport / Movement Buttons */}
      <div className="grid grid-cols-2 gap-2">
        {SPORT_OPTIONS.map((opt) => {
          const tooShort = durationMin < opt.minMinutes;
          const eq = previewStepEquiv(opt);
          return (
            <button
              key={opt.kind}
              type="button"
              onClick={() => handleSportClick(opt)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition ${
                tooShort
                  ? "border-white/8 bg-white/[0.02] opacity-55"
                  : "border-white/12 bg-white/[0.04] hover:border-white/25"
              }`}
            >
              <div className="text-[12px] font-bold text-[var(--text-1)]">
                {opt.label}
              </div>
              <div className="font-mono text-[10px] text-[var(--text-3)]">
                {tooShort
                  ? `Needs >=${opt.minMinutes}m`
                  : opt.kind === "cg_swim"
                    ? "Zone-2 cardio min (no step equiv)"
                    : opt.classA && pedometerActive
                      ? "+0 eq steps (counted in HC)"
                      : `+${eq.toLocaleString()} eq steps`}
              </div>
            </button>
          );
        })}
      </div>

      {/* Logged Today / Target Date Rows with 44px Inline Undo & Trash */}
      {day.movements.length > 0 && (
        <div className="space-y-1.5 border-t border-white/10 pt-2.5">
          <div className="font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
            LOGGED MOVEMENTS ({day.movements.length})
          </div>
          {day.movements.map((mv) => {
            const isRecent = mv.id === recentMvId;
            return (
              <div
                key={mv.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 ${
                  isRecent
                    ? "border-emerald-400/50 bg-emerald-500/12"
                    : "border-white/10 bg-white/[0.02]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-bold text-[var(--text-1)]">
                    {mv.label}
                    {typeof mv.durationMin === "number"
                      ? ` (${mv.durationMin}m)`
                      : ""}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-3)]">
                    +{mv.xpAwarded} XP
                    {mv.swimBeforeLiftViolation ? " · 0.5x Swim Penalty" : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      store.removeMovementEntry(targetDateKey, mv.id);
                    }}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2 font-mono text-[10px] font-bold text-amber-200"
                    aria-label={`Undo ${mv.label}`}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tap");
                      store.removeMovementEntry(targetDateKey, mv.id);
                    }}
                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-[var(--text-3)] hover:text-rose-200"
                    aria-label={`Delete ${mv.label}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Pedometer Override (unlocked for backfill; informational when HC live today) */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-3)]">
          <span>
            {day.hcStepsLive && isToday
              ? "HC Live Sync owns Today pedometer (manual override optional)"
              : `Manual Steps (${targetDateKey.slice(5)})`}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            value={manualStepInput}
            onChange={(e) => setManualStepInput(e.target.value)}
            placeholder="10000"
            className="min-h-[44px] flex-1 rounded-xl border border-white/12 bg-black/30 px-3 font-mono text-[13px] font-bold text-[var(--text-1)]"
          />
          <button
            type="button"
            onClick={handleSaveManualSteps}
            className="min-h-[44px] shrink-0 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
          >
            Save Steps
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="sys-btn min-h-[44px] w-full rounded-xl font-mono text-[11px] font-bold uppercase"
      >
        Done
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. ReadinessSheetBody (5-Block Authoritative Readiness & Recovery)
// ---------------------------------------------------------------------------
const SLEEP_PRESETS = [5.5, 6.5, 7.0, 7.5, 8.0, 8.5] as const;

export function ReadinessSheetBody({ onClose }: { onClose: () => void }) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);

  const [targetDateKey, setTargetDateKey] = useState<string>(todayKey);
  const readiness = useMemo(
    () => computeAuthoritativeReadinessAndFatigue(store, new Date()),
    [store]
  );

  const day = store.days[targetDateKey] ?? createEmptyDay(targetDateKey);
  const currentSleep = day.sleepUnionHours ?? day.sleepHours ?? 7.0;
  const breathGuardActive = Boolean(
    store.breathGuard?.active || readiness.breathGuardAutoTrigger
  );

  const tierTone =
    readiness.fatigueBand === "CRITICAL"
      ? "text-rose-200 border-rose-400/45 bg-rose-500/15"
      : readiness.fatigueBand === "STRAINED"
        ? "text-amber-200 border-amber-400/45 bg-amber-500/15"
        : "text-emerald-200 border-emerald-400/45 bg-emerald-500/15";

  const adjustSleep = (hours: number) => {
    const clamped = Math.max(0, Math.min(16, Math.round(hours * 10) / 10));
    store.setManualSleepHours(clamped, targetDateKey);
    haptic("tap");
  };

  return (
    <div className="space-y-3">
      <DateTargetSwitcher
        targetDateKey={targetDateKey}
        todayKey={todayKey}
        yesterdayKey={yesterdayKey}
        onSelectDateKey={setTargetDateKey}
      />

      {/* Block 1: Authoritative Readiness & ACWR Fatigue Gauge */}
      <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] tracking-wider uppercase text-[var(--text-3)]">
              READINESS &amp; ACWR FATIGUE
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[22px] font-extrabold text-[var(--text-1)]">
                {readiness.readinessScore}/100
              </span>
              <span className="font-mono text-[11px] font-bold text-[var(--sys-accent-text,var(--sys-accent))]">
                {readiness.readinessTier.replace("_", " ")}
              </span>
            </div>
          </div>

          <span
            className={`pointer-events-none rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold uppercase ${tierTone}`}
          >
            {readiness.fatigueBand} ({readiness.fatigueScore})
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 font-mono text-[10px] text-[var(--text-2)]">
          <div className="rounded-lg border border-white/8 bg-white/[0.02] p-2">
            <div className="text-[var(--text-3)]">ACWR</div>
            <div className="font-bold">
              {readiness.acwr !== null ? readiness.acwr.toFixed(2) : "Calibrating"}
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-white/[0.02] p-2">
            <div className="text-[var(--text-3)]">7d Sleep Debt</div>
            <div className="font-bold">
              {readiness.sleepDebtHours7d.toFixed(1)}h
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-white/[0.02] p-2">
            <div className="text-[var(--text-3)]">Lift Streak</div>
            <div className="font-bold">{readiness.consecutiveLiftDays}d</div>
          </div>
        </div>

        {readiness.reasons.length > 0 && (
          <div className="space-y-0.5 font-mono text-[10px] text-[var(--text-3)]">
            {readiness.reasons.slice(0, 3).map((r, i) => (
              <div key={i}>- {r}</div>
            ))}
          </div>
        )}
      </div>

      {/* Block 2: Auto-Armed Beru Guard & Action CTAs */}
      <div className="rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase text-[var(--text-1)]">
            <ShieldCheck className="h-4 w-4 text-[var(--sys-accent-text,var(--sys-accent))]" />
            Beru Advisory Guard
          </span>
          <span className="pointer-events-none font-mono text-[10px] text-[var(--omad-accent,var(--sys-accent-text))]">
            Fatigue x{readiness.fatigueMultiplier.toFixed(2)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              store.setGateRank("low_mana_rir2");
              if (!store.lowMana) store.toggleLowMana();
              haptic("tap");
              addToast({
                title: "Low Mana RIR 2 Armed",
                message: "100% effort weight preserved, RIR 2 caps axial spike.",
                variant: "system",
              });
            }}
            className={`min-h-[44px] rounded-xl border px-2.5 font-mono text-[10px] font-bold uppercase ${
              store.gateRank === "low_mana_rir2"
                ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.2)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.04] text-[var(--text-2)]"
            }`}
          >
            Low Mana RIR 2 (100%)
          </button>
          <button
            type="button"
            onClick={() => {
              const res = store.toggleRestDay();
              haptic("tap");
              addToast({
                title: res.isRest ? "Rest Day Logged" : "Rest Day Cleared",
                message: res.isRest ? "-1.5 Fatigue decay applied." : undefined,
                variant: "system",
              });
            }}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-2.5 font-mono text-[10px] font-bold uppercase text-[var(--text-2)]"
          >
            Rest Day (-1.5)
          </button>
        </div>
      </div>

      {/* Block 3: Sleep Union & Stepper */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[var(--text-3)]">
            <Moon className="h-3.5 w-3.5 text-[var(--omad-accent,var(--sys-accent-text))]" />
            SLEEP LOG ({targetDateKey.slice(5)})
          </span>
          <span className="font-mono text-[13px] font-extrabold text-[var(--text-1)]">
            {currentSleep.toFixed(1)} hrs
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {SLEEP_PRESETS.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => adjustSleep(h)}
              className={`min-h-[44px] rounded-xl border font-mono text-[11px] font-bold ${
                Math.abs(currentSleep - h) < 0.05
                  ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.18)] text-[var(--text-1)]"
                  : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
              }`}
            >
              {h.toFixed(1)}h
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => adjustSleep(currentSleep - 0.5)}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[12px] font-bold text-[var(--text-1)]"
          >
            -0.5h
          </button>
          <button
            type="button"
            onClick={() => adjustSleep(currentSleep + 0.5)}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[12px] font-bold text-[var(--text-1)]"
          >
            +0.5h
          </button>
        </div>
      </div>

      {/* Block 4: RHR & Foracort G Breath Guard */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
        <div className="flex items-center justify-between font-mono text-[11px]">
          <span className="flex items-center gap-1.5 text-[var(--text-2)]">
            <HeartPulse className="h-3.5 w-3.5 text-rose-300" />
            RHR Delta vs 14d
          </span>
          <span className="font-bold text-[var(--text-1)]">
            {readiness.rhrDeltaBpm !== null
              ? `${readiness.rhrDeltaBpm >= 0 ? "+" : ""}${readiness.rhrDeltaBpm} bpm`
              : "Calibrating"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            store.toggleBreathGuard(!store.breathGuard?.active, "User manual toggle");
            haptic("tap");
          }}
          className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3 font-mono text-[11px] font-bold uppercase transition ${
            breathGuardActive
              ? "border-amber-400/50 bg-amber-500/18 text-amber-100"
              : "border-white/12 bg-white/[0.04] text-[var(--text-2)]"
          }`}
        >
          <span className="flex items-center gap-2">
            <Wind className="h-4 w-4" />
            Foracort G Breath Guard
          </span>
          <span>{breathGuardActive ? "ARMED" : "OFF"}</span>
        </button>
      </div>

      {/* Block 5: Caffeine PK (t_half = 5h) */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
        <div className="flex items-center justify-between font-mono text-[11px]">
          <span className="flex items-center gap-1.5 text-[var(--text-2)]">
            <Coffee className="h-3.5 w-3.5 text-amber-300" />
            Active Caffeine (5h t_half)
          </span>
          <span className="font-bold text-[var(--text-1)]">
            {Math.round(readiness.caffeineActiveMg)} mg active
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              store.logCaffeine(90, "Espresso / Black Coffee", targetDateKey);
              haptic("tap");
            }}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[11px] font-bold text-[var(--text-1)]"
          >
            +90mg Espresso
          </button>
          <button
            type="button"
            onClick={() => {
              store.logCaffeine(160, "Cold Brew / Double", targetDateKey);
              haptic("tap");
            }}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[11px] font-bold text-[var(--text-1)]"
          >
            +160mg Cold Brew
          </button>
          <button
            type="button"
            onClick={() => {
              store.logCaffeine(40, "Green Tea", targetDateKey);
              haptic("tap");
            }}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[11px] font-bold text-[var(--text-1)]"
          >
            +40mg Tea
          </button>
          <button
            type="button"
            onClick={() => {
              useMonarchStore.setState((state) => {
                const d = state.days[targetDateKey];
                if (!d) return state;
                return {
                  ...state,
                  days: {
                    ...state.days,
                    [targetDateKey]: { ...d, caffeineLogs: [] },
                  },
                };
              });
              haptic("tap");
            }}
            className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.03] font-mono text-[11px] font-bold text-[var(--text-3)]"
          >
            Clear Day
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="sys-btn min-h-[44px] w-full rounded-xl font-mono text-[11px] font-bold uppercase"
      >
        Done
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. WeightSheetBody (3-way Scale Honesty, Huber-Holt, >8 kg Confirm Guard)
// ---------------------------------------------------------------------------
export function WeightSheetBody({ onClose }: { onClose: () => void }) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);

  const [targetDateKey, setTargetDateKey] = useState<string>(todayKey);
  const day = store.days[targetDateKey] ?? createEmptyDay(targetDateKey);

  const weightTrend = useMemo(
    () => recomputeWeightTrend(store.days),
    [store.days]
  );
  const waistTrend = useMemo(() => computeWaistTrend(store.days), [store.days]);

  const initialKg =
    day.scaleWeightKg ?? weightTrend.latestRawKg ?? weightTrend.latestEmaKg ?? 114.8;
  const [kgInput, setKgInput] = useState<string>(initialKg.toFixed(1));
  const [bfInput, setBfInput] = useState<string>(
    day.bodyFatPct != null ? String(day.bodyFatPct) : ""
  );
  const [waterPctInput, setWaterPctInput] = useState<string>(
    day.bodyWaterPct != null ? String(day.bodyWaterPct) : ""
  );
  const [waistInput, setWaistInput] = useState<string>(
    day.waistCm ? String(day.waistCm) : ""
  );
  const [impedanceOhm, setImpedanceOhm] = useState<number | null>(
    day.impedanceOhm ?? null
  );
  const [bleScanning, setBleScanning] = useState(false);
  const [bleStatusMsg, setBleStatusMsg] = useState<string | null>(null);
  const [anomalyConfirmKg, setAnomalyConfirmKg] = useState<number | null>(null);

  const onNativeApk = useClientCapability(() => isNativeApk(), false);
  const bleSupported = useClientCapability(() => canUseWebBluetooth(), false);
  const hcStatusRaw = useClientCapability(
    () => (isNativeApk() ? JSON.stringify(getNativeHealthConnectStatus()) : ""),
    ""
  );
  const hasNativeHc = useMemo(() => {
    if (!hcStatusRaw) return false;
    try {
      const parsed = JSON.parse(hcStatusRaw) as ReturnType<
        typeof getNativeHealthConnectStatus
      >;
      return parsed.grantedCount > 0;
    } catch {
      return false;
    }
  }, [hcStatusRaw]);

  const parsedKg = Math.round((Number(kgInput) || 0) * 10) / 10;

  const commitWeightSave = (confirmAnomaly = false) => {
    if (
      !Number.isFinite(parsedKg) ||
      parsedKg < WEIGHT_MIN_KG ||
      parsedKg > WEIGHT_MAX_KG
    ) {
      addToast({
        title: "Invalid scale weight",
        message: `Enter a weight between ${WEIGHT_MIN_KG} and ${WEIGHT_MAX_KG} kg.`,
        variant: "system",
      });
      return;
    }

    const refPrev = weightTrend.latestEmaKg || weightTrend.latestRawKg || 0;
    if (
      !confirmAnomaly &&
      refPrev > 0 &&
      Math.abs(parsedKg - refPrev) > WEIGHT_ANOMALY_JUMP_KG
    ) {
      haptic("tap");
      setAnomalyConfirmKg(parsedKg);
      return;
    }

    const parsedBf =
      bfInput.trim() !== "" && Number.isFinite(Number(bfInput))
        ? Number(bfInput)
        : null;
    const parsedWater =
      waterPctInput.trim() !== "" && Number.isFinite(Number(waterPctInput))
        ? Number(waterPctInput)
        : null;
    const parsedWaist =
      waistInput.trim() !== "" && Number.isFinite(Number(waistInput))
        ? Number(waistInput)
        : null;

    const res = store.logScaleWeight(
      parsedKg,
      parsedBf,
      parsedWater,
      targetDateKey,
      {
        manualOverride: confirmAnomaly ? parsedKg : null,
        impedanceOhm,
      }
    );

    if (parsedWaist !== null && parsedWaist >= 50 && parsedWaist <= 200) {
      store.logWaistCm(parsedWaist, targetDateKey);
    }

    setAnomalyConfirmKg(null);
    haptic("victory");
    playQuestComplete();
    addToast({
      title: `Weigh-in saved (${parsedKg.toFixed(1)} kg)`,
      message: `Huber-Holt EMA: ${res.ema.toFixed(1)} kg${
        res.xpAwarded ? ` · +${res.xpAwarded} XP` : ""
      }`,
      variant: "xp",
    });
    onClose();
  };

  const handleScanBle = async () => {
    setBleScanning(true);
    setBleStatusMsg("Step cleanly onto OKOK scale...");
    try {
      const reading = await readBleScaleWeight(18000);
      setKgInput(reading.weightKg.toFixed(1));
      if (reading.impedanceOhm !== undefined) {
        setImpedanceOhm(reading.impedanceOhm);
      }
      setBleStatusMsg(
        `Locked ${reading.weightKg.toFixed(1)} kg${
          reading.impedanceOhm !== undefined
            ? ` (Impedance ${reading.impedanceOhm} ohm - verify BF% in OKOK app)`
            : ""
        }`
      );
      haptic("set");
      playSystemPing();
    } catch (err) {
      setBleStatusMsg(
        err instanceof Error ? err.message : "BLE scan failed. Enter manually."
      );
    } finally {
      setBleScanning(false);
    }
  };

  return (
    <div className="space-y-3">
      <DateTargetSwitcher
        targetDateKey={targetDateKey}
        todayKey={todayKey}
        yesterdayKey={yesterdayKey}
        onSelectDateKey={(nextKey) => {
          setTargetDateKey(nextKey);
          const nextDay = store.days[nextKey];
          setKgInput(
            String(
              nextDay?.scaleWeightKg ??
                weightTrend.latestRawKg ??
                weightTrend.latestEmaKg ??
                114.8
            )
          );
          setBfInput(
            nextDay?.bodyFatPct !== null && nextDay?.bodyFatPct !== undefined
              ? String(nextDay.bodyFatPct)
              : ""
          );
          setWaterPctInput(
            nextDay?.bodyWaterPct !== null &&
              nextDay?.bodyWaterPct !== undefined
              ? String(nextDay.bodyWaterPct)
              : ""
          );
          setWaistInput(nextDay?.waistCm ? String(nextDay.waistCm) : "");
          setImpedanceOhm(nextDay?.impedanceOhm ?? null);
          setAnomalyConfirmKg(null);
        }}
      />

      {/* Huber-Holt Trend Header */}
      <div className="rounded-xl border border-white/10 bg-black/30 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
              HUBER-HOLT TREND (48H WATER SHIELD)
            </div>
            <div className="font-mono text-[20px] font-extrabold text-[var(--text-1)]">
              {weightTrend.latestEmaKg.toFixed(1)} kg EMA
            </div>
          </div>
          <div className="text-right font-mono text-[11px]">
            <div className="text-[var(--sys-accent-text,var(--sys-accent))]">
              {weightTrend.weeklyRateKg !== null
                ? `${weightTrend.weeklyRateKg >= 0 ? "+" : ""}${weightTrend.weeklyRateKg.toFixed(2)} kg/wk`
                : "Calibrating rate"}
            </div>
            {waistTrend.latestCm !== null && (
              <div className="text-[10px] text-[var(--text-3)]">
                Waist: {waistTrend.latestCm} cm
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3-Way Scale Honesty Banner / Trigger */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5 space-y-2">
        {onNativeApk && hasNativeHc ? (
          <button
            type="button"
            onClick={() => {
              haptic("tap");
              syncNativeHealthConnect(7);
              addToast({
                title: "OKOK Health Connect Sync Triggered",
                message: "Importing latest scale weight from Health Connect.",
                variant: "system",
              });
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/45 bg-emerald-500/18 px-3 font-mono text-[11px] font-bold uppercase text-emerald-100"
          >
            <Scale className="h-4 w-4" />
            Sync OKOK via Health Connect
          </button>
        ) : bleSupported ? (
          <button
            type="button"
            disabled={bleScanning}
            onClick={handleScanBle}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-1)] disabled:opacity-60"
          >
            <Bluetooth className="h-4 w-4" />
            {bleScanning ? "Listening for BLE Scale..." : "Scan BLE Scale"}
          </button>
        ) : (
          <div className="font-mono text-[10px] text-[var(--text-3)]">
            Enter morning fasted scale weight manually below (OKOK BLE sync
            requires Chrome Android HTTPS; APK reads Health Connect).
          </div>
        )}
        {bleStatusMsg && (
          <div className="font-mono text-[10px] text-[var(--sys-accent-text,var(--sys-accent))]">{bleStatusMsg}</div>
        )}
        {impedanceOhm !== null && (
          <div className="font-mono text-[10px] text-[var(--text-3)]">
            Passive Impedance: {impedanceOhm} ohm (verify %BF directly in OKOK
            app - no fake equation computed)
          </div>
        )}
      </div>

      {/* Main Stepper Row (56x44 -0.2 / input / 56x44 +0.2) */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            setKgInput(
              Math.max(WEIGHT_MIN_KG, (Number(kgInput) || 110) - 0.2).toFixed(1)
            );
          }}
          className="min-h-[44px] min-w-[56px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[12px] font-bold text-[var(--text-1)]"
        >
          -0.2
        </button>
        <input
          type="number"
          step="0.1"
          inputMode="decimal"
          value={kgInput}
          onChange={(e) => setKgInput(e.target.value)}
          className="min-h-[44px] flex-1 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-0)] px-3 text-center font-mono text-[18px] font-extrabold text-[var(--text-1)]"
          aria-label="Scale weight in kg"
        />
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            setKgInput(
              Math.min(WEIGHT_MAX_KG, (Number(kgInput) || 110) + 0.2).toFixed(1)
            );
          }}
          className="min-h-[44px] min-w-[56px] rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[12px] font-bold text-[var(--text-1)]"
        >
          +0.2
        </button>
      </div>

      {/* 3-Col Optional OKOK BF% / Water% / Waist cm */}
      <div className="grid grid-cols-3 gap-2">
        <label className="block space-y-1">
          <span className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            OKOK BF %
          </span>
          <input
            type="number"
            step="0.1"
            inputMode="decimal"
            value={bfInput}
            onChange={(e) => setBfInput(e.target.value)}
            placeholder="--"
            className="min-h-[44px] w-full rounded-xl border border-white/12 bg-black/30 px-2.5 font-mono text-[12px] text-[var(--text-1)]"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            Water %
          </span>
          <input
            type="number"
            step="0.1"
            inputMode="decimal"
            value={waterPctInput}
            onChange={(e) => setWaterPctInput(e.target.value)}
            placeholder="--"
            className="min-h-[44px] w-full rounded-xl border border-white/12 bg-black/30 px-2.5 font-mono text-[12px] text-[var(--text-1)]"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-mono text-[9px] font-bold uppercase text-[var(--text-3)]">
            Waist cm
          </span>
          <input
            type="number"
            step="0.5"
            inputMode="decimal"
            value={waistInput}
            onChange={(e) => setWaistInput(e.target.value)}
            placeholder="--"
            className="min-h-[44px] w-full rounded-xl border border-white/12 bg-black/30 px-2.5 font-mono text-[12px] text-[var(--text-1)]"
          />
        </label>
      </div>

      {/* > 8.0 kg Anomaly Confirmation Gate */}
      {anomalyConfirmKg !== null && (
        <div className="space-y-2 rounded-xl border border-amber-400/50 bg-amber-500/15 p-3">
          <div className="flex items-start gap-2 text-[12px] font-semibold text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>
              Large jump detected ({anomalyConfirmKg.toFixed(1)} kg vs{" "}
              {weightTrend.latestEmaKg.toFixed(1)} kg EMA &gt;{" "}
              {WEIGHT_ANOMALY_JUMP_KG} kg). Confirm override?
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => commitWeightSave(true)}
              className="min-h-[44px] rounded-xl border border-amber-400/55 bg-amber-500/25 px-2.5 font-mono text-[10px] font-bold uppercase text-amber-100"
            >
              Confirm {anomalyConfirmKg.toFixed(1)} kg
            </button>
            <button
              type="button"
              onClick={() => setAnomalyConfirmKg(null)}
              className="min-h-[44px] rounded-xl border border-white/15 bg-white/[0.06] px-2.5 font-mono text-[10px] font-bold uppercase text-[var(--text-1)]"
            >
              Edit Number
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => commitWeightSave(false)}
          className="flex min-h-[48px] w-full items-center justify-center rounded-xl font-mono text-[12px] font-extrabold tracking-wider uppercase"
          style={{
            background:
              "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
            color: "var(--sys-cta-fg, #ffffff)",
          }}
        >
          Save Morning Scale Weight
        </button>

        {day.scaleWeightKg !== null && (
          <button
            type="button"
            onClick={() => {
              store.removeScaleWeight(targetDateKey);
              haptic("tap");
              addToast({
                title: `Weight cleared (${targetDateKey.slice(5)})`,
                variant: "system",
              });
              onClose();
            }}
            className="min-h-[44px] w-full rounded-xl border border-rose-400/35 bg-rose-500/12 font-mono text-[11px] font-bold uppercase text-rose-200"
          >
            Remove {targetDateKey.slice(5)} Weigh-In
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. ContextSheetBody (Audio/Haptics Split, Context, Tusk, Beru Link)
// ---------------------------------------------------------------------------
function ContextSheetBody({
  onClose,
  onOpenReadiness,
}: {
  onClose: () => void;
  onOpenReadiness: () => void;
}) {
  const store = useMonarchStore();
  const muted = useClientCapability(() => isMuted(), false);
  const hapticMode = useClientCapability<HapticMode>(
    () => getHapticMode(),
    "full"
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {CONTEXT_LIST.map((ctx) => {
          const active = store.context === ctx.id;
          return (
            <button
              key={ctx.id}
              type="button"
              onClick={() => {
                haptic("tap");
                store.setContext(ctx.id);
              }}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition ${
                active
                  ? "border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] text-[var(--text-1)]"
                  : "border-white/12 bg-white/[0.03] text-[var(--text-2)]"
              }`}
            >
              <div className="font-mono text-[11px] font-bold uppercase">
                {ctx.shortLabel}
              </div>
              <div className="text-[10px] text-[var(--text-3)]">
                {formatArenaTitle(ctx.defaultArena)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Audio & Haptics Split */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2">
        <div className="font-mono text-[10px] font-bold tracking-wider uppercase text-[var(--text-3)]">
          SOUND &amp; HAPTICS
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              const nextMuted = !muted;
              store.setAudioPrefs({ audioMuted: nextMuted });
              if (!nextMuted) playSystemPing();
            }}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[11px] font-bold text-[var(--text-1)]"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-slate-400" />
            ) : (
              <Volume2 className="h-4 w-4 text-[var(--sys-accent-text,var(--sys-accent))]" />
            )}
            <span>Sound: {muted ? "Muted" : "On"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const order: HapticMode[] = ["full", "subtle", "off"];
              const next =
                order[(order.indexOf(hapticMode) + 1) % order.length];
              store.setAudioPrefs({ hapticMode: next });
            }}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[11px] font-bold text-[var(--text-1)]"
          >
            <Smartphone className="h-4 w-4 text-[var(--sys-accent-text,var(--sys-accent))]" />
            <span>Haptic: {hapticMode.toUpperCase()}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenReadiness();
          }}
          className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-3 font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
        >
          Beru Readiness -&gt;
        </button>
        <button
          type="button"
          onClick={() => {
            haptic("tap");
            store.toggleDebloat();
          }}
          className={`min-h-[44px] rounded-xl border px-3 font-mono text-[11px] font-bold uppercase ${
            store.debloatMode
              ? "border-amber-400/50 bg-amber-500/18 text-amber-100"
              : "border-white/12 bg-white/[0.04] text-[var(--text-2)]"
          }`}
        >
          Tusk Water Shield: {store.debloatMode ? "ON" : "OFF"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. ShadowGuardUrgeSurfBody (90s Foracort-G Safe -> <=250 kcal Protein Bridge)
// ---------------------------------------------------------------------------
const BRIDGE_OPTIONS = [
  {
    id: "whey_bridge",
    label: "1x Whey Isolate in Water",
    kcal: 120,
    proteinG: 24,
    fatG: 1,
    carbsG: 3,
  },
  {
    id: "skyr_bridge",
    label: "200g High-Protein Skyr",
    kcal: 130,
    proteinG: 22,
    fatG: 1,
    carbsG: 9,
  },
  {
    id: "eggs_bridge",
    label: "3 Boiled Eggs + Black Salt",
    kcal: 210,
    proteinG: 18,
    fatG: 15,
    carbsG: 1,
  },
] as const;

function ShadowGuardBody({ onClose }: { onClose: () => void }) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  const [remainingSec, setRemainingSec] = useState(90);
  const [phase, setPhase] = useState<"surf" | "bridge">("surf");

  useEffect(() => {
    if (phase !== "surf") return;
    const iv = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          clearInterval(iv);
          setPhase("bridge");
          playOmadSeal();
          store.completeUrgeSurf(todayKey);
          emitVfx({ kind: "urge_pulse", tone: "violet", intensity: 0.65 });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [phase, store, todayKey]);

  const elapsed = 90 - remainingSec;
  const cyclePos = elapsed % 14;
  const breathCue =
    cyclePos < 4
      ? "Inhale calmly through nose (4s)"
      : cyclePos < 8
        ? "Gentle top pause (4s)"
        : "Slow soft exhale (6s)";

  const handleBridgeLog = (opt: (typeof BRIDGE_OPTIONS)[number]) => {
    store.logCustomFood(opt.label, opt.kcal, opt.proteinG, "seal", todayKey, {
      carbsG: opt.carbsG,
      fatG: opt.fatG,
    });
    const res = store.logNightBridge(todayKey);
    haptic("victory");
    playOmadSeal();
    addToast({
      title: `Shadow Guard Bridge Sealed`,
      message: `${opt.label} (${opt.kcal} kcal) · +${res.xpAwarded} XP · +${res.goldEarned} G`,
      variant: "xp",
    });
    onClose();
  };

  return (
    <div className="space-y-3">
      {phase === "surf" ? (
        <>
          <div className="rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] p-4 text-center space-y-2">
            <div className="font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--omad-accent,var(--sys-accent-text))]">
              FORACORT G SAFE - 90S URGE SURF
            </div>
            <div className="font-mono text-[34px] font-extrabold tabular-nums text-[var(--text-1)]">
              {remainingSec}s
            </div>
            <div className="text-[13px] font-semibold text-[var(--text-1)]">
              {breathCue}
            </div>
            <p className="text-[11px] text-[var(--text-3)]">
              Craving peaks pass inside 90 seconds. Once clear, choose a strict
              &lt;=250 kcal high-protein bridge if real hunger remains.
            </p>
          </div>

          <button
            type="button"
            disabled={elapsed < 15}
            onClick={() => {
              store.completeUrgeSurf(todayKey);
              setPhase("bridge");
              haptic("tap");
            }}
            className="min-h-[44px] w-full rounded-xl border border-white/12 bg-white/[0.04] font-mono text-[11px] font-bold uppercase text-[var(--text-2)] disabled:opacity-45"
          >
            {elapsed < 15
              ? `Wait ${15 - elapsed}s minimum breath`
              : "Skip Remaining Surf -> Protein Bridge"}
          </button>
        </>
      ) : (
        <>
          <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/12 p-3 text-[12px] text-emerald-100">
            Urge surf complete (+XP). If still physically hungry, log one
            &lt;=250 kcal bridge meal below or dismiss to sleep fasted.
          </div>

          <div className="space-y-2">
            {BRIDGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleBridgeLog(opt)}
                className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-left transition hover:border-[var(--border-accent)]"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-bold text-[var(--text-1)]">
                    {opt.label}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-3)]">
                    {opt.kcal} kcal · {opt.proteinG}g Protein - Safe Bridge
                  </div>
                </div>
                <Utensils className="h-4 w-4 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="sys-btn min-h-[44px] w-full rounded-xl font-mono text-[11px] font-bold uppercase"
          >
            Craving Passed - Sleep Fasted
          </button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. OmadUnlockIntentBody (3-choice unlock intent after 1.2s Hold)
// ---------------------------------------------------------------------------
function OmadUnlockIntentBody({
  dateKey,
  onClose,
  onNeedProtein,
  onLateCraving,
}: {
  dateKey: string;
  onClose: () => void;
  onNeedProtein: () => void;
  onLateCraving: () => void;
}) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  return (
    <div className="space-y-2.5">
      <p className="text-[12px] text-[var(--text-2)]">
        Choose why you are unlocking tonight&apos;s sealed eating window:
      </p>

      <button
        type="button"
        onClick={() => {
          store.unsealOmad(dateKey);
          haptic("tap");
          onClose();
          onNeedProtein();
        }}
        className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/14 px-3 py-2 text-left"
      >
        <div>
          <div className="text-[13px] font-bold text-emerald-100">
            Need Protein Floor (&lt;120g / Whey Seal)
          </div>
          <div className="font-mono text-[10px] text-emerald-200/80">
            Unseals window and opens Fuel logger
          </div>
        </div>
        <Sparkles className="h-4 w-4 shrink-0 text-emerald-300" />
      </button>

      <button
        type="button"
        onClick={() => {
          haptic("tap");
          onClose();
          onLateCraving();
        }}
        className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.14)] px-3 py-2 text-left"
      >
        <div>
          <div className="text-[13px] font-bold text-[var(--text-1)]">
            Late Craving (22:00+ Shadow Guard)
          </div>
          <div className="font-mono text-[10px] text-[var(--text-2)]">
            Runs 90s Urge Surf + unlocks &lt;=250 kcal Protein Bridge
          </div>
        </div>
        <Wind className="h-4 w-4 shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]" />
      </button>

      <button
        type="button"
        onClick={() => {
          store.unlockDinnerSkip(dateKey);
          store.setTodayDinnerOutMode(true, dateKey);
          haptic("tap");
          addToast({
            title: "Party / Outing Flex Activated",
            message: "Window unlocked for 2-Meal Flex without streak loss.",
            variant: "system",
          });
          onClose();
        }}
        className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-500/14 px-3 py-2 text-left"
      >
        <div>
          <div className="text-[13px] font-bold text-amber-100">
            Party / Outing Flex / Logged By Mistake
          </div>
          <div className="font-mono text-[10px] text-amber-200/80">
            Reverts seal and switches window to 2-Meal Flex
          </div>
        </div>
        <Utensils className="h-4 w-4 shrink-0 text-amber-300" />
      </button>

      <button
        type="button"
        onClick={onClose}
        className="sys-btn min-h-[44px] w-full rounded-xl font-mono text-[11px] font-bold uppercase"
      >
        Keep Window Sealed
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. BriefFallbackBody (Clipboard permission fallback for Brief v2)
// ---------------------------------------------------------------------------
function BriefFallbackBody({
  briefText,
  onClose,
}: {
  briefText: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(briefText);
      setCopied(true);
      haptic("tap");
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="font-mono text-[11px] text-[var(--text-3)]">
        Copy your AI Coach Brief v2 below and paste directly into Claude /
        Gemini / ChatGPT.
      </p>
      <textarea
        readOnly
        value={briefText}
        rows={10}
        onFocus={(e) => e.currentTarget.select()}
        className="w-full rounded-xl border border-white/15 bg-black/45 p-3 font-mono text-[11px] text-[var(--text-1)]"
      />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border-accent)] bg-[rgba(var(--sys-rgb),0.16)] font-mono text-[11px] font-bold uppercase text-[var(--text-1)]"
        >
          {copied ? (
            <Check className="h-4 w-4" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
          {copied ? "Copied!" : "Copy Text"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="sys-btn min-h-[44px] rounded-xl font-mono text-[11px] font-bold uppercase"
        >
          Close
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Unified DeckModals Orchestrator
// ---------------------------------------------------------------------------
export type DeckModalKind =
  | "none"
  | "steps"
  | "weight"
  | "context"
  | "readiness"
  | "shadow_guard"
  | "omad_unlock"
  | "brief_fallback";

export interface DeckModalsProps {
  activeModal: DeckModalKind;
  onClose: () => void;
  onSwitchModal?: (next: DeckModalKind) => void;
  onOpenFuelForProtein?: () => void;
  fuelDateKey?: string;
  briefFallbackText?: string;
}

export function DeckModals({
  activeModal,
  onClose,
  onSwitchModal,
  onOpenFuelForProtein,
  fuelDateKey,
  briefFallbackText = "",
}: DeckModalsProps) {
  const todayKey = useTodayKey();

  return (
    <>
      <SheetModal
        open={activeModal === "steps"}
        onClose={onClose}
        title="Steps, Sport & Recovery Floor"
        subtitle="Health Connect + Zone-2 Sport Telemetry"
      >
        {activeModal === "steps" && <StepsSheetBody onClose={onClose} />}
      </SheetModal>

      <SheetModal
        open={activeModal === "readiness"}
        onClose={onClose}
        title="Readiness & Recovery"
        subtitle="ACWR - Sleep Union - RHR - Caffeine PK"
      >
        {activeModal === "readiness" && (
          <ReadinessSheetBody onClose={onClose} />
        )}
      </SheetModal>

      <SheetModal
        open={activeModal === "weight"}
        onClose={onClose}
        title="Scale Weight & Body Trend"
        subtitle="Huber-Holt Trend (48h water shield)"
      >
        {activeModal === "weight" && <WeightSheetBody onClose={onClose} />}
      </SheetModal>

      <SheetModal
        open={activeModal === "context"}
        onClose={onClose}
        title="Context & Sensory Controls"
        subtitle="Environment - Audio - Haptics"
      >
        {activeModal === "context" && (
          <ContextSheetBody
            onClose={onClose}
            onOpenReadiness={() => onSwitchModal?.("readiness")}
          />
        )}
      </SheetModal>

      <SheetModal
        open={activeModal === "shadow_guard"}
        onClose={onClose}
        title="Shadow Guard Protocol"
        subtitle="90s Urge Surf -> <=250 kcal Protein Bridge"
      >
        {activeModal === "shadow_guard" && (
          <ShadowGuardBody onClose={onClose} />
        )}
      </SheetModal>

      <SheetModal
        open={activeModal === "omad_unlock"}
        onClose={onClose}
        title="Unlock Sealed Window"
        subtitle="Select intent before reopening tonight's intake"
      >
        {activeModal === "omad_unlock" && (
          <OmadUnlockIntentBody
            dateKey={fuelDateKey ?? todayKey}
            onClose={onClose}
            onNeedProtein={() => onOpenFuelForProtein?.()}
            onLateCraving={() => onSwitchModal?.("shadow_guard")}
          />
        )}
      </SheetModal>

      <SheetModal
        open={activeModal === "brief_fallback"}
        onClose={onClose}
        title="AI Coach Brief v2"
        subtitle="Manual clipboard fallback"
      >
        {activeModal === "brief_fallback" && (
          <BriefFallbackBody briefText={briefFallbackText} onClose={onClose} />
        )}
      </SheetModal>
    </>
  );
}
