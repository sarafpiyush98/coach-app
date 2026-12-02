import { VESSEL_BOSSES, type VesselBossDef } from "./monarch-catalog";
import {
  EPOCH_START_DATE,
  computeStreakAndCombo,
  getLastWorkoutEffort,
  getTodayKey,
  levelFromMonarchXp,
  normalizeSplitId,
} from "./store/selectors";
import type {
  DayRecord,
  MonarchPersistedState,
  MovementKind,
  WorkoutLogSummary,
} from "./store/types";
import { diffCalendarDays, shiftDateKey } from "./weight-engine";

export { VESSEL_BOSSES, type VesselBossDef };

// ============================================================
// Monarch v3.1 Boss Combat, Iron Trials, Identity & Store Engine
// ============================================================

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

export interface DungeonBossDef {
  id: string;
  name: string;
  dungeon: string;
  floor: number;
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
  slainBosses: DungeonBossDef[];
  nextBoss: DungeonBossDef | null;
  demonCastleFloor: number;
  bossSlayGoldTotal: number;
  todayDamageDealt: number;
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
  targetKg: number;
  pct: number;
  cleared: boolean;
  waves: IronTrialWave[];
}

export interface SystemTitleDef {
  id: string;
  name: string;
  description: string;
  requirement: string;
  bonusTag: string;
}

export interface SystemStoreItem {
  id: string;
  category: "theme" | "pass";
  name: string;
  description: string;
  costGold: number;
  themeId?: SystemThemeId;
  accentHex: string;
  tag: string;
}

export type FatigueBand = "FRESH" | "STEADY" | "STRAINED" | "CRITICAL";

export type JobClassName =
  | "Awakened Player"
  | "Dungeon Striker"
  | "Knight Slayer"
  | "Necromancer"
  | "Shadow Monarch";

export interface PlayerIdentitySummary {
  level: number;
  rankTitle: string;
  jobClass: JobClassName;
  nextJobClass: JobClassName | null;
  nextJobRequirement: string | null;
  fatigueScore: number;
  fatigueBand: FatigueBand;
  consecutiveLiftDays: number;
  totalGoldEarned: number;
  goldSpent: number;
  goldBalance: number;
  unlockedTitles: SystemTitleDef[];
  unlockedTitleIds: string[];
  equippedTitle: SystemTitleDef;
  activeThemeId: SystemThemeId;
  unlockedThemeIds: SystemThemeId[];
  totalWorkouts: number;
  totalOmadSeals: number;
  totalMovements: number;
}

export const DUNGEON_BOSSES: DungeonBossDef[] = [
  {
    id: "kasaka_dungeon",
    name: "Blue Venom-Fanged Kasaka",
    dungeon: "E-Rank Instant Dungeon",
    floor: 10,
    hpMax: 25000,
    rewardGold: 250,
    weakness: "OMAD Seal & Consistency",
    sigil: "fang",
  },
  {
    id: "cerberus",
    name: "Cerberus, Gatekeeper of Hell",
    dungeon: "Demon Castle Gate",
    floor: 25,
    hpMax: 45000,
    rewardGold: 400,
    weakness: "Heavy Compound Tonnage",
    sigil: "hound",
  },
  {
    id: "igris_trial",
    name: "Blood-Red Commander Igris",
    dungeon: "Job Change Dungeon",
    floor: 40,
    hpMax: 65000,
    rewardGold: 650,
    weakness: "PR Critical Strikes",
    sigil: "helm",
  },
  {
    id: "baruka",
    name: "Ice Elf Baruka",
    dungeon: "Red Gate Boss",
    floor: 55,
    hpMax: 85000,
    rewardGold: 800,
    weakness: "Sport & Step Endurance",
    sigil: "blade",
  },
  {
    id: "vulcan_baron",
    name: "Vulcan, Demon Baron",
    dungeon: "Demon Castle 50F",
    floor: 65,
    hpMax: 110000,
    rewardGold: 1000,
    weakness: "Upper Push Overload",
    sigil: "anvil",
  },
  {
    id: "metus",
    name: "Metus, Undead Guide",
    dungeon: "Demon Castle 75F",
    floor: 75,
    hpMax: 140000,
    rewardGold: 1250,
    weakness: "Back & Pull Volume",
    sigil: "crown",
  },
  {
    id: "baran",
    name: "Demon King Baran",
    dungeon: "Demon Castle 100F",
    floor: 85,
    hpMax: 180000,
    rewardGold: 1800,
    weakness: "Full-Split Mastery",
    sigil: "lightning",
  },
  {
    id: "beru_jeju",
    name: "Ant King Beru",
    dungeon: "Jeju Island S-Rank",
    floor: 95,
    hpMax: 230000,
    rewardGold: 2500,
    weakness: "Relentless Weekly Streaks",
    sigil: "wings",
  },
  {
    id: "statue_of_god",
    name: "Statue of God (The Architect)",
    dungeon: "Double Dungeon",
    floor: 100,
    hpMax: 300000,
    rewardGold: 4000,
    weakness: "Sovereign Discipline",
    sigil: "eye",
  },
];

const MOVEMENT_BOSS_DAMAGE: Record<MovementKind, number> = {
  badminton_1h: 3500,
  badminton_2h: 7000,
  cg_swim: 3000,
  zone2_jog: 3000,
  pack_incline: 3500,
  brisk_walk: 1500,
  sunrise_trek: 6000,
  steps_10k: 2500,
  steps_15k: 4000,
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Computes dungeon boss damage dealt by a completed workout session.
 */
export function computeWorkoutBossDamage(
  wo: WorkoutLogSummary,
  armorBroken?: boolean
): { damage: number; isCrit: boolean; armorBroken: boolean } {
  const base = Math.max(
    2500,
    Math.round(
      wo.tonnageKg && wo.tonnageKg > 0 ? wo.tonnageKg : wo.setsCompleted * 350
    )
  );
  const setBonus = wo.setsCompleted * 150;
  const prsHit = wo.prsHit ?? 0;
  const isCrit = prsHit > 0;
  const raw = isCrit
    ? Math.round((base + setBonus) * 1.5 + prsHit * 1500)
    : base + setBonus;
  const broken = Boolean(armorBroken);
  const damage = broken ? Math.round(raw * 1.15) : raw;
  return { damage, isCrit, armorBroken: broken };
}

/**
 * Computes dungeon boss damage dealt by a movement or cardio/sport entry.
 */
export function computeMovementBossDamage(kind: MovementKind): number {
  return MOVEMENT_BOSS_DAMAGE[kind] ?? 0;
}

/**
 * Walks chronological epoch logs to compute sequential 9-boss dungeon raid progress.
 */
export function computeDungeonRaidState(
  days: Record<string, DayRecord>,
  todayKey?: string
): DungeonRaidState {
  const resolvedTodayKey =
    todayKey && /^\d{4}-\d{2}-\d{2}$/.test(todayKey)
      ? todayKey
      : getTodayKey();

  const sortedDates = Object.keys(days ?? {})
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k >= EPOCH_START_DATE)
    .sort();

  let totalDamageDealt = 0;
  let todayDamageDealt = 0;

  for (const dt of sortedDates) {
    const rec = days[dt];
    if (!rec) continue;

    const dayProtein = (rec.foods ?? []).reduce(
      (sum, f) => sum + (f.proteinG || 0),
      0
    );
    const armorBroken = Boolean(rec.dinnerSkipped || dayProtein >= 140);

    let dayDmg = 0;
    for (const wo of rec.workouts ?? []) {
      dayDmg += computeWorkoutBossDamage(wo, armorBroken).damage;
    }
    let maxNonStepMoveDmg = 0;
    for (const mv of rec.movements ?? []) {
      const dmg = computeMovementBossDamage(mv.kind);
      if (mv.kind === "steps_10k" || mv.kind === "steps_15k") {
        dayDmg += dmg;
      } else if (dmg > maxNonStepMoveDmg) {
        maxNonStepMoveDmg = dmg;
      }
    }
    dayDmg += maxNonStepMoveDmg;
    if (rec.dinnerSkipped) {
      dayDmg += 2000;
    }
    if (rec.survivalFloorCleared && (rec.workouts?.length ?? 0) === 0) {
      dayDmg += 1800;
    }

    totalDamageDealt += dayDmg;
    if (dt === resolvedTodayKey) {
      todayDamageDealt = dayDmg;
    }
  }

  let remaining = totalDamageDealt;
  const slainBosses: DungeonBossDef[] = [];
  let bossSlayGoldTotal = 0;
  let currentBoss: DungeonBossDef = DUNGEON_BOSSES[DUNGEON_BOSSES.length - 1];
  let currentBossDamageDealt = currentBoss.hpMax;
  let currentBossHpRemaining = 0;
  let currentBossHpPct = 0;
  let nextBoss: DungeonBossDef | null = null;
  let demonCastleFloor = 100;

  let activeIdx = -1;
  for (let i = 0; i < DUNGEON_BOSSES.length; i++) {
    const boss = DUNGEON_BOSSES[i];
    if (remaining >= boss.hpMax) {
      remaining -= boss.hpMax;
      slainBosses.push(boss);
      bossSlayGoldTotal += boss.rewardGold;
    } else {
      activeIdx = i;
      break;
    }
  }

  if (activeIdx >= 0) {
    currentBoss = DUNGEON_BOSSES[activeIdx];
    currentBossDamageDealt = remaining;
    currentBossHpRemaining = Math.max(0, currentBoss.hpMax - remaining);
    currentBossHpPct = Math.max(
      0,
      Math.min(100, Math.round((currentBossHpRemaining / currentBoss.hpMax) * 100))
    );
    nextBoss =
      activeIdx + 1 < DUNGEON_BOSSES.length
        ? DUNGEON_BOSSES[activeIdx + 1]
        : null;

    const prevFloor = activeIdx === 0 ? 1 : DUNGEON_BOSSES[activeIdx - 1].floor;
    const progressRatio = Math.max(
      0,
      Math.min(1, currentBossDamageDealt / Math.max(1, currentBoss.hpMax))
    );
    demonCastleFloor = Math.max(
      1,
      Math.min(
        100,
        Math.round(prevFloor + progressRatio * (currentBoss.floor - prevFloor))
      )
    );
  }

  return {
    totalDamageDealt,
    currentBoss,
    currentBossDamageDealt,
    currentBossHpRemaining,
    currentBossHpPct,
    slainBosses,
    nextBoss,
    demonCastleFloor,
    bossSlayGoldTotal,
    todayDamageDealt,
  };
}

/**
 * Computes progress across the 4 Multi-Lift Iron Trials (Push, Hinge, Pull, Lower).
 */
export function computeIronTrials(
  state: Pick<MonarchPersistedState, "exerciseLogs" | "benchBest">
): IronTrialBoss[] {
  const logs = state.exerciseLogs ?? {};

  const benchCurrent = round1(
    Math.max(state.benchBest?.e1rm ?? 0, logs.cg_bench_heavy?.bestE1rm ?? 0)
  );
  const hingeCurrent = round1(
    (logs.cg_bb_rdl?.bestE1rm ?? 0) +
      (logs.cg_bench_hip_thrust?.bestE1rm ?? 0)
  );
  const pullCurrent = round1(
    Math.max(
      logs.cg_lat_pd_wide?.bestE1rm ?? 0,
      logs.cg_lat_pd_close?.bestE1rm ?? 0
    ) + (logs.cg_cable_row?.bestE1rm ?? 0)
  );
  const lowerCurrent = round1(
    (logs.cg_leg_press?.bestE1rm ?? 0) +
      Math.max(
        logs.cg_goblet_squat?.bestE1rm ?? 0,
        logs.cg_sumo_squat?.bestE1rm ?? 0
      )
  );

  const defs: Array<{
    id: string;
    name: string;
    title: string;
    liftLabel: string;
    currentKg: number;
    targetKg: number;
    waveTargets: number[];
  }> = [
    {
      id: "vulcan_push",
      name: "Vulcan, Demon Baron",
      title: "Push Trial",
      liftLabel: "Flat Bench e1RM",
      currentKg: benchCurrent,
      targetKg: 100,
      waveTargets: [82, 89, 98, 100],
    },
    {
      id: "tusk_hinge",
      name: "Tusk, High Orc Shaman",
      title: "Hinge & Glute Trial",
      liftLabel: "BB RDL + BB Hip Thrust e1RM",
      currentKg: hingeCurrent,
      targetKg: 220,
      waveTargets: [120, 150, 185, 220],
    },
    {
      id: "metus_pull",
      name: "Metus, Undead Monarch",
      title: "Pull Trial",
      liftLabel: "Lat Pulldown + Cable Row e1RM",
      currentKg: pullCurrent,
      targetKg: 180,
      waveTargets: [100, 125, 150, 180],
    },
    {
      id: "titan_lower",
      name: "Titan of CG",
      title: "Lower Trial",
      liftLabel: "Leg Press + Goblet/Sumo Squat e1RM",
      currentKg: lowerCurrent,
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
    targetKg: d.targetKg,
    pct: Math.max(0, Math.min(100, Math.round((d.currentKg / d.targetKg) * 100))),
    cleared: d.currentKg >= d.targetKg,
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
    requirement: "Slay Blue Venom-Fanged Kasaka or 5+ workouts",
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
    description: "Pushed barbell strength into critical PR territory.",
    requirement: "Hit 3+ PRs or reach 85+ kg Bench e1RM",
    bonusTag: "PR Crit Aura",
  },
  {
    id: "midnight_sovereign",
    name: "Midnight Sovereign",
    description: "Sealed the OMAD window against late-night cravings.",
    requirement: "Seal 7+ OMAD nights",
    bonusTag: "Shadow Poison",
  },
  {
    id: "knight_killer",
    name: "Knight Killer",
    description: "Bestowed for defeating Blood-Red Commander Igris in the Job Change Trial.",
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
    bonusTag: "Sovereign",
  },
];

export const SYSTEM_STORE_ITEMS: SystemStoreItem[] = [
  {
    id: "theme_monarch_cyan",
    category: "theme",
    name: "Monarch Cyan HUD",
    description: "Default System Architect obsidian & electric cyan aura.",
    costGold: 0,
    themeId: "monarch_cyan",
    accentHex: "#3b6cf6",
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
    id: "pass_guilt_free_feast",
    category: "pass",
    name: "Sovereign Feast Pass",
    description: "Pre-planned high-protein social feast / dessert bonus with zero guilt.",
    costGold: 400,
    accentHex: "#f59e0b",
    tag: "PASS",
  },
  {
    id: "pass_recovery_spa",
    category: "pass",
    name: "Hunter Recovery Pass",
    description: "Full guilt-free sauna / massage / recovery day while holding streak.",
    costGold: 600,
    accentHex: "#22c55e",
    tag: "PASS",
  },
  {
    id: "pass_gear_upgrade",
    category: "pass",
    name: "Arsenal Gear Voucher",
    description: "Redeem for real training gear (straps, chalk, grip, court shoes).",
    costGold: 1200,
    accentHex: "#60a5fa",
    tag: "PASS",
  },
];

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
 * Computes Job Class Evolution, Fatigue Meter (0..100), System Gold,
 * unlocked/equipped Titles, and unlocked/active HUD Theme.
 */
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
    | "goldSpent"
    | "benchBest"
    | "exerciseLogs"
    | "bestActiveStreak"
    | "equippedTitleId"
    | "unlockedThemeIds"
    | "activeThemeId"
  >,
  today: Date = new Date()
): PlayerIdentitySummary {
  const todayKey = getTodayKey(today);
  const lvl = levelFromMonarchXp((state.legacyXp ?? 0) + (state.earnedXp ?? 0));
  const raid = computeDungeonRaidState(state.days ?? {}, todayKey);
  const streak = computeStreakAndCombo(state.days ?? {}, today);

  const allDays = Object.entries(state.days ?? {})
    .filter(([dt]) => dt >= EPOCH_START_DATE)
    .map(([, rec]) => rec);

  const epochWorkouts = allDays.reduce(
    (sum, d) =>
      sum +
      (d.workouts?.length ?? 0) +
      ((d.workouts?.length ?? 0) === 0 && d.survivalFloorCleared ? 1 : 0),
    0
  );
  const totalWorkouts = (state.legacyWorkouts ?? 0) + epochWorkouts;
  const totalOmadSeals = allDays.filter((d) => Boolean(d.dinnerSkipped)).length;
  const totalMovements = allDays.reduce(
    (sum, d) => sum + (d.movements?.length ?? 0),
    0
  );

  // Job Class Evolution
  const extractedIds = state.extractedShadowIds ?? ["igris"];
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
    jobClass = "Knight Slayer";
    nextJobClass = "Necromancer";
    nextJobRequirement = "Level 25, slay Igris, or extract 4 shadows";
  } else if (
    lvl.level >= 5 ||
    slainIds.has("kasaka_dungeon") ||
    totalWorkouts >= 3
  ) {
    jobClass = "Dungeon Striker";
    nextJobClass = "Knight Slayer";
    nextJobRequirement = "Level 15 or slay Cerberus";
  }

  // Fatigue Meter (0..100)
  const todayRec = state.days?.[todayKey];
  let rawFatigue = 15;

  const sleep = todayRec?.sleepHours;
  if (typeof sleep === "number" && sleep > 0) {
    if (sleep < 5) rawFatigue += 35;
    else if (sleep < 6) rawFatigue += 22;
    else if (sleep < 7) rawFatigue += 10;
    else if (sleep >= 8) rawFatigue -= 10;
  }

  const lastEffort = getLastWorkoutEffort(state.days ?? {});
  if (lastEffort) {
    const daysSince = Math.max(0, diffCalendarDays(lastEffort.date, todayKey));
    const decay = daysSince <= 2 ? 1 : daysSince <= 4 ? 0.5 : 0;
    if (decay > 0) {
      if (lastEffort.effort === "fatigued") {
        rawFatigue += Math.round(
          (30 + (lastEffort.consecutiveHard >= 2 ? 10 : 0)) * decay
        );
      } else if (lastEffort.effort === "grinder") {
        rawFatigue += Math.round(
          (20 + (lastEffort.consecutiveHard >= 2 ? 8 : 0)) * decay
        );
      } else if (lastEffort.effort === "solid") {
        rawFatigue += Math.round(8 * decay);
      } else if (lastEffort.effort === "easy") {
        rawFatigue -= Math.round(5 * decay);
      }
    }
  }

  const consecutiveLiftDays = computeConsecutiveLiftDays(
    state.days ?? {},
    todayKey
  );
  rawFatigue += Math.min(50, consecutiveLiftDays * 10);

  if (todayRec?.restDay) {
    rawFatigue -= 15;
  }
  if (state.lowMana) {
    rawFatigue += 10;
  }

  const fatigueScore = Math.max(0, Math.min(100, Math.round(rawFatigue)));
  const fatigueBand: FatigueBand =
    fatigueScore < 25
      ? "FRESH"
      : fatigueScore < 55
        ? "STEADY"
        : fatigueScore < 75
          ? "STRAINED"
          : "CRITICAL";

  // System Gold
  const totalGoldEarned =
    raid.bossSlayGoldTotal +
    totalWorkouts * 50 +
    totalOmadSeals * 40 +
    (state.totalPrs ?? 0) * 60 +
    totalMovements * 25;
  const goldSpent = Math.max(0, Math.round(state.goldSpent ?? 0));
  const goldBalance = Math.max(0, totalGoldEarned - goldSpent);

  // Earnable Titles
  const benchE1rm = Math.max(
    state.benchBest?.e1rm ?? 0,
    state.exerciseLogs?.cg_bench_heavy?.bestE1rm ?? 0
  );
  const bestStreak = Math.max(state.bestActiveStreak ?? 0, streak.activeStreak);

  const titleConditions: Record<string, boolean> = {
    awakened_hunter: true,
    wolf_slayer: slainIds.has("kasaka_dungeon") || totalWorkouts >= 5,
    demon_castle_climber:
      raid.demonCastleFloor >= 25 || slainIds.has("cerberus"),
    iron_fanged_striker: (state.totalPrs ?? 0) >= 3 || benchE1rm >= 85,
    midnight_sovereign: totalOmadSeals >= 7,
    knight_killer: slainIds.has("igris_trial"),
    one_who_overcame_adversity: bestStreak >= 14,
    monarch_of_shadows: lvl.level >= 40 || slainIds.has("statue_of_god"),
  };

  const unlockedTitles = SYSTEM_TITLES.filter((t) => titleConditions[t.id]);
  const unlockedTitleIds = unlockedTitles.map((t) => t.id);
  const equippedTitle =
    unlockedTitles.find((t) => t.id === state.equippedTitleId) ??
    unlockedTitles[0] ??
    SYSTEM_TITLES[0];

  // Themes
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
    fatigueScore,
    fatigueBand,
    consecutiveLiftDays,
    totalGoldEarned,
    goldSpent,
    goldBalance,
    unlockedTitles,
    unlockedTitleIds,
    equippedTitle,
    activeThemeId,
    unlockedThemeIds,
    totalWorkouts,
    totalOmadSeals,
    totalMovements,
  };
}
