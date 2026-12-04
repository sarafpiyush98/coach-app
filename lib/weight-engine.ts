export const DEFAULT_EMA_ALPHA = 0.14;
export const DEFAULT_HOLT_BETA = 0.04;
export const MIN_TARGET_KCAL = 1650;
export const MAX_TARGET_KCAL = 2600;
export const WEIGHT_MIN_KG = 40;
export const WEIGHT_MAX_KG = 220;
export const WEIGHT_ANOMALY_JUMP_KG = 8.0;

export interface WeightDayLike {
  date?: string;
  scaleWeightKg: number | null;
  manualWeightOverride?: number | null;
  bodyWaterPct?: number | null;
  waistCm?: number | null;
  sleepHours?: number | null;
  sleepUnionHours?: number | null;
  dinnerOutMode?: boolean;
  dinnerSkipped?: boolean;
  highSodiumRaidDate?: string;
  creatineDone?: boolean;
  foods?: Array<{ kcal: number; carbsG?: number }>;
  workouts?: Array<{ split: string }>;
  movements?: Array<{ kind: string }>;
}

export type WeightFluctuationStatus = "water_spike" | "whoosh" | "steady";

export interface WeightSeriesPoint {
  date: string;
  raw: number | null;
  ema: number;
  huberClamped?: boolean;
}

export interface WeightTrendSummary {
  latestRawKg: number;
  latestEmaKg: number;
  bestEmaKg: number;
  rawVsEmaDeltaKg: number;
  weeklyRateKg: number | null;
  weighInCount14d: number;
  fluctuationStatus: WeightFluctuationStatus;
  fluctuationNote: string;
  emaByDate: Record<string, number>;
  series14d: WeightSeriesPoint[];
  latestWeighInDate: string | null;
  daysSinceLastWeighIn: number;
  isStale: boolean;
  slopeKgPerDay: number | null;
  sigmaKg: number;
  huberClampedDates: string[];
  anomalyRejectedDates: string[];
  waterTriggers: string[];
  recompWaterMask: boolean;
}

export type AdaptiveTdeeStatus =
  | "calibrating"
  | "too_fast"
  | "on_track"
  | "plateau"
  | "uptick"
  | "audit_logs";

export interface AdaptiveTdeeCheckin {
  status: AdaptiveTdeeStatus;
  avgLoggedKcal7d: number | null;
  loggedDaysCount7d: number;
  avgLoggedKcalWindow?: number | null;
  loggedDaysCountWindow?: number;
  estimatedTdeeKcal?: number | null;
  recommendedKcal: number;
  deltaKcal: number;
  cooldownActive?: boolean;
  daysUntilNextCheckin?: number;
  headline: string;
  detail: string;
}

export interface VesselEtaProjection {
  targetKg: number;
  remainingKg: number;
  reachable: boolean;
  weeksP25: number | null;
  weeksMedian: number | null;
  weeksP75: number | null;
  etaDateP25: string | null;
  etaDateMedian: string | null;
  etaDateP75: string | null;
  confidenceLabel: string;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseStrictDateUtcMs(dateKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt.getTime();
}

export function diffCalendarDays(fromKey: string, toKey: string): number {
  const a = parseStrictDateUtcMs(fromKey);
  const b = parseStrictDateUtcMs(toKey);
  if (a === null || b === null) return 1;
  return Math.round((b - a) / 86400000);
}

export function shiftDateKey(dateKey: string, offsetDays: number): string {
  const ms = parseStrictDateUtcMs(dateKey);
  if (ms === null) return dateKey;
  const d = new Date(ms + offsetDays * 86400000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isValidWeightKg(val: unknown): val is number {
  return (
    typeof val === "number" &&
    Number.isFinite(val) &&
    val >= WEIGHT_MIN_KG &&
    val <= WEIGHT_MAX_KG
  );
}

export function sanitizeWeightKg(val: unknown): number | null {
  if (!isValidWeightKg(val)) return null;
  return round1(val);
}

function getEffectiveRawWeight(day: WeightDayLike | undefined): number | null {
  if (!day) return null;
  if (isValidWeightKg(day.manualWeightOverride)) {
    return day.manualWeightOverride;
  }
  if (isValidWeightKg(day.scaleWeightKg)) {
    return day.scaleWeightKg;
  }
  return null;
}

export function detectWaterSpikeTriggers(
  days: Record<string, WeightDayLike>,
  targetDateKey: string
): string[] {
  const triggers: string[] = [];
  const d0 = days[targetDateKey];
  const d1 = days[shiftDateKey(targetDateKey, -1)];
  const d2 = days[shiftDateKey(targetDateKey, -2)];
  const recent = [d0, d1, d2].filter(Boolean) as WeightDayLike[];

  const hasSodiumOrHighCarb = recent.some((rec) => {
    const carbs = (rec.foods ?? []).reduce((s, f) => s + (f.carbsG || 0), 0);
    return Boolean(rec.dinnerOutMode || rec.highSodiumRaidDate || carbs >= 200);
  });
  if (hasSodiumOrHighCarb) {
    triggers.push("Sodium / glycogen load in prior 48h");
  }

  const hasLowerOrTrek = recent.some((rec) => {
    const lowerWo = (rec.workouts ?? []).some((w) =>
      ["lower_a", "lower_b", "ul_combo_a", "ul_combo_b"].includes(w.split)
    );
    const trek = (rec.movements ?? []).some((m) => m.kind === "sunrise_trek");
    return lowerWo || trek;
  });
  if (hasLowerOrTrek) {
    triggers.push("Lower-body / trek inflammation in prior 48h");
  }

  const hasShortSleep = recent.some((rec) => {
    const sleep = rec.sleepUnionHours ?? rec.sleepHours;
    return typeof sleep === "number" && Number.isFinite(sleep) && sleep > 0 && sleep < 6.0;
  });
  if (hasShortSleep) {
    triggers.push("Short sleep (<6.0h) fluid retention in prior 48h");
  }

  if (
    d0?.creatineDone &&
    !d1?.creatineDone &&
    typeof d0.bodyWaterPct === "number" &&
    typeof d1?.bodyWaterPct === "number" &&
    d0.bodyWaterPct - d1.bodyWaterPct >= 0.5
  ) {
    triggers.push("Intracellular creatine / water shift (+0.5%+ BIA)");
  }

  return triggers;
}

function computeWaistDelta14d(
  days: Record<string, WeightDayLike>,
  endDateKey: string
): number | null {
  const validWaists = Object.keys(days)
    .filter((k) => {
      if (parseStrictDateUtcMs(k) === null || k > endDateKey) return false;
      const w = days[k]?.waistCm;
      return typeof w === "number" && Number.isFinite(w) && w >= 50 && w <= 180;
    })
    .sort();
  if (validWaists.length < 2) return null;
  const latestKey = validWaists[validWaists.length - 1];
  const latestWaist = days[latestKey]!.waistCm as number;
  for (let i = validWaists.length - 2; i >= 0; i--) {
    const span = diffCalendarDays(validWaists[i], latestKey);
    if (span >= 7 && span <= 21) {
      return round1(latestWaist - (days[validWaists[i]]!.waistCm as number));
    }
  }
  return null;
}

function computeOlsSlopeKgPerDay(
  points: Array<{ dayOffset: number; y: number }>
): number | null {
  if (points.length < 4) return null;
  const n = points.length;
  const meanX = points.reduce((s, p) => s + p.dayOffset, 0) / n;
  const meanY = points.reduce((s, p) => s + p.y, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    const dx = p.dayOffset - meanX;
    num += dx * (p.y - meanY);
    den += dx * dx;
  }
  if (den <= 1e-6) return null;
  return num / den;
}

/**
 * Huber-Holt Trend Filter (v4.0):
 * Maintains continuous level w, slope b, and innovation scale sigma in full float
 * precision internally, rejecting extreme hardware glitches (>8 kg) and Huber-clamping
 * single-day sodium/glycogen spikes while tracking gap-aware drift cleanly.
 */
export function recomputeWeightTrend(
  days: Record<string, WeightDayLike>,
  baselineEma = 112.4,
  baselineRaw = 112.4,
  alpha = DEFAULT_EMA_ALPHA,
  refDateKey?: string,
  opts?: { minDateKey?: string }
): WeightTrendSummary {
  const minDateKey = opts?.minDateKey;

  const validDates = Object.keys(days)
    .filter((k) => {
      if (parseStrictDateUtcMs(k) === null) return false;
      if (refDateKey && k > refDateKey) return false;
      if (minDateKey && k < minDateKey) return false;
      return getEffectiveRawWeight(days[k]) !== null;
    })
    .sort();

  const fallbackToday = localDateKey();
  const latestValid = validDates.length > 0 ? validDates[validDates.length - 1] : null;
  const endDateKey =
    refDateKey ||
    (latestValid && latestValid > fallbackToday ? latestValid : fallbackToday);

  const emaByDate: Record<string, number> = {};
  const huberClampedDates: string[] = [];
  const anomalyRejectedDates: string[] = [];

  let prevDate: string | null = null;
  let w = isValidWeightKg(baselineEma) ? baselineEma : 112.4;
  let b = 0;
  let sigma = clamp(0.007 * w, 0.45, 1.35);
  let bestEmaKg = round1(w);
  let latestRawKg = isValidWeightKg(baselineRaw) ? round1(baselineRaw) : round1(w);
  let latestAcceptedDate: string | null = null;
  const beta = DEFAULT_HOLT_BETA;

  for (const dt of validDates) {
    const raw = getEffectiveRawWeight(days[dt]) as number;
    const g =
      prevDate === null ? 1 : Math.min(7, Math.max(1, diffCalendarDays(prevDate, dt)));
    const wPred = prevDate === null ? w : w + b * g;
    const innovation = raw - wPred;

    if (prevDate !== null && Math.abs(innovation) > WEIGHT_ANOMALY_JUMP_KG) {
      anomalyRejectedDates.push(dt);
      continue;
    }

    const effAlpha = 1 - Math.pow(1 - alpha, g);
    const k = Math.max(0.65, 1.5 * sigma);
    const absErr = Math.abs(innovation);
    const huberWeight = absErr <= k || absErr === 0 ? 1 : k / absErr;
    if (absErr > k && prevDate !== null) {
      huberClampedDates.push(dt);
    }

    const wNext = wPred + effAlpha * innovation * huberWeight;
    const bNext =
      prevDate === null
        ? 0
        : clamp(b + beta * ((wNext - w) / g - b) * huberWeight, -0.35, 0.25);
    const sigmaNext = clamp(0.85 * sigma + 0.15 * Math.min(absErr, 2.5 * sigma), 0.45, 1.35);

    w = wNext;
    b = bNext;
    sigma = sigmaNext;

    const roundedW = round1(w);
    emaByDate[dt] = roundedW;
    bestEmaKg = Math.min(bestEmaKg, roundedW);
    latestRawKg = round1(raw);
    prevDate = dt;
    latestAcceptedDate = dt;
  }

  const latestEmaKg = latestAcceptedDate !== null ? round1(w) : round1(baselineEma);
  const rawVsEmaDeltaKg = round1(latestRawKg - latestEmaKg);

  const windowStartKey = shiftDateKey(endDateKey, -13);
  const series14d: WeightSeriesPoint[] = [];
  let carriedEma = isValidWeightKg(baselineEma) ? round1(baselineEma) : 112.4;
  for (const dt of validDates) {
    if (emaByDate[dt] === undefined) continue;
    if (dt < windowStartKey) {
      carriedEma = emaByDate[dt];
    } else {
      break;
    }
  }

  let weighInCount14d = 0;
  const huberSet = new Set(huberClampedDates);
  const acceptedIn14dPoints: Array<{ dayOffset: number; y: number }> = [];

  for (let i = 0; i < 14; i++) {
    const dt = shiftDateKey(windowStartKey, i);
    const rec = days[dt];
    const effectiveRaw = getEffectiveRawWeight(rec);
    const validForSeries =
      effectiveRaw !== null && !anomalyRejectedDates.includes(dt);
    const raw = validForSeries ? round1(effectiveRaw) : null;
    if (raw !== null) {
      weighInCount14d += 1;
    }
    if (emaByDate[dt] !== undefined) {
      carriedEma = emaByDate[dt];
      acceptedIn14dPoints.push({ dayOffset: i, y: emaByDate[dt] });
    }
    series14d.push({
      date: dt,
      raw,
      ema: carriedEma,
      huberClamped: huberSet.has(dt) || undefined,
    });
  }

  const daysSinceLastWeighIn =
    latestAcceptedDate !== null
      ? Math.max(0, diffCalendarDays(latestAcceptedDate, endDateKey))
      : 99;
  const isStale = latestAcceptedDate === null || daysSinceLastWeighIn > 5;

  const olsPoints: Array<{ dayOffset: number; y: number }> = [];
  for (const dt of validDates) {
    if (emaByDate[dt] === undefined) continue;
    const diff = diffCalendarDays(endDateKey, dt);
    if (diff >= -20 && diff <= 0) {
      olsPoints.push({ dayOffset: diff, y: emaByDate[dt] });
    }
  }
  const olsSlope = computeOlsSlopeKgPerDay(
    olsPoints.length >= 4 ? olsPoints : acceptedIn14dPoints
  );

  let weeklyRateKg: number | null = null;
  if (olsSlope !== null && validDates.length >= 4) {
    weeklyRateKg = round2(olsSlope * 7);
  } else {
    const acceptedDates = validDates.filter((d) => emaByDate[d] !== undefined);
    if (acceptedDates.length >= 2) {
      const latestDt = acceptedDates[acceptedDates.length - 1];
      let bestAnchor: { dt: string; span: number } | null = null;
      for (let i = acceptedDates.length - 2; i >= 0; i--) {
        const candidateDt = acceptedDates[i];
        const span = diffCalendarDays(candidateDt, latestDt);
        if (span < 4) continue;
        if (span > 28 && bestAnchor) break;
        if (!bestAnchor) {
          bestAnchor = { dt: candidateDt, span };
        } else if (Math.abs(span - 10) < Math.abs(bestAnchor.span - 10)) {
          bestAnchor = { dt: candidateDt, span };
        }
        if (span >= 7 && span <= 14) {
          bestAnchor = { dt: candidateDt, span };
          break;
        }
      }
      if (bestAnchor && bestAnchor.span >= 4) {
        const anchorEma = emaByDate[bestAnchor.dt];
        weeklyRateKg = round2(((latestEmaKg - anchorEma) / bestAnchor.span) * 7);
      }
    }
  }

  const waterTriggers =
    latestAcceptedDate !== null ? detectWaterSpikeTriggers(days, latestAcceptedDate) : [];
  const waistDelta14d = computeWaistDelta14d(days, endDateKey);
  const recompWaterMask =
    waistDelta14d !== null &&
    waistDelta14d <= -0.8 &&
    (weeklyRateKg === null || weeklyRateKg >= -0.2);

  let fluctuationStatus: WeightFluctuationStatus = "steady";
  let fluctuationNote =
    "Scale weight is tracking cleanly with your trend (normal daily noise is +/-0.8 kg).";

  const latestHuberClamped =
    latestAcceptedDate !== null && huberSet.has(latestAcceptedDate);

  if (recompWaterMask && rawVsEmaDeltaKg >= 0.4) {
    fluctuationStatus = "water_spike";
    fluctuationNote = `Waist down ${waistDelta14d} cm over 14d while scale holds (+${rawVsEmaDeltaKg} kg): classic recomposition + intramuscular hydration mask.`;
  } else if (rawVsEmaDeltaKg >= 1.2) {
    fluctuationStatus = "water_spike";
    const whyText =
      waterTriggers.length > 0 ? waterTriggers[0] : "sodium, glycogen, or travel water swing";
    fluctuationNote = latestHuberClamped
      ? `+${rawVsEmaDeltaKg} kg above trend (${whyText}). Trend stays shielded by Huber dampener; hold protein & hydration steady.`
      : `+${rawVsEmaDeltaKg} kg above trend (${whyText}). Stay calm and keep hydration + steps steady.`;
  } else if (rawVsEmaDeltaKg <= -1.0) {
    fluctuationStatus = "whoosh";
    fluctuationNote = `${rawVsEmaDeltaKg} kg below trend - post-deficit water drop. Keep hitting your protein & >=1,650 kcal floor.`;
  }

  return {
    latestRawKg,
    latestEmaKg,
    bestEmaKg,
    rawVsEmaDeltaKg,
    weeklyRateKg,
    weighInCount14d,
    fluctuationStatus,
    fluctuationNote,
    emaByDate,
    series14d,
    latestWeighInDate: latestAcceptedDate,
    daysSinceLastWeighIn,
    isStale,
    slopeKgPerDay: olsSlope !== null ? round2(olsSlope) : validDates.length >= 2 ? round2(b) : null,
    sigmaKg: round2(sigma),
    huberClampedDates,
    anomalyRejectedDates,
    waterTriggers,
    recompWaterMask,
  };
}

/**
 * Window-aligned OLS Adaptive TDEE Check-In (v4.0):
 * - Enforces MIN_TARGET_KCAL = 1650 floor and [1650, 2600] clamp
 * - Uses finalized closed days (dt < endKey with >= 800 kcal)
 * - Detects under-logging (<17 * trendKg with stagnant weight) before slashing calories
 * - Respects 7-day check-in cooldown via lastTdeeCheckinDate
 */
export function computeAdaptiveTdeeCheckin(
  days: Record<string, WeightDayLike>,
  currentTargetKcal: number,
  trend: WeightTrendSummary,
  refDateKey?: string,
  lastTdeeCheckinDate?: string | null
): AdaptiveTdeeCheckin {
  const endKey = refDateKey || localDateKey();
  const safeCurrent = clamp(Math.round(currentTargetKcal || 1800), MIN_TARGET_KCAL, MAX_TARGET_KCAL);

  const closedKcals7d: number[] = [];
  const closedKcals14d: number[] = [];
  for (let i = 1; i <= 14; i++) {
    const dt = shiftDateKey(endKey, -i);
    const foods = days[dt]?.foods ?? [];
    const total = foods.reduce((sum, f) => sum + (f.kcal || 0), 0);
    if (total >= 800) {
      closedKcals14d.push(total);
      if (i <= 7) {
        closedKcals7d.push(total);
      }
    }
  }

  const loggedDaysCount7d = closedKcals7d.length;
  const avgLoggedKcal7d =
    loggedDaysCount7d > 0
      ? Math.round(closedKcals7d.reduce((a, b) => a + b, 0) / loggedDaysCount7d)
      : null;

  const loggedDaysCountWindow = closedKcals14d.length;
  const avgLoggedKcalWindow =
    loggedDaysCountWindow > 0
      ? Math.round(closedKcals14d.reduce((a, b) => a + b, 0) / loggedDaysCountWindow)
      : null;

  const daysSinceCheckin = lastTdeeCheckinDate
    ? diffCalendarDays(lastTdeeCheckinDate, endKey)
    : 99;
  const cooldownActive = Boolean(lastTdeeCheckinDate && daysSinceCheckin >= 0 && daysSinceCheckin < 7);
  const daysUntilNextCheckin = cooldownActive ? Math.max(1, 7 - daysSinceCheckin) : 0;

  if (trend.weighInCount14d < 4 || trend.weeklyRateKg === null || trend.isStale) {
    return {
      status: "calibrating",
      avgLoggedKcal7d,
      loggedDaysCount7d,
      avgLoggedKcalWindow,
      loggedDaysCountWindow,
      estimatedTdeeKcal: null,
      recommendedKcal: safeCurrent,
      deltaKcal: 0,
      cooldownActive,
      daysUntilNextCheckin,
      headline: `Calibrating trend (${trend.weighInCount14d}/4 weigh-ins in 14d)`,
      detail:
        "Log 4+ morning weigh-ins over 14 days and full closed-day OMAD intake to unlock adaptive OLS expenditure calibration.",
    };
  }

  const rate = trend.weeklyRateKg;
  const dailyRateKg = trend.slopeKgPerDay ?? rate / 7;
  const windowIntake = avgLoggedKcalWindow ?? avgLoggedKcal7d;
  const estimatedTdeeKcal =
    windowIntake !== null && loggedDaysCountWindow >= 6
      ? Math.round(windowIntake - dailyRateKg * 7700)
      : null;

  // Under-logging audit guard (< 17 * kg intake paired with flat weight)
  const implausibleLowThreshold = Math.round(17 * trend.latestEmaKg);
  if (
    windowIntake !== null &&
    loggedDaysCountWindow >= 4 &&
    windowIntake < implausibleLowThreshold &&
    rate > -0.25 &&
    !trend.recompWaterMask
  ) {
    return {
      status: "audit_logs",
      avgLoggedKcal7d,
      loggedDaysCount7d,
      avgLoggedKcalWindow,
      loggedDaysCountWindow,
      estimatedTdeeKcal,
      recommendedKcal: safeCurrent,
      deltaKcal: 0,
      cooldownActive,
      daysUntilNextCheckin,
      headline: `Hold ${safeCurrent} kcal - audit oil/sauces before cutting`,
      detail: `Logged avg (${windowIntake} kcal) is under 17 kcal/kg (${implausibleLowThreshold} kcal) while weight trend is ${rate >= 0 ? `+${rate}` : rate} kg/wk. Measure restaurant oils/drinks honestly before reducing target.`,
    };
  }

  if (rate < -1.25) {
    const recommendedKcal = clamp(safeCurrent + 150, MIN_TARGET_KCAL, 2200);
    return {
      status: "too_fast",
      avgLoggedKcal7d,
      loggedDaysCount7d,
      avgLoggedKcalWindow,
      loggedDaysCountWindow,
      estimatedTdeeKcal,
      recommendedKcal,
      deltaKcal: recommendedKcal - safeCurrent,
      cooldownActive,
      daysUntilNextCheckin,
      headline: `Losing fast (${rate} kg/wk) - raise ceiling to ${recommendedKcal} kcal`,
      detail:
        "Dropping >1.25 kg/wk risks bench strength loss, gallbladder stress, and rebound cravings. Add +150 kcal of whole food.",
    };
  }

  if (rate <= -0.45) {
    return {
      status: "on_track",
      avgLoggedKcal7d,
      loggedDaysCount7d,
      avgLoggedKcalWindow,
      loggedDaysCountWindow,
      estimatedTdeeKcal,
      recommendedKcal: safeCurrent,
      deltaKcal: 0,
      cooldownActive,
      daysUntilNextCheckin,
      headline: `On target (${rate} kg/wk) - hold ${safeCurrent} kcal`,
      detail:
        "Ideal cut pace (~0.5-1.1% bodyweight/wk) to strip fat while driving your 100 kg bench progression.",
    };
  }

  if (rate <= 0.15) {
    const adherenceTight =
      avgLoggedKcal7d !== null &&
      loggedDaysCount7d >= 4 &&
      avgLoggedKcal7d <= safeCurrent + 100;
    const rawRec = adherenceTight
      ? Math.max(MIN_TARGET_KCAL, safeCurrent - 100)
      : safeCurrent;
    const recommendedKcal = cooldownActive ? safeCurrent : rawRec;
    return {
      status: "plateau",
      avgLoggedKcal7d,
      loggedDaysCount7d,
      avgLoggedKcalWindow,
      loggedDaysCountWindow,
      estimatedTdeeKcal,
      recommendedKcal,
      deltaKcal: recommendedKcal - safeCurrent,
      cooldownActive,
      daysUntilNextCheckin,
      headline:
        recommendedKcal < safeCurrent
          ? `Flat trend (${rate >= 0 ? `+${rate}` : rate} kg/wk) - trim to ${recommendedKcal} kcal`
          : `Flat trend (${rate >= 0 ? `+${rate}` : rate} kg/wk) - hold ${safeCurrent} kcal`,
      detail: trend.recompWaterMask
        ? "Waist circumference is shrinking rapidly while intramuscular/water weight holds. Hold steady."
        : recommendedKcal < safeCurrent
          ? "Intake is tight and trend slowed. A -100 kcal trim or +1.5k daily steps restores steady loss."
          : "Verify restaurant sauces, oils, and weekend logs before cutting calories below your current target.",
    };
  }

  return {
    status: "uptick",
    avgLoggedKcal7d,
    loggedDaysCount7d,
    avgLoggedKcalWindow,
    loggedDaysCountWindow,
    estimatedTdeeKcal,
    recommendedKcal: safeCurrent,
    deltaKcal: 0,
    cooldownActive,
    daysUntilNextCheckin,
    headline: `Trend ticked up (+${rate} kg/wk) - hold calmly at ${safeCurrent} kcal`,
    detail:
      "Weight naturally fluctuates up after travel, salt, hard training, or restaurant meals. Never drop below 1,650 kcal; hit 165g+ protein, 4L water, and 12k steps as water clears.",
  };
}

export function computeVesselEtaProjection(
  trend: WeightTrendSummary,
  targetKg: number,
  refDateKey?: string
): VesselEtaProjection {
  const endKey = refDateKey || localDateKey();
  const remainingKg = round1(Math.max(0, trend.latestEmaKg - targetKg));
  if (remainingKg <= 0) {
    return {
      targetKg,
      remainingKg: 0,
      reachable: true,
      weeksP25: 0,
      weeksMedian: 0,
      weeksP75: 0,
      etaDateP25: endKey,
      etaDateMedian: endKey,
      etaDateP75: endKey,
      confidenceLabel: "SLAIN",
    };
  }

  const rate = trend.weeklyRateKg;
  if (
    trend.weighInCount14d < 5 ||
    rate === null ||
    rate >= -0.15 ||
    trend.isStale
  ) {
    return {
      targetKg,
      remainingKg,
      reachable: false,
      weeksP25: null,
      weeksMedian: null,
      weeksP75: null,
      etaDateP25: null,
      etaDateMedian: null,
      etaDateP75: null,
      confidenceLabel: "Calibrating ETA",
    };
  }

  const lossPerWeek = Math.abs(rate);
  const slack = remainingKg > 8 ? 1.1 : 1.0;
  const medianWeeks = round1((remainingKg / lossPerWeek) * slack);
  const fastWeeks = round1(Math.max(0.5, medianWeeks * 0.78));
  const slowWeeks = round1(medianWeeks * 1.28);

  return {
    targetKg,
    remainingKg,
    reachable: true,
    weeksP25: fastWeeks,
    weeksMedian: medianWeeks,
    weeksP75: slowWeeks,
    etaDateP25: shiftDateKey(endKey, Math.round(fastWeeks * 7)),
    etaDateMedian: shiftDateKey(endKey, Math.round(medianWeeks * 7)),
    etaDateP75: shiftDateKey(endKey, Math.round(slowWeeks * 7)),
    confidenceLabel: `P25-P75: ${fastWeeks}-${slowWeeks} wks`,
  };
}
