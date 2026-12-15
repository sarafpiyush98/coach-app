import type { SystemThemeId } from "../boss-engine";
import type {
  ArenaId,
  ContextId,
  DayMealPlan,
  GateRankId,
  MealSlot,
  MesocycleBlockId,
  SplitId,
  WeekdayKey,
} from "../monarch-catalog";
import type { NativeHealthConnectPayload } from "../native-bridge";

export interface PlayerStats {
  STR: number;
  AGI: number;
  VIT: number;
  INT: number;
  DSC: number;
}

export type FatigueBand = "FRESH" | "STEADY" | "STRAINED" | "CRITICAL";

export type ReadinessTier =
  | "PRIMED"
  | "READY"
  | "MODERATE_FATIGUE"
  | "HIGH_FATIGUE"
  | "CRITICAL_SYSTEM_WARNING";

export type ShadowId = "igris" | "iron" | "greed" | "kaisel" | "vulcan" | "bellion";
export type ShadowGrade = 1 | 2 | 3 | 4;
export type HapticMode = "full" | "subtle" | "off";
export type TechniqueId = "standard" | "tempo_3s" | "pause_2s" | "rep_1_5";
export type JointFlagId =
  | "shoulder_pinch"
  | "elbow_ache"
  | "lower_back_tight"
  | "knee_ache";
export type BossPhase = "ARMORED" | "ENRAGED" | "EXECUTION_WINDOW";
export type ArmorBreakTier = "INTACT" | "CRACKED" | "SHATTERED";
export type ConsumableId = "whetstone" | "shadow_banner" | "red_gate_key";

export interface ArisePayload {
  id: string;
  name: string;
  title: string;
  subtitle?: string;
}

export type FiveMinFloorTrackId = "bw_circuit" | "mobility_5m" | "walk_5m";
export type IntakeConfidence = "partial" | "complete" | "estimated" | "unlogged";

export interface HebeOrderPrefs {
  bowlId: "hebe_paprika_chicken_bowl" | "hebe_garlic_chicken_bowl" | "none";
  extraChickenQty: 0 | 1 | 2;
  eggSide: "none" | "salsa" | "omelette";
  holdBread: boolean;
  withShake: boolean;
}

export interface SavedMealComboItem {
  presetId?: string;
  label: string;
  spot?: string;
  kcal: number;
  proteinG: number;
  fatG?: number;
  fiberG?: number;
  multiplier: number;
}

export interface SavedMealCombo {
  id: string;
  label: string;
  items: SavedMealComboItem[];
  totalKcal: number;
  totalProteinG: number;
  totalFatG: number;
  createdAtIso: string;
}

export interface DayXpLedger {
  ritualWaterXp?: number;
  ritualElectrolytesXp?: number;
  ritualCreatineXp?: number;
  scaleWeightXp?: number;
  urgeSurfXp?: number;
  readingFloorXp?: number;
  dailyQuestSweepXp?: number;
  steps10kXp?: number;
  steps15kXp?: number;
  bestCardioXp?: number;
  gluttonyRaidXp?: number;
  survivalFloorXp?: number;
  penaltyQuestXp?: number;
  omadEarlySealXp?: number;
  nightBridgeXp?: number;
  ironTrialXp?: number;
  foodSlotXp?: number;
  restDayXp?: number;
}

export interface CaffeineLogEntry {
  id: string;
  timeIso: string;
  mg: number;
  source?: string;
}

export interface WorkoutCombatMeta {
  tonnageKg: number;
  normalizedTonnageKg?: number;
  bossWeaknessCount?: number;
  weaknessIds?: string[];
  armorState?: ArmorBreakTier;
  comboMult?: number;
  prFlat?: number;
  shadowFlat?: number;
  shadowPct?: number;
  titleFlat?: number;
  consumableMult?: number;
  consumableFlat?: number;
  phaseMult?: number;
  overloadMult?: number;
  readinessBand?: FatigueBand;
  fatigueMult?: number;
  supercompensationMult?: number;
  cappedDamage?: number;
  goldEarned?: number;
  whetstoneConsumed?: boolean;
  shadowBannerConsumed?: boolean;
}

export interface WeeklyGateContract {
  weekKey: string;
  kind: "red_gate" | "blue_gate";
  committedWorkouts: number;
  committedZone2Min: number;
  settled?: boolean;
  cleared?: boolean;
  bonusAwarded?: boolean;
}

export interface RedGateKeyState {
  id: string;
  startedAtIso: string;
  targetWeekKey: string;
  setsRequired: number;
  completedWorkouts: number;
  expired?: boolean;
  cleared?: boolean;
}

export interface BreathGuardState {
  active: boolean;
  reason?: string;
  armedDate?: string;
  calmDays?: number;
  source?: "auto" | "manual";
}

export interface StorePurchaseEntry {
  id: string;
  itemId: string;
  name: string;
  category: "theme" | "pass" | "consumable";
  costGold: number;
  purchasedAtIso: string;
}

export interface FoodLogEntry {
  id: string;
  presetId?: string;
  timeIso: string;
  label: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  multiplier: number;
  slot?: MealSlot;
  isAbsRaid?: boolean;
  isSeal?: boolean;
  spot?: string;
  xpAwarded?: number;
  batchId?: string;
}

export interface SavedFoodItem {
  id: string;
  label: string;
  spot?: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  fiberG?: number;
  defaultSlot?: MealSlot;
  createdAtIso: string;
}

export type SessionEffort = "easy" | "solid" | "grinder" | "fatigued";

export interface LoggedSetDetail {
  setNumber: number;
  weightKg: number;
  reps: number;
  restAfterSec?: number;
}

export interface LoggedExerciseDetail {
  key: string;
  name: string;
  muscleGroup: string;
  swapped?: boolean;
  sets: LoggedSetDetail[];
  bestE1rm: number;
  tonnageKg: number;
  allSetsAtCap?: boolean;
}

export interface WorkoutLogSummary {
  id: string;
  timeIso: string;
  split: SplitId;
  arena: ArenaId;
  gateRank: GateRankId;
  setsCompleted: number;
  benchWeightKg?: number;
  benchReps?: number;
  e1rm?: number;
  /** @deprecated Kept optional for backwards compatibility with older IndexedDB saves. */
  verticalGainM?: number;
  xpAwarded: number;
  durationMin?: number;
  totalRestSec?: number;
  avgRestSec?: number | null;
  tonnageKg?: number;
  exercises?: LoggedExerciseDetail[];
  prsHit?: number;
  effort?: SessionEffort;
  notes?: string;
  combatMeta?: WorkoutCombatMeta;
  spotterConfirmed?: boolean;
  orderOverridden?: boolean;
  jointFlags?: JointFlagId[];
  techniqueUsed?: TechniqueId;
}

export type PenaltyQuestChoice =
  | "walk_10m"
  | "recovery_walk_20m"
  | "zone1_squats_5m"
  | "mobility_5m"
  | "pushups_20"
  | "hydration_4l";

export type MovementKind =
  | "steps_10k"
  | "steps_15k"
  | "zone2_jog"
  | "brisk_walk"
  | "pack_incline"
  | "cg_swim"
  | "badminton_1h"
  | "badminton_2h"
  | "sunrise_trek";

export interface MovementLogEntry {
  id: string;
  timeIso: string;
  kind: MovementKind;
  label: string;
  /** @deprecated Kept optional for backwards compatibility with older IndexedDB saves. */
  verticalGainM?: number;
  grantsFlex: boolean;
  xpAwarded: number;
  durationMin?: number;
  dataOrigin?: string;
  isSamsungOrigin?: boolean;
  swimBeforeLiftViolation?: boolean;
}

export type BookStatus = "reading" | "finished" | "paused";

export interface BookItem {
  id: string;
  title: string;
  author?: string;
  currentPage: number;
  totalPages?: number;
  status: BookStatus;
  startedAtIso: string;
  finishedAtIso?: string;
}

export interface ReadingLogEntry {
  id: string;
  timeIso: string;
  bookId: string;
  bookTitle: string;
  fromPage: number;
  toPage: number;
  pagesDelta: number;
  preserveCurrentPage?: boolean;
}

export interface DayRecord {
  date: string;
  foods: FoodLogEntry[];
  workouts: WorkoutLogSummary[];
  movements: MovementLogEntry[];
  readingLogs?: ReadingLogEntry[];
  readingFloorXpAwarded?: boolean;
  dinnerSkipped: boolean;
  omadSealedAtIso?: string;
  flexWindowSealed?: boolean;
  flexSealedAtIso?: string;
  dailyQuestSweepXpAwarded?: boolean;
  dinnerOutMode?: boolean;
  restDay?: boolean;
  restDayXpAwarded?: boolean;
  earlySealXpAwarded: boolean;
  survivalFloorCleared: boolean;
  survivalFloorTrack?: FiveMinFloorTrackId;
  intakeConfidence?: IntakeConfidence;
  gluttonyRaidAwarded: boolean;
  activeFlexKcal: number;
  scaleWeightKg: number | null;
  bodyFatPct: number | null;
  bodyWaterPct: number | null;
  waistCm?: number | null;
  sleepHours?: number | null;
  swimSportMin?: number;
  waterLiters?: number;
  waterDone?: boolean;
  electrolytesDone?: boolean;
  creatineDone?: boolean;
  ritualXpAwarded?: {
    water?: boolean;
    electrolytes?: boolean;
    creatine?: boolean;
  };
  samsungSteps: number;
  hcStepsLive?: boolean;
  pendingStepReset?: boolean;
  steps10kAwarded: boolean;
  steps15kAwarded: boolean;
  penaltyQuestCleared?: boolean;
  penaltyQuestChoice?: PenaltyQuestChoice;
  xpLedger?: DayXpLedger;
  hcBaseSteps?: number;
  dayRevision?: number;
  restingHrBpm?: number | null;
  sleepUnionHours?: number | null;
  napMinutes?: number;
  caffeineLogs?: CaffeineLogEntry[];
  highSodiumRaidDate?: string;
  manualWeightOverride?: number | null;
  scaleWeightXpAwarded?: boolean;
  swimBeforeLiftViolation?: boolean;
  independentSurvivalFloor?: boolean;
  readingFocusPrimed?: boolean;
  ironTrialSurgesClaimed?: string[];
  nightBridgeUsed?: boolean;
  urgeSurfsCompleted?: number;
  amnestyTagged?: boolean;
  impedanceOhm?: number | null;
  dailyQuestSweepGold?: number;
}

export interface BenchBest {
  weightKg: number;
  reps: number;
  e1rm: number;
  updatedAt?: string;
  spotterConfirmed?: boolean;
}

export interface ExerciseProgress {
  exerciseId: string;
  lastWeightKg: number;
  lastReps: number;
  allSetsAtCap?: boolean;
  bestWeightKg: number;
  bestReps: number;
  bestRepsAtZeroKg?: number;
  bestE1rm: number;
  bestTechnique?: TechniqueId;
  spotterConfirmed?: boolean;
  lastDate: string;
  sessionsCount: number;
}

export interface ActiveSetDraft {
  weightKg: number;
  reps: number;
  done: boolean;
  repsCustomized?: boolean;
}

export interface BonusExerciseDraft {
  id: string;
  name: string;
  muscleGroup: string;
  sets: ActiveSetDraft[];
}

export interface ActiveWorkoutSession {
  date: string;
  split: SplitId;
  arena: ArenaId;
  gateRank: GateRankId;
  completedSets: Record<string, boolean[]>;
  extraSetsByEx?: Record<string, number>;
  bonusExercises?: BonusExerciseDraft[];
  draftLoads?: Record<string, { weightKg: number; reps: number }>;
  setLogs?: Record<string, ActiveSetDraft[]>;
  benchWeight: number;
  benchReps: number;
  startedAtMs?: number;
  pausedAtMs?: number | null;
  totalPausedMs?: number;
  lastSetAtMs: number | null;
  activeRestTargetSec?: number | null;
  lastExerciseId?: string | null;
  lastSetIdx?: number | null;
  completedWarmupDrillIds?: string[];
  completedWarmupSetKeys?: string[];
  restDurationsSec?: number[];
  restAfterSetSec?: Record<string, Record<number, number>>;
}

export interface MonarchPersistedState {
  epochResetVersion?: string;
  backfilledDec1BbqNation?: boolean;
  backfilledDec2Badminton?: boolean;
  backfilledNov30Dec2History?: boolean;
  shadowStateResetV1?: boolean;
  context: ContextId;
  split: SplitId;
  arena: ArenaId;
  gateRank: GateRankId;
  mesocycleBlock?: MesocycleBlockId;
  lowMana: boolean;
  debloatMode: boolean;
  legacyXp: number;
  legacyWorkouts: number;
  earnedXp: number;
  totalPrs: number;
  weightEma: number;
  rawWeight: number;
  bestWeightEma: number;
  slainBossIds: string[];
  bodyFatPct: number | null;
  bodyWaterPct: number | null;
  latestWaistCm?: number | null;
  kcalTarget: number;
  proteinTargetG: number;
  stepTarget: number;
  coachBanner: string;
  dismissedBannerText?: string;
  ledgerSheetId: string;
  syncToken: string;
  lastSyncedAt: string | null;
  lastHcSyncAt?: string | null;
  lastHcSyncSummary?: string | null;
  lastCloudBackupAt?: string | null;
  lastAutoContextDate: string | null;
  lastSplitResetWeekKey?: string | null;
  pendingSyncDates: string[];
  benchBest: BenchBest;
  exerciseLogs: Record<string, ExerciseProgress>;
  exerciseNotes?: Record<string, string>;
  /** @deprecated Kept optional for backwards compatibility with older IndexedDB saves. */
  kiliMeters?: number;
  /** @deprecated Kept optional for backwards compatibility with older IndexedDB saves. */
  kiliChecklist?: Record<string, boolean>;
  lastDeloadDate: string | null;
  lateNightsSaved: number;
  bestActiveStreak: number;
  bestFastingStreak: number;
  bestCombo: number;
  webhookUrl: string;
  swappedExercises: Record<string, boolean>;
  activeSession: ActiveWorkoutSession | null;
  savedFoods: SavedFoodItem[];
  savedCombos?: SavedMealCombo[];
  lastHebeOrder?: HebeOrderPrefs;
  weeklyMealPlan: Record<WeekdayKey, DayMealPlan>;
  weeklyMealPlanCustomized: boolean;
  mealPlanVersion?: number;
  books: BookItem[];
  activeBookId: string | null;
  readingMinPages: number;
  statAllocations?: Partial<Record<keyof PlayerStats, number>>;
  extractedShadowIds?: string[];
  lastDebriefWeekKey?: string;
  equippedTitleId?: string;
  activeThemeId?: SystemThemeId;
  unlockedThemeIds?: SystemThemeId[];
  goldSpent?: number;
  goldDebt?: number;
  storePurchases?: StorePurchaseEntry[];
  v4LedgerMigrated?: boolean;
  xpCurveMigratedV4?: boolean;
  shadowGrades?: Partial<Record<ShadowId, ShadowGrade>>;
  lastTdeeCheckinDate?: string | null;
  redGateByWeek?: Record<string, WeeklyGateContract>;
  amnestyBlocks?: number;
  lastAmnestyDate?: string | null;
  lastAcknowledgedLevel?: number;
  lastAcknowledgedJob?: string;
  hasUnseenStatusUnlock?: boolean;
  breathGuard?: BreathGuardState;
  audioMuted?: boolean;
  hapticMode?: HapticMode;
  masterVolume?: number;
  consumableWhetstoneCount?: number;
  consumableShadowBannerCount?: number;
  consumableRedGateKeyCount?: number;
  activeRedGateKeyChallenge?: RedGateKeyState | null;
  abyssalCycle?: number;
  abyssalBossHpRemaining?: number;
  syncedDateKeys?: string[];
  pushedRevisionByDate?: Record<string, number>;
  lastStorageError?: string | null;
  ariseQueue?: ArisePayload[];
  days: Record<string, DayRecord>;
}

export interface MonarchActions {
  hasHydrated: boolean;
  lastSyncError: string | null;
  setHasHydrated: (v: boolean) => void;
  applyCleanEpochIfNeeded: () => void;
  applyMigrationsIfNeeded: () => void;
  dismissCoachBanner: () => void;
  setContext: (c: ContextId) => void;
  maybeAutoDetectContext: () => void;
  syncWeeklySplitReset: (now?: Date) => { reset: boolean; weekKey: string };
  setSplit: (s: SplitId) => void;
  setArena: (a: ArenaId) => void;
  setGateRank: (g: GateRankId) => void;
  setMesocycleBlock: (b: MesocycleBlockId) => void;
  toggleLowMana: () => void;
  toggleDebloat: () => void;
  toggleExerciseSwap: (exerciseId: string) => void;
  setExerciseNote: (progKey: string, note: string) => void;
  syncActiveSession: (patch: Partial<ActiveWorkoutSession> & { reset?: boolean }) => void;
  setActiveDraftLoad: (exKey: string, weightKg: number, reps: number) => void;
  setActiveSetLog: (
    exKey: string,
    setIdx: number,
    totalSetsForEx: number,
    weightKg: number,
    reps: number,
    opts?: { exId?: string; cascadeUnchecked?: boolean }
  ) => void;
  adjustActiveExerciseSets: (
    exId: string,
    progKey: string,
    baseSets: number,
    delta: number,
    defaultWeightKg: number,
    defaultReps: number
  ) => void;
  addBonusExercise: (input: {
    name: string;
    muscleGroup: string;
    sets: number;
    weightKg: number;
    reps: number;
  }) => string;
  updateBonusExerciseSet: (
    bonusId: string,
    setIdx: number,
    patch: Partial<ActiveSetDraft>
  ) => { turnedOn: boolean };
  removeBonusExercise: (bonusId: string) => void;
  toggleActiveSet: (meta: {
    split: SplitId;
    arena: ArenaId;
    gateRank: GateRankId;
    exId: string;
    setIdx: number;
    totalSetsForEx: number;
    restSec?: number;
  }) => { turnedOn: boolean };
  toggleWarmupDrill: (drillId: string) => void;
  toggleWarmupSet: (exId: string, warmupId: string, restSec: number) => { turnedOn: boolean };
  toggleActiveSessionPause: () => void;
  startActiveRestTimer: (durationSec: number) => void;
  extendActiveRestTimer: (deltaSec: number) => void;
  clearActiveRestTimer: () => void;
  discardActiveSession: () => void;
  toggleRestDay: () => { isRest: boolean; xpAwarded: number };
  toggleDailyRitual: (kind: "water" | "electrolytes" | "creatine") => {
    done: boolean;
    xpAwarded: number;
  };
  stepWaterLiters: (delta?: number) => {
    waterLiters: number;
    waterDone: boolean;
    xpAwarded: number;
  };
  setManualSleepHours: (hours: number | null, targetDateKey?: string) => void;
  /** @deprecated No-op retained for legacy callers. */
  toggleKiliCheck?: (id: string) => void;
  equipTitle: (titleId: string) => { ok: boolean; reason?: string };
  setSystemTheme: (themeId: SystemThemeId) => { ok: boolean; reason?: string };
  purchaseStoreItem: (itemId: string) => {
    ok: boolean;
    reason?: string;
    goldBalance: number;
  };
  markDeloadWeek: () => void;
  clearSurvivalFloor: (
    track?: FiveMinFloorTrackId
  ) => { xpAwarded: number; alreadyCleared: boolean; track?: FiveMinFloorTrackId };
  clearPenaltyQuest: (choice: PenaltyQuestChoice) => {
    xpAwarded: number;
    alreadyCleared: boolean;
  };
  allocateStatPoint: (stat: keyof PlayerStats) => {
    ok: boolean;
    remaining: number;
  };
  resetStatAllocations: () => void;
  claimShadowExtractions: () => ShadowExtractionItem[];
  upgradeShadowGrade: (shadowId: ShadowId) => {
    ok: boolean;
    grade: ShadowGrade;
    costGold: number;
    reason?: string;
  };
  toggleBreathGuard: (active?: boolean, reason?: string) => void;
  setAudioPrefs: (patch: {
    audioMuted?: boolean;
    hapticMode?: HapticMode;
    masterVolume?: number;
  }) => void;
  completeUrgeSurf: (targetDateKey?: string) => { xpAwarded: number };
  logNightBridge: (targetDateKey?: string) => { xpAwarded: number; goldEarned: number };
  activateAmnestyPause: (targetDateKey?: string) => {
    ok: boolean;
    reason?: string;
    remaining: number;
  };
  startRedGateKeyChallenge: (weekKey?: string) => { ok: boolean; reason?: string };
  setWeeklyGateContract: (input: {
    weekKey?: string;
    kind: "red_gate" | "blue_gate";
    committedWorkouts?: number;
    committedZone2Min?: number;
  }) => void;
  claimIronTrialSurges: (trialIds: string[]) => { xpAwarded: number; newlyClaimed: string[] };
  clearStorageError: () => void;
  enqueueArise: (payload: ArisePayload) => void;
  shiftArise: () => ArisePayload | null;
  dismissAriseById: (id: string) => void;
  clearAriseQueue: () => void;
  markStatusViewed: () => void;
  acknowledgeRankAndJob: (level: number, job: string) => void;
  logCaffeine: (mg: number, source?: string, targetDateKey?: string) => void;
  dismissWeeklyDebrief: (weekKey: string) => void;
  completeGateWorkout: (input: {
    split: SplitId;
    arena: ArenaId;
    gateRank: GateRankId;
    setsCompleted: number;
    benchWeightKg?: number;
    benchReps?: number;
    spotterConfirmed?: boolean;
    orderOverridden?: boolean;
    jointFlags?: JointFlagId[];
    techniqueUsed?: TechniqueId;
    useWhetstone?: boolean;
    useShadowBanner?: boolean;
    effort?: SessionEffort;
    loggedExercises?: Array<{
      key: string;
      weightKg: number;
      reps: number;
      isBench?: boolean;
      allSetsAtCap?: boolean;
    }>;
    /** @deprecated Kept optional for backwards compatibility. */
    verticalGainM?: number;
    durationMin?: number;
    totalRestSec?: number;
    avgRestSec?: number | null;
    tonnageKg?: number;
    exerciseDetails?: LoggedExerciseDetail[];
  }) => {
    workoutId: string;
    dateKey: string;
    xpAwarded: number;
    isPr: boolean;
    prsHit: number;
    newE1rm?: number;
    nextSplit: SplitId;
    /** @deprecated Kept optional for backwards compatibility with older IndexedDB saves. */
    verticalGainM?: number;
    durationMin: number;
    totalRestSec: number;
    avgRestSec: number | null;
    bossDamageDealt: number;
  };
  removeWorkoutEntry: (dateKey: string, workoutId: string) => void;
  setWorkoutEffort: (
    dateKey: string,
    workoutId: string,
    effort: SessionEffort,
    notes?: string
  ) => void;
  logQuickMovement: (
    kind: MovementKind,
    targetDateKey?: string
  ) => { xpAwarded: number; bossDamageDealt: number; verticalGainM?: number };
  removeMovementEntry: (dateKey: string, entryId: string) => void;
  logFoodPreset: (
    presetId: string,
    multiplier?: number,
    slot?: MealSlot,
    targetDateKey?: string
  ) => {
    xpAwarded: number;
    isAbsRaid: boolean;
    label: string;
  };
  logCustomFood: (
    label: string,
    kcal: number,
    proteinG: number,
    slot?: MealSlot,
    targetDateKey?: string,
    macros?: { carbsG?: number; fatG?: number; fiberG?: number }
  ) => { xpAwarded: number };
  logFoodBatch: (
    items: Array<{
      presetId?: string;
      savedFoodId?: string;
      label: string;
      kcal: number;
      proteinG: number;
      carbsG?: number;
      fatG?: number;
      fiberG?: number;
      multiplier: number;
      slot?: MealSlot;
      spot?: string;
      isAbsRaid?: boolean;
      isSeal?: boolean;
    }>,
    slot?: MealSlot,
    targetDateKey?: string
  ) => {
    xpAwarded: number;
    count: number;
    totalKcal: number;
    totalProteinG: number;
    hasAbsRaid: boolean;
  };
  repeatYesterdayMeals: (targetDateKey?: string) => {
    xpAwarded: number;
    count: number;
    totalKcal: number;
    totalProteinG: number;
  };
  updateFoodEntryMultiplier: (
    dateKey: string,
    entryId: string,
    nextMultiplier: number
  ) => void;
  saveCustomFood: (item: {
    label: string;
    spot?: string;
    kcal: number;
    proteinG: number;
    carbsG?: number;
    fatG?: number;
    fiberG?: number;
    defaultSlot?: MealSlot;
  }) => SavedFoodItem;
  deleteSavedFood: (id: string) => void;
  saveMealCombo: (label: string, entries: FoodLogEntry[]) => SavedMealCombo | null;
  deleteMealCombo: (comboId: string) => void;
  logMealCombo: (
    comboId: string,
    slot?: MealSlot,
    targetDateKey?: string
  ) => { count: number; xpAwarded: number };
  setDayIntakeConfidence: (dateKey: string, status: IntakeConfidence) => void;
  setLastHebeOrder: (prefs: HebeOrderPrefs) => void;
  setTodayDinnerOutMode: (enabled: boolean, targetDateKey?: string) => void;
  updateWeeklyPlanDay: (day: WeekdayKey, patch: Partial<DayMealPlan>) => void;
  resetWeeklyMealPlan: () => void;
  addBook: (input: {
    title: string;
    author?: string;
    currentPage?: number;
    totalPages?: number;
  }) => BookItem;
  setActiveBook: (bookId: string) => void;
  updateBookMeta: (
    bookId: string,
    patch: { title?: string; author?: string; totalPages?: number; status?: BookStatus }
  ) => void;
  deleteBook: (bookId: string) => void;
  logBookPage: (
    bookId: string,
    newPage: number,
    targetDateKey?: string,
    opts?: { preserveCurrentPage?: boolean }
  ) => {
    pagesDelta: number;
    todayPages: number;
    floorJustCleared: boolean;
    xpAwarded: number;
    finishedBook: boolean;
  };
  logBookPagesDelta: (
    bookId: string,
    deltaPages: number,
    targetDateKey?: string,
    opts?: { preserveCurrentPage?: boolean }
  ) => {
    pagesDelta: number;
    todayPages: number;
    floorJustCleared: boolean;
    xpAwarded: number;
    finishedBook: boolean;
  };
  removeReadingEntry: (dateKey: string, entryId: string) => void;
  removeFoodEntry: (dateKey: string, entryId: string) => void;
  lockDinnerSkip: () => { xpAwarded: number; alreadyLocked: boolean };
  lockFuelWindow: (targetDateKey?: string) => {
    xpAwarded: number;
    alreadyLocked: boolean;
    mode: "omad" | "flex";
  };
  unsealOmad: (targetDateKey?: string) => void;
  unlockDinnerSkip: (targetDateKey?: string) => void;
  claimDailyQuestSweep: () => { xpAwarded: number; alreadyClaimed: boolean };
  logScaleWeight: (
    kg: number,
    bodyFatPct?: number | null,
    bodyWaterPct?: number | null,
    targetDateKey?: string,
    opts?: { manualOverride?: boolean | number | null; impedanceOhm?: number | null }
  ) => { ema: number; raw: number; xpAwarded?: number };
  removeScaleWeight: (targetDateKey?: string) => void;
  logWaistCm: (
    cm: number | null,
    targetDateKey?: string
  ) => { ok: boolean; waistCm: number | null; latestWaistCm: number | null };
  setSamsungSteps: (
    steps: number,
    allowLower?: boolean
  ) => { xpAwarded: number; verticalGainM?: number };
  setWebhookUrl: (url: string) => void;
  setLedgerSheetId: (id: string) => void;
  setSyncToken: (token: string) => void;
  setTargets: (patch: {
    kcalTarget?: number;
    proteinTargetG?: number;
    stepTarget?: number;
    readingMinPages?: number;
  }) => void;
  syncWithLedger: () => Promise<{ ok: boolean; message: string }>;
  applyHealthConnectSync: (payload: NativeHealthConnectPayload) => {
    ok: boolean;
    daysUpdated: number;
    sportsAdded: number;
    message: string;
  };
  backupSnapshotToLedger: () => Promise<{ ok: boolean; message: string }>;
  restoreSnapshotFromLedger: () => Promise<{ ok: boolean; message: string }>;
  exportJson: () => string;
  importJson: (raw: string) => { ok: boolean; error?: string };
}

export type MonarchStore = MonarchPersistedState & MonarchActions;

export interface WeeklyTrainingSummary {
  completedThisWeek: Partial<Record<SplitId, number>>;
  coreDoneCount: number;
  weeklyMinTarget: number;
  bonusDoneCount: number;
  totalSessionsThisWeek: number;
  nextCoreSplit: SplitId;
}

export type DailyQuestId = "gate" | "protein" | "omad" | "reading" | "steps";

export interface DailyQuestItem {
  id: DailyQuestId;
  label: string;
  progress: string;
  done: boolean;
}

export interface DailyQuestStatus {
  items: DailyQuestItem[];
  completedCount: number;
  totalCount: number;
  allDone: boolean;
}

export interface FrequentFoodItem {
  key: string;
  presetId?: string;
  label: string;
  spot?: string;
  kcal: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  count: number;
}

export interface AmbientShadowDirective {
  soldier: "Tusk" | "Greed" | "Beru" | "Igris" | "Vulcan" | "Iron";
  color: string;
  title: string;
  message: string;
  actionLabel?: string;
  actionKind?:
    | "seal_whey"
    | "lock_skip"
    | "floor_5m"
    | "debloat_food"
    | "recovery_gate"
    | "night_bridge";
}

export interface PenaltyQuestStatus {
  active: boolean;
  clearedToday: boolean;
  missedDateKey: string | null;
  amnestyPaused?: boolean;
}

export type ShadowExtractionId = "iron" | "greed" | "kaisel" | "vulcan" | "bellion";

export interface ShadowExtractionRule {
  id: ShadowExtractionId;
  name: string;
  title: string;
  reason: string;
}

export interface ShadowExtractionItem {
  id: string;
  name: string;
  title: string;
  reason: string;
}

export interface ShadowExtractionStatus {
  extractedIds: string[];
  newlyUnlocked: ShadowExtractionItem[];
}

export interface StatSourceItem {
  label: string;
  value: number;
}

export interface StatSourceBreakdown {
  total: number;
  sources: StatSourceItem[];
}

export interface MonarchStatBreakdown {
  totals: PlayerStats;
  normalizedTotals: PlayerStats;
  breakdown: Record<keyof PlayerStats, StatSourceBreakdown>;
}

export interface StreakSummary {
  activeStreak: number;
  fastingStreak: number;
  comboDay: number;
  comboMultiplier: number;
  phoenixUsedThisWeek: boolean;
  /** @deprecated Alias kept for Wave A -> B UI compatibility. */
  igrisShieldedThisWeek: boolean;
}

export interface WeeklyDebriefSummary {
  weekKey: string;
  weekStart: string;
  weekEnd: string;
  coreGatesCleared: number;
  totalWorkouts: number;
  totalTonnageKg: number;
  prevWeekTonnageKg: number;
  tonnageDeltaKg: number;
  prsThisWeek: number;
  weightEmaKg: number;
  weightDelta7dKg: number;
  avgKcal7d: number | null;
  avgProtein7d: number | null;
  omadSeals7d: number;
  swiggySavedRs: number;
  zone2Min7d: number;
  zone2TargetMin: number;
  readingPages7d: number;
  shouldPromptBanner: boolean;
}
