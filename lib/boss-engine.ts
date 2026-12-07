import { VESSEL_BOSSES, type VesselBossDef } from "./catalog/lore";
import { inferExerciseMetadata } from "./catalog/workouts";
import {
  applyMonarchXpBonus,
  calibratedE1rm,
  computeDailyQuestStatus,
  computeReadingStreak,
  computeStreakAndCombo,
  effectiveCrashFloor,
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  FAT_FLOOR_G,
  getDailyReadingPages,
  getDailyTotals,
  getFloorRankBadge,
  getLastWorkoutEffort,
  getTodayKey,
  getVerifiedBenchE1rm,
  isOmadWindowAdhered,
  levelFromMonarchXp,
  normalizeGateRankId,
  normalizeSplitId,
  questFloorProteinG,
} from "./store/selectors";
import type {
  ArmorBreakTier,
  BossPhase,
  ConsumableId,
  DayRecord,
  FatigueBand,
  MonarchPersistedState,
  MovementKind,
  ReadinessTier,
  ShadowGrade,
  ShadowId,
  WorkoutCombatMeta,
  WorkoutLogSummary,
} from "./store/types";
import { diffCalendarDays, shiftDateKey } from "./weight-engine";

export { VESSEL_BOSSES, type VesselBossDef };
export type { FatigueBand };

export type BossSigilId =
  | "fang"
  | "hound"
  | "helm"
  | "blade"
  | "anvil"
  | "crown"
  | "lightning"
  | "wings"
  | "eye";

export type SystemThemeId =
  | "monarch_cyan"
  | "blood_igris"
  | "shadow_violet"
  | "white_flame";

export const SHADOW_GRADING_COSTS: Record<ShadowGrade, number> = {
  1: 0,
  2: 600,
  3: 1200,
  4: 2500,
};

export interface DungeonBossDef {
  id: string;
  name: string;
  dungeon: string;
  floor: number;
  campaignFloorMilestone: number;
  gauntletBadge: string;
  hpMax: number;
  rewardGold: number;
  weakness: string;
  sigil: BossSigilId;
}

export interface DungeonRaidState {
  totalDamageDealt: number;
  currentBoss: DungeonBossDef;
  currentBossDamageDealt: number;
  currentBossHpRemaining: number;
  currentBossHpPct: number;
  bossPhase: BossPhase;
  slainBosses: DungeonBossDef[];
  nextBoss: DungeonBossDef | null;
  demonCastleFloor: number;
  floorRankBadge: { label: string; toneClass: string };
  abyssalCycle: number;
  bossSlayGoldTotal: number;
  executionGoldTotal: number;
  armorBreakGoldTotal: number;
  todayDamageDealt: number;
  todayDailyCapRemaining: number;
}

export interface IronTrialWave {
  label: string;
  targetKg: number;
  cleared: boolean;
}

export interface IronTrialBoss {
  id: string;
  name: string;
  title: string;
  liftLabel: string;
  currentKg: number;
  currentRollingKg: number;
  peakKg: number;
  targetKg: number;
  pct: number;
  cleared: boolean;
  spotterLocked?: boolean;
  waves: IronTrialWave[];
}

export interface SystemTitleDef {
  id: string;
  name: string;
  description: string;
  requirement: string;
  bonusTag: string;
  combatFlatDmg?: number;
  combatPctBonus?: number;
}

export interface SystemStoreItem {
  id: string;
  category: "theme" | "pass" | "consumable";
  name: string;
  description: string;
  costGold: number;
  themeId?: SystemThemeId;
  consumableId?: ConsumableId;
  accentHex: string;
  tag: string;
}

export type JobClassName =
  | "Awakened Player"
  | "Dungeon Striker"
  | "Shadow Vanguard"
  | "Necromancer"
  | "Shadow Monarch";

export interface AuthoritativeReadinessSummary {
  readinessScore: number;
  readinessTier: ReadinessTier;
  fatigueScore: number;
  fatigueBand: FatigueBand;
  acwr: number | null;
  sleepDebtHours7d: number;
  caffeineActiveMg: number;
  rhrDeltaBpm: number | null;
  breathGuardAutoTrigger: boolean;
  fatigueMultiplier: number;
  consecutiveLiftDays: number;
  reasons: string[];
}

export interface PlayerIdentitySummary {
  level: number;
  rankTitle: string;
  jobClass: JobClassName;
  nextJobClass: JobClassName | null;
  nextJobRequirement: string | null;
  readinessScore: number;
  readinessTier: ReadinessTier;
  fatigueScore: number;
  fatigueBand: FatigueBand;
  consecutiveLiftDays: number;
  totalGoldEarned: number;
  goldSpent: number;
  goldDebt: number;
  goldBalance: number;
  unlockedTitles: SystemTitleDef[];
  unlockedTitleIds: string[];
  equippedTitle: SystemTitleDef;
  activeThemeId: SystemThemeId;
  unlockedThemeIds: SystemThemeId[];
  totalWorkouts: number;
  totalOmadSeals: number;
  totalMovements: number;
  floorRankBadge: { label: string; toneClass: string };
}

export const DUNGEON_BOSSES: DungeonBossDef[] = [
  {
    id: "kasaka_dungeon",
    name: "Blue Venom-Fanged Kasaka",
    dungeon: "E-Rank Instant Dungeon",
    floor: 10,
    campaignFloorMilestone: 10,
    gauntletBadge: "E-GATE",
    hpMax: 25000,
    rewardGold: 250,
    weakness: "Upper A / U+L A & OMAD Window",
    sigil: "fang",
  },
  {
    id: "cerberus",
    name: "Cerberus, Gatekeeper of Hell",
    dungeon: "Demon Castle Gate",
    floor: 25,
    campaignFloorMilestone: 25,
    gauntletBadge: "25F",
    hpMax: 45000,
    rewardGold: 400,
    weakness: "Heavy Compound Tonnage (Upper A)",
    sigil: "hound",
  },
  {
    id: "igris_trial",
    name: "Blood-Red Commander Igris",
    dungeon: "Job Change Dungeon",
    floor: 40,
    campaignFloorMilestone: 40,
    gauntletBadge: "JOB",
    hpMax: 65000,
    rewardGold: 650,
    weakness: "Upper B & PR Critical Strikes",
    sigil: "helm",
  },
  {
    id: "baruka",
    name: "Ice Elf Baruka",
    dungeon: "Red Gate Boss",
    floor: 50,
    campaignFloorMilestone: 50,
    gauntletBadge: "RED GATE",
    hpMax: 85000,
    rewardGold: 800,
    weakness: "Lower A / U+L A & Sport Endurance",
    sigil: "blade",
  },
  {
    id: "vulcan_baron",
    name: "Vulcan, Demon Baron",
    dungeon: "Demon Castle 50F",
    floor: 55,
    campaignFloorMilestone: 55,
    gauntletBadge: "50F",
    hpMax: 110000,
    rewardGold: 1000,
    weakness: "Heavy Bench / Barbell Row Compound",
    sigil: "anvil",
  },
  {
    id: "metus",
    name: "Metus, Undead Guide",
    dungeon: "Demon Castle 75F",
    floor: 75,
    campaignFloorMilestone: 75,
    gauntletBadge: "75F",
    hpMax: 140000,
    rewardGold: 1250,
    weakness: "Upper B / U+L B / Full Body +",
    sigil: "crown",
  },
  {
    id: "baran",
    name: "Demon King Baran",
    dungeon: "Demon Castle 100F",
    floor: 85,
    campaignFloorMilestone: 85,
    gauntletBadge: "100F",
    hpMax: 180000,
    rewardGold: 1800,
    weakness: "Lower B / U+L B Posterior Chain",
    sigil: "lightning",
  },
  {
    id: "beru_jeju",
    name: "Ant King Beru",
    dungeon: "Jeju Island S-Rank",
    floor: 95,
    campaignFloorMilestone: 95,
    gauntletBadge: "JEJU S",
    hpMax: 230000,
    rewardGold: 2500,
    weakness: "Cardio / RDL / Hip Thrust Precision",
    sigil: "wings",
  },
  {
    id: "statue_of_god",
    name: "Statue of God (The Architect)",
    dungeon: "Double Dungeon",
    floor: 100,
    campaignFloorMilestone: 100,
    gauntletBadge: "CARTENON",
    hpMax: 300000,
    rewardGold: 4000,
    weakness: "Full U+L Hybrid / 3+ Primary Compounds",
    sigil: "eye",
  },
];

const MOVEMENT_BOSS_DAMAGE: Record<MovementKind, number> = {
  badminton_1h: 3500,
  badminton_2h: 4000,
  cg_swim: 3000,
  zone2_jog: 3000,
  pack_incline: 3500,
  brisk_walk: 1500,
  sunrise_trek: 4000,
  steps_10k: 2000,
  steps_15k: 3200,
};

export const WORKOUT_DMG_CAP = 18500;
export const DAILY_DMG_CAP = 24000;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function getBossPhase(hpPct: number): BossPhase {
  if (hpPct <= 25) return "EXECUTION_WINDOW";
  if (hpPct <= 60) return "ENRAGED";
  return "ARMORED";
}

export function computeFloorGatedArmorBreak(
  day: DayRecord | undefined,
  kcalTarget = 1800,
  proteinTargetG = 165
): { tier: ArmorBreakTier; pctBonus: number; goldBonus: number } {
  if (!day || (day.foods ?? []).length === 0) {
    return { tier: "INTACT", pctBonus: 0, goldBonus: 0 };
  }
  const totals = getDailyTotals(day, kcalTarget, proteinTargetG);
  const crashFloor = effectiveCrashFloor(day);
  if (totals.kcal < crashFloor || totals.fatG < FAT_FLOOR_G) {
    return { tier: "INTACT", pctBonus: 0, goldBonus: 0 };
  }
  if (isOmadWindowAdhered(day, kcalTarget)) {
    return { tier: "SHATTERED", pctBonus: 0.18, goldBonus: 20 };
  }
  if (totals.proteinG >= questFloorProteinG(proteinTargetG)) {
    return { tier: "CRACKED", pctBonus: 0.1, goldBonus: 0 };
  }
  return { tier: "INTACT", pctBonus: 0, goldBonus: 0 };
}

export function checkBossWeaknessMatch(
  bossId: string,
  wo: WorkoutLogSummary,
  day?: DayRecord
): string[] {
  const sp = normalizeSplitId(wo.split as unknown as string);
  const exKeys = new Set((wo.exercises ?? []).map((e) => e.key));
  const matches: string[] = [];

  switch (bossId) {
    case "kasaka_dungeon":
      if (sp === "upper_a" || sp === "ul_combo_a") matches.push("split_weakness");
      if (isOmadWindowAdhered(day)) matches.push("omad_weakness");
      break;
    case "cerberus":
      if (sp === "upper_a" || sp === "ul_combo_a") matches.push("compound_upper");
      break;
    case "igris_trial":
      if (sp === "upper_b" || sp === "ul_combo_b" || (wo.prsHit ?? 0) > 0) {
        matches.push("slash_or_pr");
      }
      break;
    case "baruka":
      if (sp === "lower_a" || sp === "ul_combo_a" || sp === "cardio_pool") {
        matches.push("endurance_frost");
      }
      break;
    case "vulcan_baron":
      if (
        exKeys.has("cg_bench_heavy") ||
        exKeys.has("cg_b2_bb_row") ||
        sp === "upper_a"
      ) {
        matches.push("forge_compound");
      }
      break;
    case "metus":
      if (sp === "upper_b" || sp === "ul_combo_b" || sp === "full_body_plus") {
        matches.push("back_pull_vol");
      }
      break;
    case "baran":
      if (sp === "lower_b" || sp === "ul_combo_b") {
        matches.push("posterior_power");
      }
      break;
    case "beru_jeju":
      if (
        sp === "cardio_pool" ||
        exKeys.has("cg_bb_rdl") ||
        exKeys.has("cg_bench_hip_thrust")
      ) {
        matches.push("jeju_precision");
      }
      break;
    case "statue_of_god":
      if (
        sp === "ul_combo_a" ||
        sp === "ul_combo_b" ||
        (wo.exercises?.length ?? 0) >= 3
      ) {
        matches.push("architect_full");
      }
      break;
  }

  return matches;
}

const WEAKNESS_TAG_LABELS: Record<string, string> = {
  split_weakness: "Upper A / U+L A",
  omad_weakness: "OMAD Window",
  compound_upper: "Upper Compound",
  slash_or_pr: "Upper B / PR",
  endurance_frost: "Lower A / Cardio",
  forge_compound: "Bench / Heavy Row",
  back_pull_vol: "Pull Volume",
  posterior_power: "Lower B Posterior",
  jeju_precision: "Cardio / RDL / Thrust",
  architect_full: "Hybrid / Compounds",
};

export function formatWeaknessTag(tag: string): string {
  return WEAKNESS_TAG_LABELS[tag] ?? tag.replace(/_/g, " ");
}

export function normalizeWorkoutTonnageKg(
  wo: WorkoutLogSummary,
  trendKg = EPOCH_BASELINE_KG
): number {
  if (
    typeof wo.combatMeta?.normalizedTonnageKg === "number" &&
    wo.combatMeta.normalizedTonnageKg > 0
  ) {
    return Math.round(wo.combatMeta.normalizedTonnageKg);
  }
  const exList = wo.exercises ?? [];
  if (exList.length === 0) {
    return Math.max(
      0,
      Math.round(wo.tonnageKg && wo.tonnageKg > 0 ? wo.tonnageKg : wo.setsCompleted * 350)
    );
  }
  let total = 0;
  for (const ex of exList) {
    const inferred = inferExerciseMetadata(
      {
        id: ex.key,
        name: ex.name,
        muscleGroup: ex.muscleGroup,
        sets: ex.sets.length,
        reps: "8-12",
        load: "",
        restSec: 90,
        swap: { name: "", sets: 3, reps: "8-12", load: "" },
      },
      wo.arena ?? "cg_gym"
    );
    let exTonnage = 0;
    for (const s of ex.sets ?? []) {
      const wRaw = Number.isFinite(s.weightKg) ? s.weightKg : 0;
      const effW =
        inferred.equipmentType === "cable_2to1" ? round1(wRaw / 2) : wRaw;
      const sysW =
        inferred.equipmentType === "dumbbell_pair"
          ? effW * 2
          : inferred.equipmentType === "bw_weighted" ||
              inferred.equipmentType === "bw_only"
            ? wRaw === 0
              ? round1(trendKg * 0.72)
              : round1(trendKg * 0.72 + wRaw)
            : effW;
      exTonnage += sysW * Math.max(1, s.reps || 1);
    }
    total += exTonnage > 0 ? exTonnage : ex.tonnageKg || 0;
  }
  return Math.round(total);
}

/**
 * Computes normalized shadow grade bonus percentages & flat strikes (C6 canonical).
 */
export function getShadowPassiveContributions(
  extractedIds: string[] = ["igris"],
  shadowGrades: Partial<Record<ShadowId, ShadowGrade>> = {},
  triggerCtx?: {
    ironTriggered?: boolean;
    vulcanTriggered?: boolean;
    useShadowBanner?: boolean;
  }
) {
  const set = new Set(extractedIds.filter((id) => id !== "tank"));
  set.add("igris");
  const g = (id: ShadowId): ShadowGrade => shadowGrades[id] ?? 1;

  const ironActive = triggerCtx ? Boolean(triggerCtx.ironTriggered) : false;
  const vulcanActive = triggerCtx ? Boolean(triggerCtx.vulcanTriggered) : false;
  const bannerActive = Boolean(triggerCtx?.useShadowBanner && set.size >= 2);

  const igrisPct = [0.05, 0.075, 0.1, 0.125][g("igris") - 1];
  const ironPct =
    set.has("iron") && ironActive ? [0.06, 0.085, 0.11, 0.14][g("iron") - 1] : 0;
  const vulcanPct =
    set.has("vulcan") && vulcanActive ? [0.06, 0.085, 0.11, 0.14][g("vulcan") - 1] : 0;
  const vulcanFlatDmg =
    set.has("vulcan") && vulcanActive ? 400 * g("vulcan") : 0;
  const greedSealDmg = set.has("greed") ? [2000, 2400, 2800, 3200][g("greed") - 1] : 1500;
  const kaiselStrikeDmg = set.has("kaisel") ? 400 + 150 * (g("kaisel") - 1) : 0;
  const bellionPrCritPct = set.has("bellion") ? [0.05, 0.07, 0.095, 0.12][g("bellion") - 1] : 0;

  const shadowCap = bannerActive ? 0.24 : 0.16;
  const rawShadowPct = igrisPct + ironPct + vulcanPct + (bannerActive ? 0.1 : 0);
  const shadowPctTotal = Math.min(shadowCap, rawShadowPct);

  return {
    igrisPct,
    ironPct,
    vulcanPct,
    vulcanFlatDmg,
    greedSealDmg,
    kaiselStrikeDmg,
    bellionPrCritPct,
    shadowPctTotal,
  };
}

function computeConsecutiveLiftDays(
  days: Record<string, DayRecord>,
  todayKey: string
): number {
  const todayRec = days[todayKey];
  if (todayRec?.restDay) return 0;

  const hasLiftOn = (rec: DayRecord | undefined): boolean =>
    Boolean(
      rec &&
        (rec.workouts ?? []).some(
          (w) => normalizeSplitId(w.split as unknown as string) !== "cardio_pool"
        )
    );

  const startOffset = hasLiftOn(todayRec) ? 0 : 1;
  let consecutive = 0;
  for (let i = startOffset; i < 30; i++) {
    const k = shiftDateKey(todayKey, -i);
    if (k < EPOCH_START_DATE) break;
    const rec = days[k];
    if (rec?.restDay) break;
    if (hasLiftOn(rec)) {
      consecutive += 1;
    } else {
      break;
    }
  }
  return consecutive;
}

/**
 * Single Authoritative Readiness & Fatigue Engine (v4.0):
 * - Deletes v3 restDay => 0 wipe, restDay -= 15 double-count, lowMana += 10 feedback loop
 * - Cold-start (0 workouts & 0 sleep logs in epoch) => readinessScore 90, fatigueScore 10 (FRESH/PRIMED)
 * - 7d:28d EWMA ACWR, smooth -1.5/restDay recovery, 7d exponential sleep debt (0.72^k)
 * - Caffeine PK decay (t_half = 5h), Foracort G / elevated RHR (+6 bpm >=3d), Swim-Before-Lift (+6)
 */
export function computeAuthoritativeReadinessAndFatigue(
  state: Pick<MonarchPersistedState, "days"> &
    Partial<Pick<MonarchPersistedState, "breathGuard" | "kcalTarget" | "proteinTargetG">>,
  now: Date = new Date()
): AuthoritativeReadinessSummary {
  const todayKey = getTodayKey(now);
  const days = state.days ?? {};

  const epochKeys = Object.keys(days)
    .filter((dt) => /^\d{4}-\d{2}-\d{2}$/.test(dt) && dt >= EPOCH_START_DATE && dt <= todayKey)
    .sort();

  const hasAnyWorkouts = epochKeys.some((dt) => (days[dt]?.workouts?.length ?? 0) > 0);
  const hasAnySleep = epochKeys.some((dt) => {
    const s = days[dt]?.sleepUnionHours ?? days[dt]?.sleepHours;
    return typeof s === "number" && s > 0;
  });

  const reasons: string[] = [];
  if (!hasAnyWorkouts && !hasAnySleep && !state.breathGuard?.active) {
    return {
      readinessScore: 90,
      readinessTier: "PRIMED",
      fatigueScore: 10,
      fatigueBand: "FRESH",
      acwr: null,
      sleepDebtHours7d: 0,
      caffeineActiveMg: 0,
      rhrDeltaBpm: null,
      breathGuardAutoTrigger: false,
      fatigueMultiplier: 1.0,
      consecutiveLiftDays: 0,
      reasons: ["Baseline initialized"],
    };
  }

  // Build 28-day EWMA ACWR & smooth rest-day decay
  let acuteEwma = 0;
  let chronicEwma = 0;
  let restDecayTotal = 0;
  const lambdaAcute = 2 / 8; // 0.25
  const lambdaChronic = 2 / 29; // ~0.069

  for (let i = 27; i >= 0; i--) {
    const dt = shiftDateKey(todayKey, -i);
    const rec = dt >= EPOCH_START_DATE ? days[dt] : undefined;
    let load = 0;
    if (rec) {
      for (const wo of rec.workouts ?? []) {
        const effMult =
          wo.effort === "fatigued"
            ? 1.35
            : wo.effort === "grinder"
              ? 1.2
              : wo.effort === "easy"
                ? 0.75
                : 1.0;
        load += (wo.setsCompleted || 0) * effMult;
      }
      for (const mv of rec.movements ?? []) {
        load += mv.kind === "sunrise_trek" || mv.kind === "badminton_2h" ? 6 : 2.5;
      }
      if (rec.restDay && (rec.workouts?.length ?? 0) === 0) {
        if (i <= 7) restDecayTotal += 1.5;
      }
    }
    acuteEwma = acuteEwma * (1 - lambdaAcute) + load * lambdaAcute;
    chronicEwma = chronicEwma * (1 - lambdaChronic) + load * lambdaChronic;
  }

  const acwr =
    chronicEwma > 1 ? Math.round((acuteEwma / chronicEwma) * 100) / 100 : null;

  let rawFatigue = 10;
  if (acwr !== null && acwr > 1.35) {
    const acwrPen = Math.min(22, Math.round((acwr - 1.3) * 35));
    rawFatigue += acwrPen;
    reasons.push(`Elevated workload ratio (ACWR ${acwr})`);
  }

  // Last effort fatigue contribution
  const lastEffort = getLastWorkoutEffort(days);
  if (lastEffort) {
    const daysSince = Math.max(0, diffCalendarDays(lastEffort.date, todayKey));
    const decay = daysSince <= 2 ? 1 : daysSince <= 4 ? 0.5 : 0;
    if (decay > 0) {
      if (lastEffort.effort === "fatigued") {
        rawFatigue += Math.round((28 + (lastEffort.consecutiveHard >= 2 ? 8 : 0)) * decay);
        reasons.push("Recent fatigued session");
      } else if (lastEffort.effort === "grinder") {
        rawFatigue += Math.round((18 + (lastEffort.consecutiveHard >= 2 ? 6 : 0)) * decay);
        reasons.push("Recent grinder effort");
      } else if (lastEffort.effort === "solid") {
        rawFatigue += Math.round(6 * decay);
      } else if (lastEffort.effort === "easy") {
        rawFatigue -= Math.round(4 * decay);
      }
    }
  }

  // Consecutive lift days strain
  const consecutiveLiftDays = computeConsecutiveLiftDays(days, todayKey);
  rawFatigue += Math.min(40, consecutiveLiftDays * 9);
  if (consecutiveLiftDays >= 3) {
    reasons.push(`${consecutiveLiftDays} consecutive lift days`);
  }

  // Exponential 7d sleep debt (weight 0.72^k against 7.2h floor)
  let sleepDebtHours7d = 0;
  for (let k = 0; k < 7; k++) {
    const dt = shiftDateKey(todayKey, -k);
    const rec = days[dt];
    const sleep = rec?.sleepUnionHours ?? rec?.sleepHours;
    if (typeof sleep === "number" && sleep > 0 && sleep < 7.2) {
      const debt = 7.2 - sleep;
      sleepDebtHours7d += debt * Math.pow(0.72, k);
    }
  }
  sleepDebtHours7d = Math.round(sleepDebtHours7d * 10) / 10;
  if (sleepDebtHours7d > 0) {
    const sleepPen = Math.min(35, Math.round(sleepDebtHours7d * 9));
    rawFatigue += sleepPen;
    if (sleepDebtHours7d >= 2.0) {
      reasons.push(`Sleep debt ${sleepDebtHours7d}h (7d weighted)`);
    }
  }

  // Smooth rest-day decay (-1.5 per rest day in last 7d, never wiping fatigue to 0)
  rawFatigue = Math.max(5, rawFatigue - restDecayTotal);

  // Caffeine pharmacokinetic decay (t_half = 5h)
  const todayRec = days[todayKey];
  const nowMs = now.getTime();
  let caffeineActiveMg = 0;
  for (const log of todayRec?.caffeineLogs ?? []) {
    const tMs = Date.parse(log.timeIso);
    if (Number.isFinite(tMs) && tMs <= nowMs) {
      const hrs = Math.max(0, (nowMs - tMs) / 3600000);
      caffeineActiveMg += (log.mg || 0) * Math.pow(0.5, hrs / 5);
    }
  }
  caffeineActiveMg = Math.round(caffeineActiveMg);
  if (caffeineActiveMg >= 120 && now.getHours() >= 16) {
    rawFatigue += 6;
    reasons.push(`Late active caffeine (${caffeineActiveMg} mg)`);
  }

  // 14d baseline RHR spike & Foracort G breathGuard
  const rhrSamples: Array<{ date: string; rhr: number }> = [];
  for (let i = 13; i >= 0; i--) {
    const dt = shiftDateKey(todayKey, -i);
    const val = days[dt]?.restingHrBpm;
    if (typeof val === "number" && Number.isFinite(val) && val > 30 && val < 130) {
      rhrSamples.push({ date: dt, rhr: val });
    }
  }
  let rhrDeltaBpm: number | null = null;
  let breathGuardAutoTrigger = false;
  if (rhrSamples.length >= 4 && typeof todayRec?.restingHrBpm === "number") {
    const sortedVals = [...rhrSamples.slice(0, -1)].map((s) => s.rhr).sort((a, b) => a - b);
    const mid = Math.floor(sortedVals.length / 2);
    const medianRhr =
      sortedVals.length % 2 === 1
        ? sortedVals[mid]
        : (sortedVals[mid - 1] + sortedVals[mid]) / 2;
    rhrDeltaBpm = Math.round(todayRec.restingHrBpm - medianRhr);
    const recentElevatedCount = rhrSamples
      .slice(-3)
      .filter((s) => s.rhr >= medianRhr + 6).length;
    if (recentElevatedCount >= 3) {
      breathGuardAutoTrigger = true;
    }
  }

  if (state.breathGuard?.active || breathGuardAutoTrigger) {
    rawFatigue = Math.max(rawFatigue, 60);
    reasons.push("Foracort G Breath Guard active (>=60 fatigue floor)");
  }

  if (todayRec?.swimBeforeLiftViolation) {
    rawFatigue += 6;
    reasons.push("Jagdish Rule breach (Swim before Lift +6)");
  }

  // Unscheduled cut overshoot (+12) / missing electrolytes (+4)
  if (todayRec && (todayRec.foods?.length ?? 0) > 0) {
    const t = getDailyTotals(todayRec, state.kcalTarget ?? 1800, state.proteinTargetG ?? 165);
    if (t.kcal > t.targetKcal + 450 && !todayRec.dinnerOutMode) {
      rawFatigue += 12;
      reasons.push("Calorie target overshoot");
    }
    if ((todayRec.workouts?.length ?? 0) > 0 && !todayRec.electrolytesDone) {
      rawFatigue += 4;
    }
  }

  const fatigueScore = clamp(Math.round(rawFatigue), 0, 100);
  const readinessScore = clamp(100 - fatigueScore, 0, 100);

  const readinessTier: ReadinessTier =
    readinessScore >= 80
      ? "PRIMED"
      : readinessScore >= 60
        ? "READY"
        : readinessScore >= 40
          ? "MODERATE_FATIGUE"
          : readinessScore >= 25
            ? "HIGH_FATIGUE"
            : "CRITICAL_SYSTEM_WARNING";

  const fatigueBand: FatigueBand =
    fatigueScore < 25
      ? "FRESH"
      : fatigueScore < 55
        ? "STEADY"
        : fatigueScore < 75
          ? "STRAINED"
          : "CRITICAL";

  const fatigueMultiplier = fatigueBand === "CRITICAL" ? 0.75 : 1.0;

  return {
    readinessScore,
    readinessTier,
    fatigueScore,
    fatigueBand,
    acwr,
    sleepDebtHours7d,
    caffeineActiveMg,
    rhrDeltaBpm,
    breathGuardAutoTrigger,
    fatigueMultiplier,
    consecutiveLiftDays,
    reasons,
  };
}

/**
 * Computes workout Boss Damage with v4 normalization, floor-gated Armor Break,
 * 9-boss weaknesses, phase modifiers, <=65% pctBonus cap, 18.5k workout cap,
 * and deterministic legacy fallback when wo.combatMeta is absent.
 */
export function computeWorkoutBossDamage(
  wo: WorkoutLogSummary,
  armorBrokenOrCtx?:
    | boolean
    | {
        day?: DayRecord;
        boss?: DungeonBossDef;
        bossHpPct?: number;
        comboMultiplier?: number;
        extractedShadowIds?: string[];
        shadowGrades?: Partial<Record<ShadowId, ShadowGrade>>;
        fatigueBand?: FatigueBand;
        trendKg?: number;
        kcalTarget?: number;
        proteinTargetG?: number;
        useWhetstone?: boolean;
        useShadowBanner?: boolean;
        equippedTitleId?: string;
        streakDayAtLog?: number;
        abyssalCyclesCleared?: number;
        completedTrialSplits?: string[];
        priorDayWasRest?: boolean;
      }
): {
  damage: number;
  isCrit: boolean;
  armorBroken: boolean;
  armorTier: ArmorBreakTier;
  meta: WorkoutCombatMeta;
} {
  if (wo.combatMeta && typeof wo.combatMeta.cappedDamage === "number") {
    const tier = wo.combatMeta.armorState ?? "INTACT";
    return {
      damage: wo.combatMeta.cappedDamage,
      isCrit: (wo.prsHit ?? 0) > 0,
      armorBroken: tier !== "INTACT",
      armorTier: tier,
      meta: wo.combatMeta,
    };
  }

  const ctx =
    typeof armorBrokenOrCtx === "object" && armorBrokenOrCtx !== null
      ? armorBrokenOrCtx
      : undefined;
  const legacyBoolArmor = typeof armorBrokenOrCtx === "boolean" ? armorBrokenOrCtx : false;

  const normSplit = normalizeSplitId(wo.split as unknown as string);
  const gateRank = normalizeGateRankId(wo.gateRank as unknown as string);
  const isDeloadBand = gateRank === "low_mana_rir2";
  const trendKg = ctx?.trendKg ?? EPOCH_BASELINE_KG;
  const normTonnage = normalizeWorkoutTonnageKg(wo, trendKg);
  const rawTonnage = Math.max(
    0,
    Math.round(wo.tonnageKg && wo.tonnageKg > 0 ? wo.tonnageKg : normTonnage)
  );
  const baseStrike = Math.max(2500, normTonnage + (wo.setsCompleted || 0) * 150);

  const armor = ctx?.day
    ? computeFloorGatedArmorBreak(ctx.day, ctx.kcalTarget ?? 1800, ctx.proteinTargetG ?? 165)
    : legacyBoolArmor
      ? { tier: "CRACKED" as ArmorBreakTier, pctBonus: 0.1, goldBonus: 0 }
      : { tier: "INTACT" as ArmorBreakTier, pctBonus: 0, goldBonus: 0 };

  const weaknessIds = ctx?.boss
    ? checkBossWeaknessMatch(ctx.boss.id, wo, ctx.day)
    : [];
  const weaknessPct = weaknessIds.length > 0 ? 0.15 : 0;

  const ironTriggered = Boolean(
    (wo.exercises ?? []).some((e) => e.swapped) || (wo.jointFlags?.length ?? 0) > 0
  );
  const benchExWeight = Math.max(
    wo.benchWeightKg ?? 0,
    ...(wo.exercises ?? [])
      .filter((e) => e.key === "cg_bench_heavy")
      .flatMap((e) => (e.sets ?? []).map((s) => s.weightKg || 0))
  );
  const vulcanTriggered =
    ["upper_a", "ul_combo_a", "full_body_plus"].includes(normSplit) &&
    benchExWeight >= 70 &&
    (benchExWeight < 80 || wo.spotterConfirmed === true);
  const bannerAllowed =
    Boolean(ctx?.useShadowBanner) &&
    (ctx?.extractedShadowIds?.length ?? 1) >= 2 &&
    (ctx?.fatigueBand !== "CRITICAL" || isDeloadBand);

  const shadows = getShadowPassiveContributions(
    ctx?.extractedShadowIds ?? ["igris"],
    ctx?.shadowGrades ?? {},
    {
      ironTriggered,
      vulcanTriggered,
      useShadowBanner: bannerAllowed,
    }
  );

  const bossPhase: BossPhase =
    typeof ctx?.bossHpPct === "number" ? getBossPhase(ctx.bossHpPct) : "ARMORED";
  const phaseBonusPct = bossPhase === "EXECUTION_WINDOW" ? 0.15 : 0;
  const phaseMult =
    bossPhase === "ENRAGED" && armor.tier === "INTACT" && weaknessIds.length === 0 ? 0.9 : 1.0;

  const prsHit = Math.min(2, Math.max(0, wo.prsHit ?? 0));
  const titleId = ctx?.equippedTitleId ?? "awakened_hunter";
  const titleCritAdd =
    titleId === "iron_fanged_striker"
      ? 0.1
      : titleId === "monarch_of_shadows"
        ? 0.05
        : 0;
  const prCritPct = prsHit > 0 ? 0.25 + titleCritAdd + shadows.bellionPrCritPct : 0;

  let titlePct = 0;
  let titleFlat = 0;
  if (titleId === "awakened_hunter") {
    titlePct = 0.05;
  } else if (titleId === "wolf_slayer") {
    if (prsHit === 0 && !wo.orderOverridden) titlePct = 0.08;
    if (normSplit === "cardio_pool") titleFlat = 250;
  } else if (titleId === "demon_castle_climber") {
    if (normTonnage >= 5000) titlePct = 0.08;
  } else if (titleId === "iron_fanged_striker") {
    titleFlat = 250;
  } else if (titleId === "commanders_fall") {
    if ((ctx?.boss?.floor ?? 0) >= 40) titlePct = 0.08;
  } else if (titleId === "one_who_overcame_adversity") {
    if ((ctx?.streakDayAtLog ?? 0) >= 14) titlePct = 0.08;
  } else if (titleId === "monarch_of_shadows") {
    titlePct = 0.1;
    titleFlat = 250;
  }

  const whetstoneActive = Boolean(
    ctx?.useWhetstone &&
      !wo.orderOverridden &&
      (wo.setsCompleted ?? 0) >= 4 &&
      wo.effort !== "fatigued" &&
      (!wo.jointFlags || wo.jointFlags.length === 0)
  );
  // Whetstone folds INSIDE the capped additive pctBonus pool (<= 0.65) cleanly
  const consumablePct = whetstoneActive ? 0.15 : 0;
  const readinessPct =
    ctx?.fatigueBand === "FRESH" || isDeloadBand ? 0.12 : 0;
  const focusPct = ctx?.day?.readingFocusPrimed ? 0.05 : 0;
  const trialPct =
    ctx?.completedTrialSplits?.includes(normSplit) ? 0.05 : 0;
  const seasonAscensionPct = Math.min(0.15, (ctx?.abyssalCyclesCleared ?? 0) * 0.05);

  const rawPctBonus =
    armor.pctBonus +
    weaknessPct +
    shadows.shadowPctTotal +
    phaseBonusPct +
    prCritPct +
    titlePct +
    consumablePct +
    readinessPct +
    focusPct +
    trialPct +
    seasonAscensionPct;
  const pctBonus = Math.min(0.65, rawPctBonus);

  // low_mana_rir2 earns 100% normalized DMG cleanly (no 75% Low-Mana tax)
  const overloadMult = isDeloadBand
    ? 1.0
    : Math.min(1, Math.max(0.75, (wo.setsCompleted || 10) / 10));

  const fatigueMult =
    ctx?.fatigueBand === "CRITICAL" && !isDeloadBand ? 0.75 : 1.0;

  const supercompensationMult = ctx?.priorDayWasRest ? 1.1 : 1.0;

  const prFlat = Math.min(2000, prsHit * 1000);

  const rawDamage =
    (baseStrike + prFlat + titleFlat + shadows.vulcanFlatDmg) *
    (1 + pctBonus) *
    phaseMult *
    overloadMult *
    fatigueMult *
    supercompensationMult;
  const cappedDamage = Math.min(WORKOUT_DMG_CAP, Math.max(0, Math.round(rawDamage)));

  const meta: WorkoutCombatMeta = {
    tonnageKg: rawTonnage,
    normalizedTonnageKg: normTonnage,
    bossWeaknessCount: weaknessIds.length,
    weaknessIds,
    armorState: armor.tier,
    comboMult: ctx?.comboMultiplier ?? 1,
    prFlat,
    shadowFlat: shadows.vulcanFlatDmg,
    shadowPct: Math.round(shadows.shadowPctTotal * 1000) / 1000,
    titleFlat,
    consumableMult: 1.0,
    consumableFlat: whetstoneActive ? Math.round((baseStrike + prFlat) * 0.15) : 0,
    phaseMult,
    overloadMult,
    readinessBand: ctx?.fatigueBand ?? "FRESH",
    fatigueMult,
    ...(supercompensationMult > 1 ? { supercompensationMult } : {}),
    cappedDamage,
    whetstoneConsumed: whetstoneActive,
  };

  return {
    damage: cappedDamage,
    isCrit: prsHit > 0,
    armorBroken: armor.tier !== "INTACT",
    armorTier: armor.tier,
    meta,
  };
}

export function computeMovementBossDamage(
  kind: MovementKind,
  opts?: {
    extractedShadowIds?: string[];
    shadowGrades?: Partial<Record<ShadowId, ShadowGrade>>;
    swimBeforeLiftViolation?: boolean;
  }
): number {
  if (opts?.swimBeforeLiftViolation) {
    return 0;
  }
  const base = MOVEMENT_BOSS_DAMAGE[kind] ?? 0;
  if (kind === "steps_10k" || kind === "steps_15k") {
    return base;
  }
  const kaiselBonus = getShadowPassiveContributions(
    opts?.extractedShadowIds ?? ["igris"],
    opts?.shadowGrades ?? {}
  ).kaiselStrikeDmg;
  return base + kaiselBonus;
}

/**
 * Walks chronological epoch logs to compute 9-boss dungeon raid progress + Abyssal Cycles
 * with 24,000 daily cap and max 1 boss slay/day spillover guard (25% next boss cap).
 */
export function computeDungeonRaidState(
  days: Record<string, DayRecord>,
  todayKey?: string,
  stateCtx?: Partial<
    Pick<
      MonarchPersistedState,
      | "extractedShadowIds"
      | "shadowGrades"
      | "kcalTarget"
      | "proteinTargetG"
      | "weightEma"
      | "equippedTitleId"
      | "breathGuard"
      | "redGateByWeek"
      | "activeRedGateKeyChallenge"
      | "slainBossIds"
      | "readingMinPages"
    >
  >
): DungeonRaidState {
  const resolvedTodayKey =
    todayKey && /^\d{4}-\d{2}-\d{2}$/.test(todayKey)
      ? todayKey
      : getTodayKey();

  const sortedDates = Object.keys(days ?? {})
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= EPOCH_START_DATE)
    .sort();

  const shadows = getShadowPassiveContributions(
    stateCtx?.extractedShadowIds ?? ["igris"],
    stateCtx?.shadowGrades ?? {}
  );
  const kaiselExtracted = (stateCtx?.extractedShadowIds ?? []).includes("kaisel");
  const kcalTarget = stateCtx?.kcalTarget ?? 1800;
  const proteinTargetG = stateCtx?.proteinTargetG ?? 165;
  const readingMin = stateCtx?.readingMinPages ?? 5;
  const trendKg = stateCtx?.weightEma ?? EPOCH_BASELINE_KG;
  const equippedTitleId = stateCtx?.equippedTitleId ?? "awakened_hunter";

  // Pre-compute contract clearance bonus allocation per last date or todayKey
  const clearedContractsCount = Object.values(stateCtx?.redGateByWeek ?? {}).filter(
    (c) => Boolean(c?.cleared)
  ).length;
  const contractSurgePending = clearedContractsCount * 6000;
  const keyChallengeSurge = stateCtx?.activeRedGateKeyChallenge?.cleared ? 2500 : 0;
  const vesselSurgeTotal = (stateCtx?.slainBossIds?.length ?? 0) * 15000;

  // Deterministic progression ledger with daily cap (24,000) & 1 slay/day 25% spillover cap
  let activeBossIdx = 0;
  let abyssalCycle = 0;
  let currentBossDamage = 0;
  let totalDamageDealt = 0;
  let todayDamageDealt = 0;
  let armorBreakGoldTotal = 0;
  let executionGoldTotal = 0;
  const slainSet = new Set<string>();
  let bossSlayGoldTotal = 0;
  let consecutiveReadingDays = 0;
  let appliedMilestoneEndSurges = false;

  const getActiveHpMax = (): number => {
    if (activeBossIdx < DUNGEON_BOSSES.length) {
      return DUNGEON_BOSSES[activeBossIdx].hpMax;
    }
    const c = Math.max(1, abyssalCycle);
    return 350000 + (c - 1) * 50000;
  };

  for (let di = 0; di < sortedDates.length; di++) {
    const dt = sortedDates[di];
    const rec = days[dt];
    if (!rec) continue;

    const currentBossDef =
      activeBossIdx < DUNGEON_BOSSES.length
        ? DUNGEON_BOSSES[activeBossIdx]
        : DUNGEON_BOSSES[DUNGEON_BOSSES.length - 1];
    const hpMax = getActiveHpMax();
    const hpPctBefore = Math.max(
      0,
      Math.min(100, Math.round(((hpMax - currentBossDamage) / hpMax) * 100))
    );

    const armor = computeFloorGatedArmorBreak(rec, kcalTarget, proteinTargetG);
    if (armor.goldBonus > 0 && (rec.workouts?.length ?? 0) > 0) {
      armorBreakGoldTotal += armor.goldBonus;
    }

    const prevDayKey = shiftDateKey(dt, -1);
    const prevRec = days[prevDayKey];
    const priorDayWasRest = Boolean(prevRec?.restDay && (prevRec.workouts?.length ?? 0) === 0);

    let dayHabitDmg = 0;
    for (const wo of rec.workouts ?? []) {
      const strike = computeWorkoutBossDamage(wo, {
        day: rec,
        boss: currentBossDef,
        bossHpPct: hpPctBefore,
        extractedShadowIds: stateCtx?.extractedShadowIds,
        shadowGrades: stateCtx?.shadowGrades,
        trendKg,
        kcalTarget,
        proteinTargetG,
        equippedTitleId,
        abyssalCyclesCleared: abyssalCycle,
        priorDayWasRest,
      });
      dayHabitDmg += strike.damage;
    }

    // Mutually exclusive steps (max 3200 at 15k) + 100% top cardio + 50% 2nd cardio (when Kaisel extracted)
    let bestStepDmg = 0;
    const nonStepDamages: number[] = [];
    for (const mv of rec.movements ?? []) {
      if (mv.kind === "steps_15k") {
        bestStepDmg = Math.max(bestStepDmg, 3200);
        continue;
      }
      if (mv.kind === "steps_10k") {
        bestStepDmg = Math.max(bestStepDmg, 2000);
        continue;
      }
      const rawCardioDmg = computeMovementBossDamage(mv.kind, {
        extractedShadowIds: stateCtx?.extractedShadowIds,
        shadowGrades: stateCtx?.shadowGrades,
        swimBeforeLiftViolation: false,
      });
      const dampedDmg = mv.swimBeforeLiftViolation
        ? Math.round(rawCardioDmg * 0.5)
        : rawCardioDmg;
      if (dampedDmg > 0) nonStepDamages.push(dampedDmg);
    }
    if ((rec.samsungSteps ?? 0) >= 15000) bestStepDmg = Math.max(bestStepDmg, 3200);
    else if ((rec.samsungSteps ?? 0) >= 10000) bestStepDmg = Math.max(bestStepDmg, 2000);
    dayHabitDmg += bestStepDmg;

    nonStepDamages.sort((a, b) => b - a);
    if (nonStepDamages.length > 0) {
      dayHabitDmg += nonStepDamages[0];
      if (kaiselExtracted && nonStepDamages.length > 1) {
        dayHabitDmg += Math.round(nonStepDamages[1] * 0.5);
      }
    }

    if (isOmadWindowAdhered(rec, kcalTarget)) {
      dayHabitDmg +=
        shadows.greedSealDmg + (equippedTitleId === "midnight_sovereign" ? 500 : 0);
    }
    if (rec.survivalFloorCleared && (rec.workouts?.length ?? 0) === 0) {
      dayHabitDmg += equippedTitleId === "awakened_hunter" ? 1800 : 1500;
    }

    // Reading Arcane Surge (+500 base + 100 per 5-day streak up to +1,000)
    const dayPages = getDailyReadingPages(rec);
    if (dayPages >= readingMin) {
      consecutiveReadingDays += 1;
      const readingBonus = Math.min(
        1000,
        500 + Math.floor(consecutiveReadingDays / 5) * 100
      );
      dayHabitDmg += readingBonus;
    } else {
      consecutiveReadingDays = 0;
    }

    if (rec.dailyQuestSweepXpAwarded) {
      dayHabitDmg += 2000;
    }

    const cappedHabitDayDmg = Math.min(DAILY_DMG_CAP, Math.max(0, dayHabitDmg));

    // Milestone Surges outside 24k Habit Cap (Trial Waves + Contracts + Key Challenge + Vessel Slays)
    const trialWaveSurges =
      (rec.ironTrialSurgesClaimed?.length ?? 0) * (dt <= "2026-12-03" ? 2000 : 3500);
    const isEndAnchor = dt === resolvedTodayKey || di === sortedDates.length - 1;
    let endMilestoneSurges = 0;
    if (isEndAnchor && !appliedMilestoneEndSurges) {
      appliedMilestoneEndSurges = true;
      endMilestoneSurges = contractSurgePending + keyChallengeSurge + vesselSurgeTotal;
    }

    const dayTotalDmg = cappedHabitDayDmg + trialWaveSurges + endMilestoneSurges;
    totalDamageDealt += dayTotalDmg;
    if (dt === resolvedTodayKey) {
      todayDamageDealt = cappedHabitDayDmg;
    }

    const combined = currentBossDamage + dayTotalDmg;
    if (combined >= hpMax) {
      const overflow = combined - hpMax;
      if (getBossPhase(hpPctBefore) === "EXECUTION_WINDOW" || hpPctBefore <= 25) {
        executionGoldTotal += 150;
      }
      if (activeBossIdx < DUNGEON_BOSSES.length) {
        const slainBoss = DUNGEON_BOSSES[activeBossIdx];
        slainSet.add(slainBoss.id);
        bossSlayGoldTotal += slainBoss.rewardGold;
        activeBossIdx += 1;
        if (activeBossIdx >= DUNGEON_BOSSES.length) {
          abyssalCycle = 1;
        }
      } else {
        bossSlayGoldTotal += 1000;
        abyssalCycle += 1;
      }
      const nextHpMax = getActiveHpMax();
      currentBossDamage = Math.min(overflow, Math.round(nextHpMax * 0.25));
    } else {
      currentBossDamage = combined;
    }
  }

  const slainBosses = DUNGEON_BOSSES.filter((b) => slainSet.has(b.id));
  const currentBoss =
    activeBossIdx < DUNGEON_BOSSES.length
      ? DUNGEON_BOSSES[activeBossIdx]
      : {
          ...DUNGEON_BOSSES[DUNGEON_BOSSES.length - 1],
          hpMax: getActiveHpMax(),
          rewardGold: 1000,
          dungeon: `Abyssal Cycle ${abyssalCycle}`,
        };

  const currentBossHpRemaining = Math.max(0, currentBoss.hpMax - currentBossDamage);
  const currentBossHpPct = Math.max(
    0,
    Math.min(100, Math.round((currentBossHpRemaining / Math.max(1, currentBoss.hpMax)) * 100))
  );
  const bossPhase = getBossPhase(currentBossHpPct);
  const nextBoss =
    activeBossIdx + 1 < DUNGEON_BOSSES.length ? DUNGEON_BOSSES[activeBossIdx + 1] : null;

  let demonCastleFloor = 100;
  if (activeBossIdx < DUNGEON_BOSSES.length) {
    const prevFloor = activeBossIdx === 0 ? 1 : DUNGEON_BOSSES[activeBossIdx - 1].floor;
    const ratio = clamp(currentBossDamage / Math.max(1, currentBoss.hpMax), 0, 1);
    demonCastleFloor = Math.max(
      1,
      Math.min(100, Math.round(prevFloor + ratio * (currentBoss.floor - prevFloor)))
    );
  }

  const floorRankBadge = getFloorRankBadge(demonCastleFloor, abyssalCycle);

  return {
    totalDamageDealt,
    currentBoss,
    currentBossDamageDealt: currentBossDamage,
    currentBossHpRemaining,
    currentBossHpPct,
    bossPhase,
    slainBosses,
    nextBoss,
    demonCastleFloor,
    floorRankBadge,
    abyssalCycle,
    bossSlayGoldTotal,
    executionGoldTotal,
    armorBreakGoldTotal,
    todayDamageDealt,
    todayDailyCapRemaining: Math.max(0, DAILY_DMG_CAP - todayDamageDealt),
  };
}

/**
 * Computes 28-day rolling + all-time peak Iron Trials with:
 * - Disambiguated Boss names (Kargalgan, Ice Bear Alpha, Supergiant Gate Construct)
 * - 1.75x Floor DB Glute Bridge & Bulgarian Split Squat bridges
 * - Normalized 2:1 cable row (* 0.5) & Leg Press
 * - Synthetic unlogged benchBest=75 gating and >=80 kg Spotter confirmation check
 */
export function computeIronTrials(
  state: Pick<MonarchPersistedState, "exerciseLogs" | "benchBest"> &
    Partial<Pick<MonarchPersistedState, "days">>,
  todayKey?: string
): IronTrialBoss[] {
  const logs = state.exerciseLogs ?? {};
  const resolvedToday =
    todayKey && /^\d{4}-\d{2}-\d{2}$/.test(todayKey) ? todayKey : getTodayKey();
  const rollingCutoff = shiftDateKey(resolvedToday, -28);

  const rollingPeak: Record<string, number> = {};
  let runningBenchE1rm = state.benchBest?.e1rm ?? 0;
  let skippedUnspottedHeavyBench = false;
  for (const [dt, rec] of Object.entries(state.days ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (dt < rollingCutoff || dt > resolvedToday || dt < EPOCH_START_DATE) continue;
    for (const wo of rec?.workouts ?? []) {
      for (const ex of wo.exercises ?? []) {
        if (ex.key === "cg_bench_heavy") {
          const maxRaw = Math.max(0, ...(ex.sets ?? []).map((s) => s.weightKg || 0));
          const needsSpotter =
            maxRaw >= 80 || (runningBenchE1rm > 0 && maxRaw >= runningBenchE1rm * 0.85);
          if (needsSpotter && !wo.spotterConfirmed) {
            skippedUnspottedHeavyBench = true;
            continue;
          }
          if (ex.bestE1rm && ex.bestE1rm > runningBenchE1rm) {
            runningBenchE1rm = ex.bestE1rm;
          }
        }
        rollingPeak[ex.key] = Math.max(rollingPeak[ex.key] ?? 0, ex.bestE1rm || 0);
      }
    }
  }

  const benchLog = logs.cg_bench_heavy;
  const spotterLocked =
    skippedUnspottedHeavyBench ||
    ((benchLog?.bestWeightKg ?? 0) >= 80 && benchLog?.spotterConfirmed !== true);

  const benchPeak = round1(getVerifiedBenchE1rm(state.benchBest, benchLog));
  const benchRolling = round1(
    spotterLocked ? Math.min(79.9, rollingPeak.cg_bench_heavy ?? 0) : (rollingPeak.cg_bench_heavy ?? benchPeak)
  );

  const combinePair = (a: number, b: number): number => {
    if (a > 0 && b > 0) return a + b;
    if (a > 0) return Math.round(a * 1.75);
    if (b > 0) return Math.round(b * 1.75);
    return 0;
  };

  const hingeA = logs.cg_bb_rdl?.bestE1rm ?? 0;
  const hingeB = Math.max(
    logs.cg_bench_hip_thrust?.bestE1rm ?? 0,
    (logs.cg_glute_bridge?.bestE1rm ?? 0) * 1.75
  );
  const hingePeak = round1(combinePair(hingeA, hingeB));
  const hingeRollA =
    rollingPeak.cg_bb_rdl ??
    (logs.cg_bb_rdl?.lastDate >= rollingCutoff ? logs.cg_bb_rdl?.bestE1rm ?? 0 : 0);
  const hingeRollB = Math.max(
    rollingPeak.cg_bench_hip_thrust ??
      (logs.cg_bench_hip_thrust?.lastDate >= rollingCutoff
        ? logs.cg_bench_hip_thrust?.bestE1rm ?? 0
        : 0),
    (rollingPeak.cg_glute_bridge ?? 0) * 1.75
  );
  const hingeRolling = round1(combinePair(hingeRollA, hingeRollB));

  // Pull: normalize 2:1 cable row at 0.5x when used; prefer cg_bb_row / cg_db_row / cg_cable_row
  const pullA = Math.max(
    logs.cg_lat_pd_wide?.bestE1rm ?? 0,
    logs.cg_lat_pd_close?.bestE1rm ?? 0
  );
  const pullB = Math.max(
    logs.cg_bb_row?.bestE1rm ?? 0,
    (logs.cg_db_row?.bestE1rm ?? 0) * 2,
    Math.max(logs.cg_cable_row?.bestE1rm ?? 0, 0) * 0.5
  );
  const pullPeak = round1(combinePair(pullA, pullB));
  const pullRollA = Math.max(
    rollingPeak.cg_lat_pd_wide ?? 0,
    rollingPeak.cg_lat_pd_close ?? 0
  );
  const pullRollB = Math.max(
    rollingPeak.cg_bb_row ?? 0,
    (rollingPeak.cg_db_row ?? 0) * 2,
    (rollingPeak.cg_cable_row ?? 0) * 0.5
  );
  const pullRolling = round1(combinePair(pullRollA, pullRollB || pullB));

  const lowerA = logs.cg_leg_press?.bestE1rm ?? 0;
  const lowerB = Math.max(
    logs.cg_goblet_squat?.bestE1rm ?? 0,
    logs.cg_sumo_squat?.bestE1rm ?? 0,
    (logs.cg_bss?.bestE1rm ?? 0) * 1.75
  );
  const lowerPeak = round1(combinePair(lowerA, lowerB));
  const lowerRollA =
    rollingPeak.cg_leg_press ??
    (logs.cg_leg_press?.lastDate >= rollingCutoff ? logs.cg_leg_press?.bestE1rm ?? 0 : 0);
  const lowerRollB = Math.max(
    rollingPeak.cg_goblet_squat ??
      (logs.cg_goblet_squat?.lastDate >= rollingCutoff
        ? logs.cg_goblet_squat?.bestE1rm ?? 0
        : 0),
    rollingPeak.cg_sumo_squat ?? 0,
    (rollingPeak.cg_bss ?? 0) * 1.75
  );
  const lowerRolling = round1(combinePair(lowerRollA, lowerRollB));

  const defs = [
    {
      id: "vulcan_push",
      name: "Cartenon Stone Sentinel",
      title: "Push Trial",
      liftLabel: "Flat Bench e1RM",
      currentKg: benchPeak,
      currentRollingKg: benchRolling || benchPeak,
      peakKg: benchPeak,
      targetKg: 100,
      waveTargets: [82, 89, 98, 100],
      spotterLocked,
    },
    {
      id: "tusk_hinge",
      name: "Kargalgan, High Orc Shaman",
      title: "Hinge & Glute Trial",
      liftLabel: "BB RDL + Hip Thrust (or 1.75x Bridge)",
      currentKg: hingePeak,
      currentRollingKg: hingeRolling || hingePeak,
      peakKg: hingePeak,
      targetKg: 220,
      waveTargets: [120, 150, 185, 220],
    },
    {
      id: "metus_pull",
      name: "Ice Bear Alpha",
      title: "Pull Trial",
      liftLabel: "Lat Pulldown + Row e1RM",
      currentKg: pullPeak,
      currentRollingKg: pullRolling || pullPeak,
      peakKg: pullPeak,
      targetKg: 180,
      waveTargets: [100, 125, 150, 180],
    },
    {
      id: "titan_lower",
      name: "Supergiant Gate Construct",
      title: "Lower Trial",
      liftLabel: "Leg Press + Squat/1.75x BSS e1RM",
      currentKg: lowerPeak,
      currentRollingKg: lowerRolling || lowerPeak,
      peakKg: lowerPeak,
      targetKg: 240,
      waveTargets: [130, 165, 200, 240],
    },
  ];

  return defs.map((d) => ({
    id: d.id,
    name: d.name,
    title: d.title,
    liftLabel: d.liftLabel,
    currentKg: d.currentKg,
    currentRollingKg: d.currentRollingKg,
    peakKg: d.peakKg,
    targetKg: d.targetKg,
    pct: Math.max(0, Math.min(100, Math.round((d.currentKg / d.targetKg) * 100))),
    cleared: d.currentKg >= d.targetKg,
    spotterLocked: d.spotterLocked,
    waves: d.waveTargets.map((target) => ({
      label: `${target} kg`,
      targetKg: target,
      cleared: d.currentKg >= target,
    })),
  }));
}

export const SYSTEM_TITLES: SystemTitleDef[] = [
  {
    id: "awakened_hunter",
    name: "Awakened Hunter",
    description: "Survived the Double Dungeon reawakening and entered the System.",
    requirement: "Unlocked at Level 1 (Epoch Start)",
    bonusTag: "Baseline Protocol",
  },
  {
    id: "wolf_slayer",
    name: "Wolf Slayer",
    description: "Cleared the E-Rank Instant Dungeon and cut down Kasaka.",
    requirement: "Slay Kasaka or clear 5+ workouts (DMG >= 2,500)",
    bonusTag: "Dungeon Striker",
  },
  {
    id: "demon_castle_climber",
    name: "Demon Castle Climber",
    description: "Defeated Cerberus and broke into the Demon Castle upper floors.",
    requirement: "Reach Demon Castle Floor 25+ or slay Cerberus",
    bonusTag: "Heavy Compound",
  },
  {
    id: "iron_fanged_striker",
    name: "Iron-Fanged Striker",
    description: "Pushed barbell strength into verified critical PR territory.",
    requirement: "Hit 3+ verified PRs or reach 85+ kg Spotter-confirmed Bench e1RM",
    bonusTag: "+250 Strike",
    combatFlatDmg: 250,
  },
  {
    id: "midnight_sovereign",
    name: "Midnight Sovereign",
    description: "Sealed qualified OMAD windows against late-night cravings.",
    requirement: "Seal 7+ qualified OMAD nights",
    bonusTag: "OMAD Mastery",
  },
  {
    id: "commanders_fall",
    name: "Commander's Fall",
    description: "Defeated Blood-Red Commander Igris in the Job Change Trial.",
    requirement: "Slay Blood-Red Commander Igris (135k total DMG)",
    bonusTag: "Job Change",
  },
  {
    id: "one_who_overcame_adversity",
    name: "One Who Overcame Adversity",
    description: "Held an unbroken active streak through travel, work, and fatigue.",
    requirement: "Reach a 14+ day active streak",
    bonusTag: "Unbreakable",
  },
  {
    id: "monarch_of_shadows",
    name: "Monarch of Shadows",
    description: "Ascended to S-Rank authority or conquered the Double Dungeon.",
    requirement: "Reach Level 40 (S-Rank) or slay Statue of God",
    bonusTag: "+250 Sovereign Strike",
    combatFlatDmg: 250,
  },
];

/**
 * v4.0 System Store: Themes + 3 Science-Safe Consumables. Zero P2W skip passes.
 */
export const SYSTEM_STORE_ITEMS: SystemStoreItem[] = [
  {
    id: "theme_monarch_cyan",
    category: "theme",
    name: "Monarch Cyan HUD",
    description: "Default System Architect obsidian & electric cyan aura.",
    costGold: 0,
    themeId: "monarch_cyan",
    accentHex: "#00d4ff",
    tag: "DEFAULT",
  },
  {
    id: "theme_blood_igris",
    category: "theme",
    name: "Blood-Red Igris HUD",
    description: "Crimson Job-Change armor aura forged from Commander Igris.",
    costGold: 500,
    themeId: "blood_igris",
    accentHex: "#ef4444",
    tag: "THEME",
  },
  {
    id: "theme_shadow_violet",
    category: "theme",
    name: "Shadow Monarch Violet",
    description: "Deep necromancer violet radiance for Shadow Extraction.",
    costGold: 900,
    themeId: "shadow_violet",
    accentHex: "#8b5cf6",
    tag: "THEME",
  },
  {
    id: "theme_white_flame",
    category: "theme",
    name: "White Flame Monarch",
    description: "Sovereign platinum-gold radiance from Demon Castle 100F.",
    costGold: 1500,
    themeId: "white_flame",
    accentHex: "#f59e0b",
    tag: "THEME",
  },
  {
    id: "consumable_whetstone",
    category: "consumable",
    name: "Whetstone of Precision",
    description: "+15% Boss Strike on next workout clearing Warmup + Guard + RIR + Spotter gates.",
    costGold: 150,
    consumableId: "whetstone",
    accentHex: "#06b6d4",
    tag: "COMBAT",
  },
  {
    id: "consumable_shadow_banner",
    category: "consumable",
    name: "Shadow Army Banner",
    description: "+25% Shadow damage & +5% Crit chance on one tactical raid.",
    costGold: 200,
    consumableId: "shadow_banner",
    accentHex: "#8b5cf6",
    tag: "TACTICAL",
  },
  {
    id: "consumable_red_gate_key",
    category: "consumable",
    name: "Red Gate Key",
    description: "Unlocks a 72h optional Hardcore Gate challenge (0 streak penalty).",
    costGold: 250,
    consumableId: "red_gate_key",
    accentHex: "#ef4444",
    tag: "CHALLENGE",
  },
];

export function computePlayerIdentity(
  state: Pick<
    MonarchPersistedState,
    | "legacyXp"
    | "earnedXp"
    | "days"
    | "legacyWorkouts"
    | "extractedShadowIds"
    | "lowMana"
    | "totalPrs"
    | "benchBest"
    | "exerciseLogs"
    | "equippedTitleId"
    | "unlockedThemeIds"
    | "activeThemeId"
  > &
    Partial<
      Pick<
        MonarchPersistedState,
        | "shadowGrades"
        | "goldSpent"
        | "goldDebt"
        | "bestActiveStreak"
        | "kcalTarget"
        | "proteinTargetG"
        | "weightEma"
        | "breathGuard"
        | "redGateByWeek"
        | "activeRedGateKeyChallenge"
        | "slainBossIds"
        | "readingMinPages"
      >
    >,
  today: Date = new Date()
): PlayerIdentitySummary {
  const todayKey = getTodayKey(today);
  const lvl = levelFromMonarchXp((state.legacyXp ?? 0) + (state.earnedXp ?? 0));
  const raid = computeDungeonRaidState(state.days ?? {}, todayKey, state);
  const streak = computeStreakAndCombo(state.days ?? {}, today);
  const readiness = computeAuthoritativeReadinessAndFatigue(state, today);

  const epochDays = Object.entries(state.days ?? {})
    .filter(([dt]) => dt >= EPOCH_START_DATE)
    .map(([, rec]) => rec);

  const primaryWorkoutsCount =
    (state.legacyWorkouts ?? 0) +
    epochDays.reduce((sum, d) => sum + (d.workouts?.length ?? 0), 0);
  const standaloneFloorCount = epochDays.reduce(
    (sum, d) => sum + ((d.workouts?.length ?? 0) === 0 && d.survivalFloorCleared ? 1 : 0),
    0
  );
  const totalWorkouts = primaryWorkoutsCount + standaloneFloorCount;
  const totalOmadSeals = epochDays.filter((d) =>
    isOmadWindowAdhered(d, state.kcalTarget ?? 1800)
  ).length;
  const totalMovements = epochDays.reduce(
    (sum, d) =>
      sum + (d.movements ?? []).filter((m) => !m.swimBeforeLiftViolation).length,
    0
  );

  // Job Class Evolution (v4 canonical: Shadow Vanguard replaces Knight Slayer)
  const extractedIds = (state.extractedShadowIds ?? ["igris"]).filter((id) => id !== "tank");
  const slainIds = new Set(raid.slainBosses.map((b) => b.id));
  let jobClass: JobClassName = "Awakened Player";
  let nextJobClass: JobClassName | null = "Dungeon Striker";
  let nextJobRequirement: string | null = "Level 5, 3 workouts, or slay Kasaka";

  if (
    lvl.level >= 40 ||
    slainIds.has("statue_of_god") ||
    extractedIds.includes("bellion")
  ) {
    jobClass = "Shadow Monarch";
    nextJobClass = null;
    nextJobRequirement = null;
  } else if (
    lvl.level >= 25 ||
    slainIds.has("igris_trial") ||
    extractedIds.length >= 4
  ) {
    jobClass = "Necromancer";
    nextJobClass = "Shadow Monarch";
    nextJobRequirement = "Level 40, extract Bellion, or slay Statue of God";
  } else if (lvl.level >= 15 || slainIds.has("cerberus")) {
    jobClass = "Shadow Vanguard";
    nextJobClass = "Necromancer";
    nextJobRequirement = "Level 25, slay Igris, or extract 4 shadows";
  } else if (
    lvl.level >= 5 ||
    slainIds.has("kasaka_dungeon") ||
    totalWorkouts >= 3
  ) {
    jobClass = "Dungeon Striker";
    nextJobClass = "Shadow Vanguard";
    nextJobRequirement = "Level 15 or slay Cerberus";
  }

  // System Gold Ledger (spec section 3.3 exact faucets, zero double-debt subtraction)
  const questSweepGold = epochDays.reduce((s, d) => {
    if (d.dailyQuestSweepGold && d.dailyQuestSweepGold > 0) {
      return s + d.dailyQuestSweepGold;
    }
    return s + (d.dailyQuestSweepXpAwarded ? 40 : 0);
  }, 0);
  const nightBridgeGold = epochDays.reduce(
    (s, d) => s + (d.nightBridgeUsed ? 10 : 0),
    0
  );
  const cappedMoveGold = epochDays.reduce((s, d) => {
    const validNonStep = (d.movements ?? []).some(
      (m) => m.kind !== "steps_10k" && m.kind !== "steps_15k" && !m.swimBeforeLiftViolation
    );
    const has10k =
      Boolean(d.steps10kAwarded) ||
      (d.samsungSteps ?? 0) >= 10000 ||
      (d.movements ?? []).some((m) => m.kind === "steps_10k" || m.kind === "steps_15k");
    const has15k =
      Boolean(d.steps15kAwarded) ||
      (d.samsungSteps ?? 0) >= 15000 ||
      (d.movements ?? []).some((m) => m.kind === "steps_15k");
    return s + (validNonStep ? 25 : 0) + (has10k ? 20 : 0) + (has15k ? 10 : 0);
  }, 0);
  const readingMin = state.readingMinPages || 5;
  const reading5pDays = epochDays.filter((d) => getDailyReadingPages(d) >= readingMin).length;
  const trials = computeIronTrials(state, todayKey);
  const trialWavesCleared = trials.reduce(
    (s, t) => s + t.waves.filter((w) => w.cleared).length,
    0
  );
  const vesselSlainCount = state.slainBossIds?.length ?? 0;
  const weeklyGateContractsCleared = Object.values(state.redGateByWeek ?? {}).filter(
    (c) => Boolean(c?.cleared)
  ).length;
  const redGateKeyClearedGold = state.activeRedGateKeyChallenge?.cleared ? 150 : 0;

  const isShadowMonarchTitle = state.equippedTitleId === "monarch_of_shadows";
  const isMidnightSovereign = state.equippedTitleId === "midnight_sovereign";
  const isIronFanged = state.equippedTitleId === "iron_fanged_striker";

  const bossSlayGold = isShadowMonarchTitle
    ? Math.round(raid.bossSlayGoldTotal * 1.15)
    : raid.bossSlayGoldTotal;
  const totalGoldEarned =
    bossSlayGold +
    raid.executionGoldTotal +
    raid.armorBreakGoldTotal +
    trialWavesCleared * 150 +
    vesselSlainCount * 500 +
    primaryWorkoutsCount * 50 +
    standaloneFloorCount * 25 +
    totalOmadSeals * (isMidnightSovereign ? 40 : 30) +
    (state.totalPrs ?? 0) * (isIronFanged ? 85 : 60) +
    cappedMoveGold +
    questSweepGold +
    reading5pDays * 15 +
    weeklyGateContractsCleared * 300 +
    redGateKeyClearedGold +
    nightBridgeGold;

  const goldSpent = Math.max(0, Math.round(state.goldSpent ?? 0));
  const goldDebt = Math.max(0, goldSpent - totalGoldEarned);
  const goldBalance = Math.max(0, totalGoldEarned - goldSpent);

  // Titles (using verified Bench e1RM & real workout damage)
  const benchE1rm = getVerifiedBenchE1rm(
    state.benchBest,
    state.exerciseLogs?.cg_bench_heavy
  );
  const bestStreak = Math.max(state.bestActiveStreak ?? 0, streak.activeStreak);

  const titleConditions: Record<string, boolean> = {
    awakened_hunter: true,
    wolf_slayer:
      slainIds.has("kasaka_dungeon") ||
      (totalWorkouts >= 5 && raid.totalDamageDealt >= 2500),
    demon_castle_climber:
      raid.demonCastleFloor >= 25 || slainIds.has("cerberus"),
    iron_fanged_striker: (state.totalPrs ?? 0) >= 3 || benchE1rm >= 85,
    midnight_sovereign: totalOmadSeals >= 7,
    commanders_fall: slainIds.has("igris_trial"),
    one_who_overcame_adversity: bestStreak >= 14,
    monarch_of_shadows: lvl.level >= 40 || slainIds.has("statue_of_god"),
  };

  const unlockedTitles = SYSTEM_TITLES.filter((t) => titleConditions[t.id]);
  const unlockedTitleIds = unlockedTitles.map((t) => t.id);
  const equippedTitle =
    unlockedTitles.find((t) => t.id === state.equippedTitleId) ??
    unlockedTitles[0] ??
    SYSTEM_TITLES[0];

  const unlockedThemeIds = Array.from(
    new Set<SystemThemeId>([
      "monarch_cyan",
      ...(state.unlockedThemeIds ?? []),
    ])
  );
  const activeThemeId: SystemThemeId =
    state.activeThemeId && unlockedThemeIds.includes(state.activeThemeId)
      ? state.activeThemeId
      : "monarch_cyan";

  return {
    level: lvl.level,
    rankTitle: lvl.rank.title,
    jobClass,
    nextJobClass,
    nextJobRequirement,
    readinessScore: readiness.readinessScore,
    readinessTier: readiness.readinessTier,
    fatigueScore: readiness.fatigueScore,
    fatigueBand: readiness.fatigueBand,
    consecutiveLiftDays: readiness.consecutiveLiftDays,
    totalGoldEarned,
    goldSpent,
    goldDebt,
    goldBalance,
    unlockedTitles,
    unlockedTitleIds,
    equippedTitle,
    activeThemeId,
    unlockedThemeIds,
    totalWorkouts,
    totalOmadSeals,
    totalMovements,
    floorRankBadge: raid.floorRankBadge,
  };
}

export { calibratedE1rm, computeReadingStreak, applyMonarchXpBonus, computeDailyQuestStatus };
