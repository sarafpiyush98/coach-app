import { computeMovementBossDamage } from "../boss-engine";
import type { NativeHealthConnectPayload } from "../native-bridge";
import { isValidWeightKg, shiftDateKey } from "../weight-engine";
import {
  applyMonarchXpBonus,
  createEmptyDay,
  EPOCH_START_DATE,
  getTodayKey,
  makeTimeIsoForDate,
  MOVEMENT_PRESETS,
  normalizeSplitId,
} from "./selectors";
import type {
  BreathGuardState,
  DayRecord,
  MonarchPersistedState,
  MovementLogEntry,
} from "./types";

export interface HcMergeResult {
  nextDays: Record<string, DayRecord>;
  daysUpdated: number;
  sportsAdded: number;
  addedXp: number;
  weightAddedOrUpdated: boolean;
  nextBodyFatPct: number | null;
  nextBreathGuard: BreathGuardState | undefined;
  updatedDates: string[];
  newlyFlaggedSwimBeforeLiftToday: boolean;
  message: string;
}

function sportGroupForDedup(kind: string): string {
  if (kind === "badminton_1h" || kind === "badminton_2h") return "badminton";
  return kind;
}

function isNearDuplicateMovement(
  existing: MovementLogEntry[],
  incomingId: string,
  incomingKind: string,
  incomingStartIso: string
): boolean {
  const targetGroup = sportGroupForDedup(incomingKind);
  const incomingMs = Date.parse(incomingStartIso);
  for (const m of existing) {
    if (m.id === incomingId) return true;
    if (
      sportGroupForDedup(m.kind) === targetGroup &&
      Number.isFinite(incomingMs)
    ) {
      const mMs = Date.parse(m.timeIso);
      if (Number.isFinite(mMs) && Math.abs(mMs - incomingMs) <= 30 * 60 * 1000) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure v4.0 Health Connect merger:
 * - +/- 30m same-sport dedup (protecting manual 1tap + HC duplicate double counts)
 * - Class A (cg_swim): 0 stepEquiv, checks chronology vs strength workout -> swimBeforeLiftViolation
 * - Sleep union + nap minutes + resting HR (restingHrBpm >= 14d median + 6 bpm for >=3d -> auto-arms breathGuard)
 * - Respects manualWeightOverride and awards scale weight XP idempotently via scaleWeightXpAwarded
 * - Enforces [40, 220] kg weight sanity & >8 kg jump guard
 */
export function mergeHealthConnectPayload(
  latest: MonarchPersistedState,
  payload: NativeHealthConnectPayload,
  opts?: { todayKey?: string }
): HcMergeResult {
  const todayKey = opts?.todayKey ?? getTodayKey();
  const mergedDays: Record<string, DayRecord> = { ...(latest.days ?? {}) };
  let daysUpdated = 0;
  let sportsAdded = 0;
  let addedXp = 0;
  let weightAddedOrUpdated = false;
  let nextBodyFatPct = latest.bodyFatPct;
  let latestBfDate = "";
  let newlyFlaggedSwimBeforeLiftToday = false;
  const updatedDates: string[] = [];

  for (const [dt, rec] of Object.entries(mergedDays)) {
    if (
      rec?.bodyFatPct !== null &&
      rec?.bodyFatPct !== undefined &&
      dt >= latestBfDate
    ) {
      latestBfDate = dt;
    }
  }

  const incomingDays = [...(payload.days ?? [])].sort((a, b) =>
    String(a?.date ?? "").localeCompare(String(b?.date ?? ""))
  );

  for (const dayData of incomingDays) {
    if (!dayData || !dayData.date || dayData.date < EPOCH_START_DATE) {
      continue;
    }

    const cur = mergedDays[dayData.date];
    const hasValidSteps =
      typeof dayData.steps === "number" &&
      Number.isFinite(dayData.steps) &&
      dayData.steps >= 0;
    const incomingSteps = hasValidSteps ? Math.round(dayData.steps as number) : null;

    const rawWeightCandidate =
      typeof dayData.weightKg === "number" && isValidWeightKg(dayData.weightKg)
        ? Math.round(dayData.weightKg * 10) / 10
        : null;
    const refWeight = cur?.scaleWeightKg ?? latest.weightEma;
    const validWeightKg =
      rawWeightCandidate !== null &&
      (!isValidWeightKg(refWeight) || Math.abs(rawWeightCandidate - refWeight) <= 8.0)
        ? rawWeightCandidate
        : null;

    const validBodyFat =
      typeof dayData.bodyFatPct === "number" &&
      Number.isFinite(dayData.bodyFatPct) &&
      dayData.bodyFatPct >= 5 &&
      dayData.bodyFatPct <= 60
        ? Math.round(dayData.bodyFatPct * 10) / 10
        : null;

    const validSleepUnion =
      typeof dayData.sleepUnionHours === "number" &&
      Number.isFinite(dayData.sleepUnionHours) &&
      dayData.sleepUnionHours > 0 &&
      dayData.sleepUnionHours <= 24
        ? Math.round(dayData.sleepUnionHours * 10) / 10
        : typeof dayData.sleepHours === "number" &&
            Number.isFinite(dayData.sleepHours) &&
            dayData.sleepHours > 0 &&
            dayData.sleepHours <= 24
          ? Math.round(dayData.sleepHours * 10) / 10
          : null;

    const validNapMin =
      typeof dayData.napMinutes === "number" &&
      Number.isFinite(dayData.napMinutes) &&
      dayData.napMinutes >= 0
        ? Math.round(dayData.napMinutes)
        : 0;

    const validRhr =
      typeof dayData.restingHrBpm === "number" &&
      Number.isFinite(dayData.restingHrBpm) &&
      dayData.restingHrBpm >= 35 &&
      dayData.restingHrBpm <= 125
        ? Math.round(dayData.restingHrBpm)
        : null;

    const validSwimMin =
      typeof dayData.swimSportMin === "number" &&
      Number.isFinite(dayData.swimSportMin) &&
      dayData.swimSportMin > 0
        ? Math.round(dayData.swimSportMin)
        : 0;

    const incomingSports = Array.isArray(dayData.sports) ? dayData.sports : [];

    const hasUsefulData =
      (incomingSteps !== null && incomingSteps > 0) ||
      validWeightKg !== null ||
      validBodyFat !== null ||
      validSleepUnion !== null ||
      validRhr !== null ||
      validSwimMin > 0 ||
      incomingSports.length > 0;

    if (!cur && !hasUsefulData) continue;

    const base = cur ?? createEmptyDay(dayData.date);
    let changed = false;

    let nextSteps = base.samsungSteps ?? 0;
    let nextHcBaseSteps = base.hcBaseSteps;
    let nextHcStepsLive = base.hcStepsLive;
    let nextPendingStepReset = base.pendingStepReset;
    let s10 = base.steps10kAwarded ?? false;
    let s15 = base.steps15kAwarded ?? false;
    const ledger = { ...(base.xpLedger ?? {}) };

    if (incomingSteps !== null) {
      nextHcBaseSteps = incomingSteps;
      const computedSteps = base.pendingStepReset
        ? incomingSteps
        : Math.max(base.samsungSteps ?? 0, incomingSteps);
      if (computedSteps !== nextSteps) {
        nextSteps = computedSteps;
        changed = true;
      }
      if (!base.hcStepsLive && incomingSteps > 0) {
        nextHcStepsLive = true;
        changed = true;
      }
      if (base.pendingStepReset) {
        nextPendingStepReset = false;
        changed = true;
      }

      if (nextSteps >= 10000 && !s10) {
        s10 = true;
        const x = 30;
        ledger.steps10kXp = (ledger.steps10kXp ?? 0) + x;
        addedXp += x;
        changed = true;
      }
      if (nextSteps >= 15000 && !s15) {
        s15 = true;
        const x = 15;
        ledger.steps15kXp = (ledger.steps15kXp ?? 0) + x;
        addedXp += x;
        changed = true;
      }
    }

    // Weight: respect manualWeightOverride strictly
    let nextWeightKg = base.scaleWeightKg;
    let nextScaleXpAwarded = base.scaleWeightXpAwarded ?? false;
    if (
      validWeightKg !== null &&
      base.manualWeightOverride === undefined &&
      base.manualWeightOverride !== null &&
      base.scaleWeightKg === null
    ) {
      nextWeightKg = validWeightKg;
      weightAddedOrUpdated = true;
      if (!nextScaleXpAwarded && (ledger.scaleWeightXp ?? 0) === 0) {
        addedXp += 15;
        ledger.scaleWeightXp = 15;
        nextScaleXpAwarded = true;
      }
      changed = true;
    } else if (
      validWeightKg !== null &&
      base.manualWeightOverride == null &&
      base.scaleWeightKg === null
    ) {
      nextWeightKg = validWeightKg;
      weightAddedOrUpdated = true;
      if (!nextScaleXpAwarded && (ledger.scaleWeightXp ?? 0) === 0) {
        addedXp += 15;
        ledger.scaleWeightXp = 15;
        nextScaleXpAwarded = true;
      }
      changed = true;
    }

    let nextBf = base.bodyFatPct;
    if (validBodyFat !== null && base.bodyFatPct !== validBodyFat) {
      nextBf = validBodyFat;
      changed = true;
    }
    if (
      nextBf !== null &&
      (dayData.date === todayKey || dayData.date >= latestBfDate)
    ) {
      latestBfDate = dayData.date;
      nextBodyFatPct = nextBf;
    }

    let nextSleep = base.sleepHours ?? null;
    let nextSleepUnion = base.sleepUnionHours ?? null;
    if (validSleepUnion !== null) {
      if (base.sleepHours !== validSleepUnion) {
        nextSleep = validSleepUnion;
        changed = true;
      }
      if (base.sleepUnionHours !== validSleepUnion) {
        nextSleepUnion = validSleepUnion;
        changed = true;
      }
    }

    let nextNap = base.napMinutes ?? 0;
    if (validNapMin > nextNap) {
      nextNap = validNapMin;
      changed = true;
    }

    let nextRhr = base.restingHrBpm ?? null;
    if (validRhr !== null && base.restingHrBpm !== validRhr) {
      nextRhr = validRhr;
      changed = true;
    }

    let nextSwimMin = base.swimSportMin;
    if (validSwimMin > 0 && validSwimMin > (base.swimSportMin ?? 0)) {
      nextSwimMin = validSwimMin;
      changed = true;
    }

    const strengthWorkoutsMs = (base.workouts ?? [])
      .filter((w) => normalizeSplitId(w.split as unknown as string) !== "cardio_pool")
      .map((w) => Date.parse(w.timeIso))
      .filter((ms) => Number.isFinite(ms));
    const earliestLiftMs =
      strengthWorkoutsMs.length > 0 ? Math.min(...strengthWorkoutsMs) : null;

    const existingMovements = [...(base.movements ?? [])];
    let nextFlex = base.activeFlexKcal;
    let daySportsAdded = 0;
    let daySwimViolation = Boolean(base.swimBeforeLiftViolation);

    for (const sp of incomingSports) {
      if (!sp || typeof sp.id !== "string" || !sp.id.trim()) continue;
      if (!(sp.kind in MOVEMENT_PRESETS)) continue;
      const startIso =
        typeof sp.startIso === "string" && sp.startIso.trim()
          ? sp.startIso
          : makeTimeIsoForDate(dayData.date);
      if (isNearDuplicateMovement(existingMovements, sp.id, sp.kind, startIso)) {
        continue;
      }

      const spMs = Date.parse(startIso);
      const isSwimBeforeLift =
        sp.kind === "cg_swim" &&
        earliestLiftMs !== null &&
        Number.isFinite(spMs) &&
        spMs < earliestLiftMs;

      if (isSwimBeforeLift) {
        if (!daySwimViolation && dayData.date === todayKey) {
          newlyFlaggedSwimBeforeLiftToday = true;
        }
        daySwimViolation = true;
      }

      const spec = MOVEMENT_PRESETS[sp.kind];
      const baseDmg = computeMovementBossDamage(sp.kind, {
        extractedShadowIds: latest.extractedShadowIds,
        shadowGrades: latest.shadowGrades,
        swimBeforeLiftViolation: isSwimBeforeLift,
      });
      void baseDmg;

      const candidateSportXp =
        isSwimBeforeLift
          ? 0
          : spec.xp > 0
            ? applyMonarchXpBonus(spec.xp, {
                ...latest,
                days: mergedDays,
                earnedXp: latest.earnedXp + addedXp,
              })
            : 0;
      const prevBestCardio = ledger.bestCardioXp ?? 0;
      const sportXp = Math.max(0, candidateSportXp - prevBestCardio);
      if (candidateSportXp > prevBestCardio) {
        ledger.bestCardioXp = candidateSportXp;
      }

      const entry: MovementLogEntry = {
        id: sp.id,
        timeIso: startIso,
        kind: sp.kind,
        label:
          typeof sp.label === "string" && sp.label.trim()
            ? sp.label.trim()
            : spec.label,
        durationMin:
          typeof sp.durationMin === "number" && sp.durationMin > 0
            ? Math.round(sp.durationMin)
            : spec.zone2Min,
        dataOrigin: sp.dataOrigin,
        isSamsungOrigin: sp.isSamsungOrigin,
        swimBeforeLiftViolation: isSwimBeforeLift || undefined,
        grantsFlex: spec.grantsFlex,
        xpAwarded: sportXp,
      };
      existingMovements.push(entry);
      addedXp += sportXp;
      if (spec.grantsFlex && !isSwimBeforeLift) {
        nextFlex = Math.min(600, Math.max(nextFlex, 220));
      }
      sportsAdded += 1;
      daySportsAdded += 1;
      changed = true;
    }

    if (changed) {
      daysUpdated += 1;
      updatedDates.push(dayData.date);
      mergedDays[dayData.date] = {
        ...base,
        dayRevision: (base.dayRevision ?? 0) + 1,
        samsungSteps: nextSteps,
        hcBaseSteps: nextHcBaseSteps,
        hcStepsLive: nextHcStepsLive,
        pendingStepReset: nextPendingStepReset,
        steps10kAwarded: s10,
        steps15kAwarded: s15,
        scaleWeightKg: nextWeightKg,
        scaleWeightXpAwarded: nextScaleXpAwarded,
        bodyFatPct: nextBf,
        sleepHours: nextSleep,
        sleepUnionHours: nextSleepUnion,
        napMinutes: nextNap > 0 ? nextNap : base.napMinutes,
        restingHrBpm: nextRhr,
        swimSportMin: nextSwimMin,
        swimBeforeLiftViolation: daySwimViolation || undefined,
        activeFlexKcal: nextFlex,
        movements: daySportsAdded > 0 ? existingMovements : base.movements,
        xpLedger: ledger,
      };
    }
  }

  // Evaluate RHR >= 14d median + 6 bpm (>= 3 consecutive days) auto-arm / >= 2d calm un-arm
  let nextBreathGuard = latest.breathGuard;
  const rhrWindow: Array<{ dt: string; rhr: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const dt = shiftDateKey(todayKey, -i);
    const val = mergedDays[dt]?.restingHrBpm;
    if (typeof val === "number" && Number.isFinite(val)) {
      rhrWindow.push({ dt, rhr: val });
    }
  }
  if (rhrWindow.length >= 4) {
    const baselineVals = rhrWindow.slice(0, -3).map((s) => s.rhr).sort((a, b) => a - b);
    if (baselineVals.length >= 1) {
      const mid = Math.floor(baselineVals.length / 2);
      const medianRhr =
        baselineVals.length % 2 === 1
          ? baselineVals[mid]
          : (baselineVals[mid - 1] + baselineVals[mid]) / 2;
      const tail3 = rhrWindow.slice(-3);
      const consecutiveSpike = tail3.every((s) => s.rhr >= medianRhr + 6);
      const tail2 = rhrWindow.slice(-2);
      const consecutiveCalm = tail2.length >= 2 && tail2.every((s) => s.rhr < medianRhr + 3);

      if (consecutiveSpike) {
        nextBreathGuard = {
          active: true,
          reason: `RHR +6 bpm over 14d median (${Math.round(medianRhr)} bpm) for 3d`,
          armedDate: latest.breathGuard?.armedDate ?? todayKey,
          calmDays: 0,
          source: "auto",
        };
      } else if (latest.breathGuard?.active && latest.breathGuard.source === "auto" && consecutiveCalm) {
        nextBreathGuard = {
          active: false,
          reason: "RHR stabilized within 14d baseline for 2 consecutive days",
          armedDate: latest.breathGuard.armedDate,
          calmDays: 2,
          source: "auto",
        };
      }
    }
  }

  const message =
    daysUpdated > 0 || sportsAdded > 0
      ? `Synced ${daysUpdated} day(s)${
          sportsAdded > 0
            ? `, +${sportsAdded} sport${sportsAdded === 1 ? "" : "s"}`
            : ""
        }.`
      : "Health Connect up to date.";

  return {
    nextDays: mergedDays,
    daysUpdated,
    sportsAdded,
    addedXp,
    weightAddedOrUpdated,
    nextBodyFatPct,
    nextBreathGuard,
    updatedDates,
    newlyFlaggedSwimBeforeLiftToday,
    message,
  };
}
