export type ContextId = "cg_home" | "hsr_office" | "raid_social" | "travel";
export type ArenaId = "cg_gym" | "home_zero" | "nomad_hotel";
export type SplitId =
  | "upper_a"
  | "lower_a"
  | "upper_b"
  | "lower_b"
  | "ul_combo_a"
  | "ul_combo_b"
  | "full_body_plus"
  | "cardio_pool";
export type GateRankId = "regular" | "express_2x" | "low_mana_rir2";
export type MesocycleBlockId = "block_1" | "block_2";

export const MESOCYCLE_BLOCKS: {
  id: MesocycleBlockId;
  shortLabel: string;
  label: string;
  focus: string;
}[] = [
  {
    id: "block_1",
    shortLabel: "Block 1",
    label: "Block 1 · Strength & Squat Foundation",
    focus: "Weeks 1-6: Bench 5-8, Goblet/Sumo Squats, BB Hip Thrust, BB RDL, DB OHP & DB Fly",
  },
  {
    id: "block_2",
    shortLabel: "Block 2",
    label: "Block 2 · Hypertrophy Angles & Unilateral",
    focus: "Weeks 7-12: Flat Bench, BB Row, Bulgarian Split Squats, Heavy Hip Thrust, Seated DB OHP, Preacher & Carries",
  },
];

export const CORE_SPLIT_ORDER: SplitId[] = [
  "upper_a",
  "lower_a",
  "upper_b",
  "lower_b",
];

export interface ContextSpec {
  id: ContextId;
  label: string;
  shortLabel: string;
  sub: string;
  defaultArena: ArenaId;
  avoidNote: string;
}

export const CONTEXTS: Record<ContextId, ContextSpec> = {
  cg_home: {
    id: "cg_home",
    label: "CG / HOME",
    shortLabel: "CG / HOME",
    sub: "Basapura · E-City · 25kg DB Cap",
    defaultArena: "cg_gym",
    avoidNote: "Avoid late-night 22:00-04:00 Swiggy stacks; hit 5 PM Whey+Skyr before closing OMAD.",
  },
  hsr_office: {
    id: "hsr_office",
    label: "HSR OFFICE",
    shortLabel: "HSR",
    sub: "Sec 3 Walk-In · Hebe's & Grill Daddy",
    defaultArena: "cg_gym",
    avoidNote: "Hebe's Salsa Egg is only ~19g P - stack side chicken/shrimps or lock 5 PM Whey+Skyr.",
  },
  raid_social: {
    id: "raid_social",
    label: "RAID / OUT",
    shortLabel: "RAID",
    sub: "AB's Weekly OMAD · Sun Badminton · Social",
    defaultArena: "cg_gym",
    avoidNote: "At AB's skip Cajun potatoes & cold-stone ice cream. Pre-load curd+whey before Taprooms.",
  },
  travel: {
    id: "travel",
    label: "TRAVEL",
    shortLabel: "NOMAD",
    sub: "Hotel Room · Wedding · De-Bloat",
    defaultArena: "nomad_hotel",
    avoidNote: "Shoes ON for cardio (zero Crocs/barefoot); semi-fast protein before wedding feasts.",
  },
};

export const CONTEXT_LIST: ContextSpec[] = [
  CONTEXTS.cg_home,
  CONTEXTS.hsr_office,
  CONTEXTS.raid_social,
  CONTEXTS.travel,
];

export function autoDetectContext(now: Date = new Date()): ContextId {
  const day = now.getDay(); // 0 = Sun
  const mins = now.getHours() * 60 + now.getMinutes();
  if (day === 0 && mins >= 360 && mins <= 690) {
    return "raid_social"; // Sunday 06:00-11:30 Badminton crew window
  }
  if (day >= 1 && day <= 5 && mins >= 630 && mins <= 990) {
    return "hsr_office"; // Mon-Fri 10:30-16:30 HSR office lunch window
  }
  return "cg_home";
}

export type EquipmentType =
  | "barbell_20kg"
  | "dumbbell_pair"
  | "dumbbell_single"
  | "cable_2to1"
  | "cable_1to1"
  | "machine"
  | "bw_only"
  | "bw_weighted";

export type MuscleBucket =
  | "chest"
  | "back"
  | "quads"
  | "hamstrings"
  | "glutes"
  | "side_delts"
  | "rear_delts"
  | "biceps"
  | "triceps"
  | "core_calves";

export type CatalogJointFlagId =
  | "shoulder_pinch"
  | "elbow_ache"
  | "lower_back_tight"
  | "knee_ache";

export interface ProgressionProfile {
  repRange: [number, number];
  targetSets: number;
  equipmentType: EquipmentType;
  arenaMaxKg: number | null;
  stepKg: number;
  isPrimaryCompound: boolean;
  highFailureRisk: boolean;
}

export interface ExerciseSwap {
  name: string;
  sets: number;
  reps: string;
  load: string;
  cue?: string;
  trackLoad?: boolean;
  defaultWeightKg?: number;
  stepKg?: number;
  bodyweightOnly?: boolean;
  isBarbellCompound?: boolean;
  equipmentType?: EquipmentType;
  guardBadge?: string;
}

export interface ExerciseSpec {
  id: string;
  progressKey?: string;
  name: string;
  muscleGroup: string;
  sets: number;
  reps: string;
  load: string;
  restSec: number;
  cue?: string;
  pairHint?: string;
  trackBench?: boolean;
  trackLoad?: boolean;
  bodyweightOnly?: boolean;
  isBarbellCompound?: boolean;
  isPrimaryAnchor?: boolean;
  defaultWeightKg?: number;
  stepKg?: number;
  maxRepsRegular?: number;
  maxRepsLowTime?: number;
  timeBased?: boolean;
  blockSection?: "upper" | "lower";
  guardBadge?: string;
  equipmentType?: EquipmentType;
  arenaMaxKg?: number | null;
  highFailureRisk?: boolean;
  isPrimaryCompound?: boolean;
  patternGroup?: string;
  muscleCredits?: Partial<Record<MuscleBucket, number>>;
  jointRiskFlags?: CatalogJointFlagId[];
  progression?: ProgressionProfile;
  prereqGuard?: {
    requiresAnyKeys?: string[];
    warnsIfBeforeKeys?: string[];
    message: string;
  };
  swap: ExerciseSwap;
}

export function resolveExerciseProgressKey(ex: ExerciseSpec, isSwapped: boolean): string {
  return isSwapped ? `swap_${ex.id}` : (ex.progressKey ?? ex.id);
}

export interface ArenaInfo {
  id: ArenaId;
  label: string;
  shortLabel: string;
  rule: string;
}

export const ARENAS: ArenaInfo[] = [
  {
    id: "cg_gym",
    label: "CG Club Gym",
    shortLabel: "CG GYM",
    rule: "25 kg max DBs · Single 2:1 Cable · Flat Bench · NO Squat Rack / Pec Deck / Dual Cable / 30+ kg DBs / Dip Tower",
  },
  {
    id: "home_zero",
    label: "Home 0-Gear",
    shortLabel: "HOME",
    rule: "Countertop Deficit Push · Knotted Door-Sheet Rows · Wall-Sit Occlusion",
  },
  {
    id: "nomad_hotel",
    label: "Hotel / Travel",
    shortLabel: "HOTEL",
    rule: "30m real rest clock · Shoes ON (no Crocs) · Bed-Edge Single-Leg Bridges",
  },
];

export const SPLITS: {
  id: SplitId;
  label: string;
  shortLabel: string;
  tier: "core" | "combo" | "bonus";
  focus: string;
}[] = [
  { id: "upper_a", label: "UPPER A", shortLabel: "U-A", tier: "core", focus: "Bench 3x Anchor · Row · Incline DB · Lat PD · Delts · Arms" },
  { id: "lower_a", label: "LOWER A", shortLabel: "L-A", tier: "core", focus: "Leg Ext · Leg Press · BB RDL (6-10) · Calves · Core" },
  { id: "upper_b", label: "UPPER B", shortLabel: "U-B", tier: "core", focus: "Seated OHP · Close PD · DB Fly · DB Row · Face Pull · Arms" },
  { id: "lower_b", label: "LOWER B", shortLabel: "L-B", tier: "core", focus: "Ham Curl · BB Hip Thrust · Goblet Squat · Step-Up · Core" },
  { id: "ul_combo_a", label: "WEEKEND U+L A", shortLabel: "U+L A", tier: "combo", focus: "Curated 7-Lift Heavy (Upper A + Squats · 60-75m)" },
  { id: "ul_combo_b", label: "WEEKEND U+L B", shortLabel: "U+L B", tier: "combo", focus: "Curated 7-Lift Heavy (Upper B + Hinge/Thrust · 60-75m)" },
  { id: "full_body_plus", label: "DAY 5 · FB+", shortLabel: "FB+", tier: "bonus", focus: "Bench Vol · Arms · Delts · Carries" },
  { id: "cardio_pool", label: "DAY 6 · JOG/POOL", shortLabel: "CARDIO", tier: "bonus", focus: "Zone-2 Jog · Incline · CG Pool" },
];

export const GATE_RANKS: {
  id: GateRankId;
  tag: string;
  label: string;
  duration: string;
  baseXp: number;
}[] = [
  {
    id: "regular",
    tag: "STANDARD",
    label: "2x · Bench 3x",
    duration: "2 hard sets (RIR 1-2) · Bench 3x",
    baseXp: 100,
  },
  {
    id: "express_2x",
    tag: "EXPRESS",
    label: "20m · 3-4 Lifts",
    duration: "First 3-4 core lifts · 2 hard sets",
    baseXp: 90,
  },
  {
    id: "low_mana_rir2",
    tag: "LOW MANA",
    label: "2x · RIR 2-3",
    duration: "Recovery guard · ~85-90% load · 0 failure",
    baseXp: 85,
  },
];

export interface FiveMinFloorMove {
  id: string;
  name: string;
  target: string;
  cue: string;
}

export interface FiveMinFloorTrackSpec {
  id: "bw_circuit" | "mobility_5m" | "walk_5m";
  label: string;
  shortLabel: string;
  subtitle: string;
  durationMin: number;
  restFriendly: boolean;
  moves: FiveMinFloorMove[];
}

export const FIVE_MIN_FLOOR_TRACKS: FiveMinFloorTrackSpec[] = [
  {
    id: "bw_circuit",
    label: "Home Bodyweight Circuit",
    shortLabel: "5m Circuit",
    subtitle: "2 crisp rounds anywhere (zero gym commute, 113 kg joint-safe)",
    durationMin: 5,
    restFriendly: false,
    moves: [
      {
        id: "f5_pushups",
        name: "Incline / Countertop or Floor Push-Ups",
        target: "2 x 8-12",
        cue: "Hands on counter/sofa if wrists/shoulders feel tight; 2s smooth lower",
      },
      {
        id: "f5_squats",
        name: "Bodyweight Box / Chair Squat",
        target: "2 x 10-12",
        cue: "Light tap on chair/bed, tall chest, knees track toes (no jumping)",
      },
      {
        id: "f5_bridges",
        name: "Floor Glute Bridge (2s Squeeze)",
        target: "2 x 12",
        cue: "Drive through heels, tuck ribs down, zero lower-back arch",
      },
      {
        id: "f5_core",
        name: "Dead Bug or Wall Scapular Slides",
        target: "2 x 8/side",
        cue: "Low back flat against floor/wall; nasal exhale on every rep",
      },
    ],
  },
  {
    id: "mobility_5m",
    label: "Sore-Body Mobility & Recovery",
    shortLabel: "5m Mobility",
    subtitle: "DOMS flush + Rest Day safe (keeps Rest Day active)",
    durationMin: 5,
    restFriendly: true,
    moves: [
      {
        id: "m5_breath",
        name: "Nasal Down-Regulation Breathing",
        target: "60s (4s in / 6s out)",
        cue: "Slow nasal inhale, long relaxed exhale to drop nervous-system tension",
      },
      {
        id: "m5_9090",
        name: "90/90 Hip Switches",
        target: "6 / side",
        cue: "Controlled internal + external hip rotation without forcing range",
      },
      {
        id: "m5_ankles",
        name: "Wall Knee-Over-Toe Ankle Rocks",
        target: "10 / side",
        cue: "Heel flat on floor; loosens stiff calves and ankles for walking",
      },
      {
        id: "m5_thoracic",
        name: "Cat-Camel + Thoracic Open Book",
        target: "6 / side",
        cue: "Unloads desk posture and mid-back stiffness smoothly",
      },
      {
        id: "m5_bridges",
        name: "Easy Blood-Flow Glute Bridges",
        target: "10 easy reps",
        cue: "Light pump to clear leg soreness without adding muscle damage",
      },
    ],
  },
  {
    id: "walk_5m",
    label: "5-10m Decompression Walk",
    shortLabel: "5-10m Walk",
    subtitle: "Corridor/campus walk to flush DOMS and wake up daily steps",
    durationMin: 7,
    restFriendly: true,
    moves: [
      {
        id: "w5_walk",
        name: "Easy Nasal-Pace Walk",
        target: "5-10 min (~600-1,000 steps)",
        cue: "Relaxed arm swing, shoes ON, zero sprint effort",
      },
      {
        id: "w5_stretch",
        name: "Calf + Hip Flexor Stretch",
        target: "30s / side",
        cue: "Gentle standing stretch once back inside",
      },
    ],
  },
];

const WORKOUT_MATRIX: Record<
  ArenaId,
  Record<SplitId, ExerciseSpec[]>
> = {
  cg_gym: {
    upper_a: [
      {
        id: "cg_bench",
        progressKey: "cg_bench_heavy",
        name: "Flat Barbell Bench Press (Strength)",
        muscleGroup: "Chest",
        sets: 3,
        reps: "5-8",
        load: "55-80 kg",
        restSec: 180,
        trackBench: true,
        trackLoad: true,
        isBarbellCompound: true,
        isPrimaryAnchor: true,
        defaultWeightKg: 55,
        stepKg: 5,
        maxRepsRegular: 8,
        maxRepsLowTime: 10,
        cue: "100 kg wave: 55-65kg x 8 -> 70-80kg x 5 -> 85-90kg x 3 -> 100kg x 1 (mandatory spotter). Empty bar warm-up only.",
        swap: {
          name: "Flat DB Press",
          sets: 2,
          reps: "8-12",
          load: "20-25 kg",
          trackLoad: true,
          defaultWeightKg: 22.5,
          stepKg: 2.5,
          cue: "Use when Flat Bench is busy; slow 3s eccentric",
        },
      },
      {
        id: "cg_cable_row",
        name: "Seated Cable Row (Neutral, Straps)",
        muscleGroup: "Mid-Back",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Chest tall, straps on; 2 hard sets (RIR 1-2) skips chest-pad diaphragm crush",
        pairHint: "Long-rest pair: optional between Bench breaks",
        swap: {
          name: "Bench-Braced 1-Arm DB Row",
          sets: 2,
          reps: "8-12/arm",
          load: "17.5-25 kg",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 2.5,
          cue: "Straps on; wide rear-foot stance",
        },
      },
      {
        id: "cg_inc_db",
        name: "Incline DB Press (30 deg)",
        muscleGroup: "Upper Chest",
        sets: 2,
        reps: "8-12",
        load: "17.5-25 kg",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Full pec stretch; 2 hard sets climbing toward CG 25 kg DB cap",
        swap: {
          name: "Deep Deficit Push-Ups (Hands on DBs)",
          sets: 2,
          reps: "10-15",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          defaultWeightKg: 0,
          cue: "Slow 3s descent + 1s deep stretch; great past 25 kg DB cap",
        },
      },
      {
        id: "cg_lat_pd_wide",
        name: "Lat Pulldown (Wide/Med, Straps)",
        muscleGroup: "Lats",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 48,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Thumbless grip + straps; drive elbows down toward pockets",
        pairHint: "Long-rest pair: optional between Incline DB breaks",
        swap: {
          name: "1-Arm Cable Lat Pulldown",
          sets: 2,
          reps: "10-12/arm",
          load: "24 kg stack (12 eff)",
          trackLoad: true,
          defaultWeightKg: 24,
          stepKg: 6,
          cue: "Free range if main stack busy",
        },
      },
      {
        id: "cg_lat_cable",
        name: "Cable Lateral Raise (2:1)",
        muscleGroup: "Side Delts",
        sets: 2,
        reps: "10-14/arm",
        load: "12 kg stack (~6 kg eff)",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12,
        stepKg: 6,
        maxRepsRegular: 14,
        cue: "Constant bottom tension; 2 focused sets near RIR 1",
        swap: {
          name: "DB Lateral Raise",
          sets: 2,
          reps: "10-14",
          load: "7.5-10 kg",
          trackLoad: true,
          defaultWeightKg: 7.5,
          stepKg: 2.5,
          cue: "Control 2s descent",
        },
      },
      {
        id: "cg_inc_curl",
        name: "Incline DB Curl (45-60 deg)",
        muscleGroup: "Biceps",
        sets: 2,
        reps: "10-12",
        load: "7.5-12.5 kg",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 7.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Bench at 45-60 deg (NEVER 30 deg) to guard front shoulder tendon",
        pairHint: "Antagonist pair: alternate with Bench Dips",
        swap: {
          name: "Preacher EZ-Bar Curl",
          sets: 2,
          reps: "10-12",
          load: "Small EZ + plates",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 5,
          cue: "Strict bottom stretch, zero shoulder swing",
        },
      },
      {
        id: "cg_bench_dips",
        progressKey: "cg_bench_dips",
        name: "Controlled Bench Dips (BW / Plate in Lap)",
        muscleGroup: "Triceps + Lower Chest",
        sets: 2,
        reps: "10-12",
        load: "BW / +5-15 kg plate",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 0,
        stepKg: 5,
        maxRepsRegular: 12,
        cue: "Hands shoulder-width on bench, torso upright, stop cleanly at 90 deg elbows; place 5-15 kg plate in lap once hitting 12",
        pairHint: "Antagonist pair: alternate with Incline DB Curl",
        swap: {
          name: "Cable Rope Pushdown (2:1)",
          sets: 2,
          reps: "10-12",
          load: "24-36 kg stack",
          trackLoad: true,
          defaultWeightKg: 24,
          stepKg: 6,
          cue: "Full stretch past 90 deg if shoulders feel tight",
        },
      },
    ],
    lower_a: [
      {
        id: "cg_leg_ext",
        name: "Leg Extension (First! Knee Prime)",
        muscleGroup: "Quads",
        sets: 2,
        reps: "10-12",
        load: "36-54 kg stack",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "1-2 light warm-up sets (30 kg) first, then 2 hard sets at RIR 1-2 (no 15-rep burnouts)",
        swap: {
          name: "Wall Sit Occlusion",
          sets: 2,
          reps: "45s",
          load: "Bodyweight",
          bodyweightOnly: true,
          cue: "Hands near knees OK at 112-115 kg",
        },
      },
      {
        id: "cg_leg_press",
        name: "Controlled Leg Press",
        muscleGroup: "Quads + Glutes",
        sets: 2,
        reps: "8-10",
        load: "84-132 kg stack",
        restSec: 120,
        trackLoad: true,
        defaultWeightKg: 96,
        stepKg: 6,
        maxRepsRegular: 10,
        cue: "Primary quad load (walk-safe 2x8-10, NEVER stack Goblet Squat same day)",
        swap: {
          name: "Heels-Elevated Goblet Squat",
          sets: 2,
          reps: "8-12",
          load: "20-25 kg DB",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 2.5,
          cue: "Heels on 2.5 kg plates, 2s descent; swap if Leg Press is busy",
        },
      },
      {
        id: "cg_bb_rdl",
        name: "Barbell RDL (Straps On)",
        muscleGroup: "Hamstrings",
        sets: 2,
        reps: "6-10",
        load: "55-80 kg",
        restSec: 120,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 60,
        stepKg: 5,
        maxRepsRegular: 10,
        maxRepsLowTime: 10,
        cue: "Straps on. Hard cap at 10 reps (add weight instead of 15-rep eccentric DOMS marathons). RIR 1-2.",
        swap: {
          name: "Lying DB Hamstring Curl",
          sets: 2,
          reps: "10-12",
          load: "12.5-17.5 kg DB",
          trackLoad: true,
          defaultWeightKg: 12.5,
          stepKg: 2.5,
          cue: "Clamp DB cleanly between feet on bench; slow 3s lower",
        },
      },
      {
        id: "cg_calf_raise",
        name: "Standing / Leg-Press Calf Raise",
        muscleGroup: "Calves",
        sets: 2,
        reps: "10-14",
        load: "36-60 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 14,
        cue: "2s pause in deep bottom stretch for ankle resilience",
        swap: {
          name: "Single-Leg BW Calf Raise",
          sets: 2,
          reps: "12-15/leg",
          load: "Bodyweight",
          bodyweightOnly: true,
          cue: "Full heel drop off step edge",
        },
      },
      {
        id: "cg_cable_crunch",
        name: "Kneeling Cable Crunch",
        muscleGroup: "Core",
        sets: 2,
        reps: "10-12",
        load: "24-42 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 30,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Flex ribs to pelvis (zero hip swinging); skip twists if cramping",
        pairHint: "Long-rest pair: optional between Calf breaks",
        swap: {
          name: "90-deg Slow Leg Raise",
          sets: 2,
          reps: "10-12",
          load: "Bodyweight",
          bodyweightOnly: true,
          cue: "Press lower back flat into pad",
        },
      },
    ],
    upper_b: [
      {
        id: "cg_ohp",
        name: "Seated DB OHP (75-80 deg)",
        muscleGroup: "Shoulders",
        sets: 2,
        reps: "8-10",
        load: "15-22.5 kg",
        restSec: 120,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 10,
        cue: "Seated stops lower-back wobble; always BEFORE free-weight rows",
        swap: {
          name: "Half-Kneeling Cable Press",
          sets: 2,
          reps: "10-12/arm",
          load: "18 kg stack (9 kg eff)",
          trackLoad: true,
          defaultWeightKg: 18,
          stepKg: 6,
          cue: "Smooth ribcage stack",
        },
      },
      {
        id: "cg_lat_pd_close",
        name: "Close-Grip Neutral Lat Pulldown (Straps)",
        muscleGroup: "Lats + Biceps",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "V-bar + straps; stretch lats full at top without swinging torso",
        pairHint: "Long-rest pair: optional between OHP breaks",
        swap: {
          name: "1-Arm Cable Lat Pulldown",
          sets: 2,
          reps: "10-12/arm",
          load: "24 kg stack",
          trackLoad: true,
          defaultWeightKg: 24,
          stepKg: 6,
          cue: "Controlled squeeze",
        },
      },
      {
        id: "cg_db_fly",
        progressKey: "cg_db_fly",
        name: "Flat / Low-Incline DB Fly (15-30 deg)",
        muscleGroup: "Chest Iso",
        sets: 2,
        reps: "10-12",
        load: "10-17.5 kg DBs",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        guardBadge: "SOFT ELBOWS · Stop stretch at torso",
        cue: "Bilateral DB fly (single-pulley gym); soft 20-30 deg elbows, stop stretch at torso level & stop 10-15 cm short of touching at top",
        swap: {
          name: "Incline DB Press (30 deg)",
          sets: 2,
          reps: "8-12",
          load: "17.5-25 kg",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 2.5,
          cue: "Press fallback if shoulders prefer neutral pressing",
        },
      },
      {
        id: "cg_db_row",
        name: "Bench-Braced 1-Arm DB Row (Straps)",
        muscleGroup: "Mid/Upper Back",
        sets: 2,
        reps: "8-12/arm",
        load: "17.5-25 kg",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "CG max DB = 25 kg; progress w/ 2s squeeze or Barbell Row swap",
        pairHint: "Long-rest pair: optional between DB Fly breaks",
        swap: {
          name: "Barbell Bent-Over Row",
          sets: 2,
          reps: "8-12",
          load: "45-65 kg",
          trackLoad: true,
          isBarbellCompound: true,
          defaultWeightKg: 50,
          stepKg: 5,
          cue: "Breaks 25 kg DB ceiling cleanly",
        },
      },
      {
        id: "cg_face_pull",
        name: "Rope Face Pull (Posture)",
        muscleGroup: "Rear Delts",
        sets: 2,
        reps: "12-15",
        load: "18-30 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 18,
        stepKg: 6,
        maxRepsRegular: 15,
        cue: "Pull rope to forehead, elbows high; shoulder-health anchor",
        swap: {
          name: "Cable Lateral Raise (2:1)",
          sets: 2,
          reps: "12-15/arm",
          load: "12 kg stack",
          trackLoad: true,
          defaultWeightKg: 12,
          stepKg: 6,
          cue: "Side-delt touch if rear delts feel plenty from rows",
        },
      },
      {
        id: "cg_oh_cable_tri",
        name: "Overhead Cable Rope Extension (2:1)",
        muscleGroup: "Triceps Long Head",
        sets: 2,
        reps: "10-12",
        load: "24-36 kg stack (12-18 eff)",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Overhead stretch hits long head ~40% better than pushdowns alone",
        pairHint: "Antagonist pair: alternate with Cable Rope Hammer Curl",
        swap: {
          name: "Cable Rope Pushdown (2:1)",
          sets: 2,
          reps: "10-12",
          load: "24-36 kg stack",
          trackLoad: true,
          defaultWeightKg: 24,
          stepKg: 6,
          cue: "Full elbow flex past 90 deg",
        },
      },
      {
        id: "cg_hammer_curl_b",
        progressKey: "cg_hammer_curl",
        name: "Cable Rope Hammer Curl (2:1)",
        muscleGroup: "Biceps + Brachialis",
        sets: 2,
        reps: "10-12",
        load: "24-30 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Neutral grip hits brachialis & forearms; 2nd weekly bicep angle",
        pairHint: "Antagonist pair: alternate with Overhead Cable Extension",
        swap: {
          name: "Preacher EZ-Bar Curl",
          sets: 2,
          reps: "10-12",
          load: "17.5-22.5 kg",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 5,
          cue: "Strict bottom stretch, zero torso swing",
        },
      },
    ],
    lower_b: [
      {
        id: "cg_lying_db_curl",
        name: "Lying DB Hamstring Curl",
        muscleGroup: "Hamstrings (Flexion)",
        sets: 2,
        reps: "10-12",
        load: "10-17.5 kg DB",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Warm knees w/ 2 light Leg Ext sets first. Clamp DB cleanly; trains short head RDL misses",
        swap: {
          name: "Barbell RDL (Straps On)",
          sets: 2,
          reps: "6-10",
          load: "55-80 kg",
          trackLoad: true,
          isBarbellCompound: true,
          defaultWeightKg: 60,
          stepKg: 5,
          cue: "Cap at 10 reps",
        },
      },
      {
        id: "cg_bench_hip_thrust",
        name: "Barbell Bench Hip Thrust",
        muscleGroup: "Glutes (Heavy Overload)",
        sets: 2,
        reps: "8-10",
        load: "50-90 kg (Pad/Mat)",
        restSec: 120,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 60,
        stepKg: 5,
        maxRepsRegular: 10,
        maxRepsLowTime: 10,
        cue: "Concentric-dominant glute overload = almost zero lingering DOMS before Sunday Badminton",
        swap: {
          name: "DB Bench Hip Thrust (25 kg / 1-Leg)",
          sets: 2,
          reps: "10-12",
          load: "25 kg DB / 1-Leg",
          trackLoad: true,
          defaultWeightKg: 25,
          stepKg: 2.5,
          cue: "Folded mat under DB or run single-leg if barbell is busy",
        },
      },
      {
        id: "cg_goblet_squat",
        name: "Heels-Elevated Goblet Squat",
        muscleGroup: "Quads + Adductors + Core",
        sets: 2,
        reps: "8-12",
        load: "20-25 kg DB (2s Tempo)",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Heels on 2.5 kg plates, deep upright squat; lives on Lower B so Lower A stays walk-safe",
        swap: {
          name: "Elevated DB Sumo Squat",
          sets: 2,
          reps: "8-12",
          load: "20-25 kg DB",
          trackLoad: true,
          defaultWeightKg: 22.5,
          stepKg: 2.5,
          cue: "Warm hips first; toes 30 deg out",
        },
      },
      {
        id: "cg_stepup",
        name: "Controlled Step-Up (3s Step-Down)",
        muscleGroup: "Quads + Knee Health",
        sets: 2,
        reps: "8-10/leg",
        load: "10-15 kg DBs",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 10,
        stepKg: 2.5,
        maxRepsRegular: 10,
        cue: "NO Reverse Lunges - slow 3s step-down bulletproofs knees for Sunday Badminton",
        swap: {
          name: "Single-Leg Extension",
          sets: 2,
          reps: "10-12/leg",
          load: "18-30 kg stack",
          trackLoad: true,
          defaultWeightKg: 24,
          stepKg: 6,
          cue: "Smooth patellar tracking",
        },
      },
      {
        id: "cg_pallof",
        name: "Cable Pallof Press (Anti-Rotation)",
        muscleGroup: "Core (Bracing)",
        sets: 2,
        reps: "10-12/side",
        load: "12-24 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 18,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Press straight out & hold 2s/rep; trunk stability for Badminton",
        pairHint: "Long-rest pair: optional between Step-Up breaks",
        swap: {
          name: "Standing Calf Raise",
          sets: 2,
          reps: "10-14",
          load: "36-60 kg stack",
          trackLoad: true,
          defaultWeightKg: 42,
          stepKg: 6,
          cue: "2s stretch at bottom",
        },
      },
    ],
    ul_combo_a: [
      {
        id: "cg_bench",
        progressKey: "cg_bench_heavy",
        blockSection: "upper",
        name: "Flat Barbell Bench Press (Strength)",
        muscleGroup: "Chest",
        sets: 3,
        reps: "5-8",
        load: "55-80 kg",
        restSec: 180,
        trackBench: true,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 55,
        stepKg: 5,
        maxRepsRegular: 8,
        maxRepsLowTime: 10,
        cue: "Weekend heavy anchor; mandatory spotter on heavy waves",
        swap: { name: "Flat DB Press", sets: 2, reps: "8-12", load: "20-25 kg", trackLoad: true, defaultWeightKg: 22.5, stepKg: 2.5 },
      },
      {
        id: "cg_cable_row",
        blockSection: "upper",
        name: "Seated Cable Row (Neutral, Straps)",
        muscleGroup: "Mid-Back",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Chest tall, straps on; zero diaphragm pad crush",
        swap: { name: "Bench-Braced 1-Arm DB Row", sets: 2, reps: "8-12/arm", load: "20-25 kg", trackLoad: true, defaultWeightKg: 20, stepKg: 2.5 },
      },
      {
        id: "cg_lat_pd_wide",
        blockSection: "upper",
        name: "Lat Pulldown (Wide/Med, Straps)",
        muscleGroup: "Lats",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 48,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Thumbless grip + straps; elbows to pockets",
        swap: { name: "1-Arm Cable Lat Pulldown", sets: 2, reps: "10-12/arm", load: "24 kg stack", trackLoad: true, defaultWeightKg: 24, stepKg: 6 },
      },
      {
        id: "cg_lat_cable",
        blockSection: "upper",
        name: "Cable Lateral Raise (2:1)",
        muscleGroup: "Side Delts",
        sets: 2,
        reps: "12-15/arm",
        load: "12 kg stack (~6 kg eff)",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12,
        stepKg: 6,
        maxRepsRegular: 15,
        cue: "Smooth bottom tension; pair w/ arms to save clock time",
        swap: { name: "DB Lateral Raise", sets: 2, reps: "12-15", load: "7.5-10 kg", trackLoad: true, defaultWeightKg: 7.5, stepKg: 2.5 },
      },
      {
        id: "cg_bench_dips",
        progressKey: "cg_bench_dips",
        blockSection: "upper",
        name: "Controlled Bench Dips (BW / Plate in Lap)",
        muscleGroup: "Triceps + Lower Chest",
        sets: 2,
        reps: "10-15",
        load: "BW / +5-15 kg plate",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 0,
        stepKg: 5,
        maxRepsRegular: 15,
        cue: "Stop cleanly at 90 deg elbows; pair w/ curls if short on time",
        swap: { name: "Cable Rope Pushdown (2:1)", sets: 2, reps: "12-15", load: "24-36 kg stack", trackLoad: true, defaultWeightKg: 24, stepKg: 6, cue: "Full stretch past 90 deg if shoulders feel tight" },
      },
      {
        id: "cg_leg_ext_prime",
        progressKey: "cg_leg_ext",
        blockSection: "lower",
        name: "Leg Extension (2 Prime Sets)",
        muscleGroup: "Quads",
        sets: 2,
        reps: "12-15",
        load: "36-54 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 15,
        guardBadge: "PRIME KNEES FIRST · Smooth ROM",
        cue: "Always prime knees with 2 smooth sets before Goblet Squat or Leg Press",
        swap: { name: "Wall Sit Occlusion", sets: 2, reps: "45s", load: "Bodyweight", bodyweightOnly: true, cue: "Hands near knees OK" },
      },
      {
        id: "cg_goblet_squat",
        blockSection: "lower",
        name: "Heels-Elevated Goblet Squat",
        muscleGroup: "Quads + Adductors + Core",
        sets: 2,
        reps: "10-15",
        load: "20-25 kg DB (3s Tempo)",
        restSec: 120,
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Heels on 2.5 kg plates; deep upright squat w/ 3s descent",
        swap: { name: "Single-Leg Controlled Leg Press", sets: 2, reps: "8-12/leg", load: "42-66 kg stack", trackLoad: true, defaultWeightKg: 48, stepKg: 6, cue: "Smooth unilateral quad drive" },
      },
      {
        id: "cg_rdl_combo",
        progressKey: "cg_bb_rdl",
        blockSection: "lower",
        name: "Barbell RDL (Straps On)",
        muscleGroup: "Hamstrings + Glutes",
        sets: 2,
        reps: "8-12",
        load: "50-75 kg",
        restSec: 120,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 55,
        stepKg: 5,
        maxRepsRegular: 12,
        maxRepsLowTime: 14,
        cue: "Bar shaves thighs; straps on so grip never limits hamstrings",
        swap: { name: "Floor DB Glute Bridge (25 kg)", sets: 2, reps: "12-15", load: "25 kg DB", trackLoad: true, defaultWeightKg: 25, stepKg: 2.5, cue: "Safe hip drive option" },
      },
      {
        id: "cg_leg_press",
        blockSection: "lower",
        name: "Controlled Leg Press",
        muscleGroup: "Quads + Glutes",
        sets: 2,
        reps: "8-12",
        load: "84-132 kg stack",
        restSec: 120,
        trackLoad: true,
        defaultWeightKg: 96,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "Curated weekend heavy finisher after Leg Extension & RDL",
        swap: { name: "Elevated DB Sumo Squat", sets: 2, reps: "10-15", load: "20-25 kg DB", trackLoad: true, defaultWeightKg: 22.5, stepKg: 2.5, cue: "Toes 30 deg out; warm hips" },
      },
    ],
    ul_combo_b: [
      {
        id: "cg_ohp",
        blockSection: "upper",
        name: "Seated DB OHP (75-80 deg)",
        muscleGroup: "Shoulders",
        sets: 2,
        reps: "8-12",
        load: "15-22.5 kg",
        restSec: 120,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Always BEFORE heavy pulls",
        swap: { name: "Half-Kneeling Cable Press", sets: 2, reps: "10-12/arm", load: "18 kg stack", trackLoad: true, defaultWeightKg: 18, stepKg: 6, cue: "Smooth ribcage stack" },
      },
      {
        id: "cg_lat_pd_close",
        blockSection: "upper",
        name: "Close-Grip Neutral Lat Pulldown (Straps)",
        muscleGroup: "Lats + Biceps",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        maxRepsRegular: 12,
        cue: "V-bar + straps; full top stretch",
        swap: { name: "Bench-Braced 1-Arm DB Row", sets: 2, reps: "8-12/arm", load: "20-25 kg", trackLoad: true, defaultWeightKg: 20, stepKg: 2.5, cue: "Straps on; wide stance" },
      },
      {
        id: "cg_db_fly_combo",
        progressKey: "cg_db_fly",
        blockSection: "upper",
        name: "Flat / Low-Incline DB Fly (15-30 deg)",
        muscleGroup: "Chest Iso",
        sets: 2,
        reps: "12-15",
        load: "10-17.5 kg DBs",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Bilateral DB fly; soft elbows, stop stretch at torso & keep tension near top",
        swap: { name: "Incline DB Press (30 deg)", sets: 2, reps: "8-12", load: "17.5-25 kg", trackLoad: true, defaultWeightKg: 20, stepKg: 2.5, cue: "Clean incline press fallback" },
      },
      {
        id: "cg_face_pull",
        blockSection: "upper",
        name: "Rope Face Pull (Posture)",
        muscleGroup: "Rear Delts",
        sets: 2,
        reps: "12-15",
        load: "18-30 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 18,
        stepKg: 6,
        maxRepsRegular: 15,
        cue: "Shoulder-health anchor",
        swap: { name: "Bent-Over DB Rear Delt Fly", sets: 2, reps: "12-15", load: "5-7.5 kg DBs", trackLoad: true, defaultWeightKg: 7.5, stepKg: 2.5 },
      },
      {
        id: "cg_hammer_curl_b",
        progressKey: "cg_hammer_curl",
        blockSection: "upper",
        name: "Cable Rope Hammer Curl (2:1)",
        muscleGroup: "Biceps + Brachialis",
        sets: 2,
        reps: "12-15",
        load: "24-30 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
        maxRepsRegular: 15,
        cue: "Keeps Biceps loaded on U+L weeks; pair w/ Overhead Rope Ext",
        swap: { name: "Overhead Cable Rope Extension (2:1)", sets: 2, reps: "12-15", load: "24-36 kg stack", trackLoad: true, defaultWeightKg: 24, stepKg: 6 },
      },
      {
        id: "cg_bb_rdl",
        blockSection: "lower",
        name: "Barbell RDL (Straps On)",
        muscleGroup: "Hamstrings + Glutes",
        sets: 2,
        reps: "8-12",
        load: "50-75 kg",
        restSec: 120,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 55,
        stepKg: 5,
        maxRepsRegular: 12,
        maxRepsLowTime: 14,
        cue: "Fresh hinge after 5-min electrolyte reset; beats 25 kg DB cap",
        swap: { name: "Lying DB Hamstring Curl", sets: 2, reps: "12-15", load: "12.5-17.5 kg DB", trackLoad: true, defaultWeightKg: 12.5, stepKg: 2.5 },
      },
      {
        id: "cg_bench_hip_thrust",
        blockSection: "lower",
        name: "Barbell Bench Hip Thrust",
        muscleGroup: "Glutes (Heavy Overload)",
        sets: 2,
        reps: "8-12",
        load: "50-90 kg (Pad/Mat)",
        restSec: 120,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 60,
        stepKg: 5,
        maxRepsRegular: 12,
        maxRepsLowTime: 14,
        cue: "Upper back on bench, mat across hips, 1s glute squeeze at top",
        swap: { name: "Elevated DB Sumo Squat", sets: 2, reps: "10-15", load: "20-25 kg DB", trackLoad: true, defaultWeightKg: 22.5, stepKg: 2.5 },
      },
    ],
    full_body_plus: [
      {
        id: "cg_bench_vol",
        progressKey: "cg_bench_vol",
        name: "Flat Barbell Bench (Clean Volume)",
        muscleGroup: "Chest",
        sets: 2,
        reps: "10-12",
        load: "50-65 kg",
        restSec: 120,
        trackBench: true,
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 50,
        stepKg: 5,
        maxRepsRegular: 12,
        maxRepsLowTime: 14,
        cue: "Separate Day 5 volume touch (never corrupts Heavy Bench progression)",
        swap: {
          name: "Flat / Low-Incline DB Fly (15-30 deg)",
          sets: 2,
          reps: "12-15",
          load: "10-17.5 kg DBs",
          trackLoad: true,
          defaultWeightKg: 12.5,
          stepKg: 2.5,
          cue: "Bilateral DB stretch if Bench is busy or shoulders feel tight",
        },
      },
      {
        id: "cg_lat_cable_fb",
        progressKey: "cg_lat_cable",
        name: "Cable Lateral Raise (2:1)",
        muscleGroup: "Side Delts",
        sets: 2,
        reps: "12-15/arm",
        load: "12 kg stack",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12,
        stepKg: 6,
        maxRepsRegular: 15,
        cue: "Extra side-delt width volume (3rd weekly touch)",
        swap: {
          name: "DB Lateral Raise",
          sets: 2,
          reps: "12-15",
          load: "7.5-10 kg",
          trackLoad: true,
          defaultWeightKg: 7.5,
          stepKg: 2.5,
          cue: "Soft elbows",
        },
      },
      {
        id: "cg_rope_tri",
        name: "Cable Rope Pushdown (2:1)",
        muscleGroup: "Triceps Lateral/Medial",
        sets: 2,
        reps: "12-15",
        load: "24-36 kg stack (12-18 eff)",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
        maxRepsRegular: 15,
        cue: "Balances Upper B overhead long-head stretch; full elbow flex past 90 deg",
        swap: {
          name: "EZ-Bar Lying Skullcrusher",
          sets: 2,
          reps: "12-15",
          load: "15-25 kg",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 5,
          cue: "Elbows slightly back",
        },
      },
      {
        id: "cg_preacher_curl",
        name: "Preacher EZ-Bar Curl",
        muscleGroup: "Biceps (Peak)",
        sets: 2,
        reps: "12-15",
        load: "15-25 kg",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 5,
        maxRepsRegular: 15,
        cue: "3rd weekly bicep variation; strict elbow-on-pad stretch",
        pairHint: "Long-rest pair: optional between Pushdown breaks",
        swap: {
          name: "Cable Rope Hammer Curl (2:1)",
          sets: 2,
          reps: "12-15",
          load: "24-30 kg stack",
          trackLoad: true,
          defaultWeightKg: 24,
          stepKg: 6,
          cue: "Neutral brachialis swap",
        },
      },
      {
        id: "cg_farmer_walk",
        name: "Heavy Farmer Walk (Straps)",
        muscleGroup: "Core + Traps",
        sets: 2,
        reps: "45s",
        load: "25 kg / hand",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 25,
        stepKg: 2.5,
        timeBased: true,
        cue: "Braced upright posture + carries; zero lumbar shear",
        swap: {
          name: "Kneeling Cable Crunch",
          sets: 2,
          reps: "12-15",
          load: "30 kg stack",
          trackLoad: true,
          defaultWeightKg: 30,
          stepKg: 6,
          cue: "Controlled rib-to-pelvis curl",
        },
      },
    ],
    cardio_pool: [
      {
        id: "cg_jog_incline",
        name: "Easy Zone-2 Jog or Incline Walk",
        muscleGroup: "Zone-2 Cardio",
        sets: 1,
        reps: "20-35 min",
        load: "Conversational Pace",
        restSec: 0,
        timeBased: true,
        cue: "Shoes ON, ZERO ankle weights; Foracort/PFT friendly steady nasal breathing",
        swap: {
          name: "Cross Trainer Elliptical",
          sets: 1,
          reps: "20-25 min",
          load: "Level 5",
          cue: "Zero-impact Zone-2 cardiac base",
        },
      },
      {
        id: "cg_swim",
        name: "CG Clubhouse Pool Swim",
        muscleGroup: "Pool Conditioning",
        sets: 1,
        reps: "25-30 min",
        load: "Continuous Laps",
        restSec: 0,
        timeBased: true,
        cue: "JAGDISH RULE: Always swim AFTER lifting weights, never before heavy bench",
        swap: {
          name: "15k Step Campus Walk",
          sets: 1,
          reps: "45 min",
          load: "Zone-2 Walk",
          cue: "Steady outdoor recovery walk",
        },
      },
      {
        id: "cg_badminton_mob",
        name: "Badminton + Hip/Ankle Mobility",
        muscleGroup: "Sport + Mobility",
        sets: 1,
        reps: "45-90 min",
        load: "Sunday Crew / Recovery",
        restSec: 0,
        timeBased: true,
        cue: "Protect knees with warm-up leg swings; log quick minutes cleanly",
        swap: {
          name: "Incline Walk / Cross Trainer Zone-2 Sweep",
          sets: 1,
          reps: "20 min",
          load: "Zone-2 Level 5 (Shoes ON)",
          cue: "Low-impact Zone-2 cardio swap protecting knees",
        },
      },
    ],
  },
  home_zero: {
    upper_a: [
      {
        id: "hm_pushup",
        name: "Countertop Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight / 3s Eccentric",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "3s controlled descent + 1s deep chest stretch pause",
        swap: {
          name: "Close-Grip Countertop Push-Up",
          sets: 3,
          reps: "12-15",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Elbows tucked cleanly",
        },
      },
      {
        id: "hm_door_row",
        name: "Knotted Door-Sheet Inverted Row",
        muscleGroup: "Lats + Mid-Back",
        sets: 3,
        reps: "12-15",
        load: "BW Angle",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "ANCHOR HINGE/PUSH SIDE · Pull into jamb stop",
        swap: {
          name: "Door-Towel Isometric Row Pull",
          sets: 3,
          reps: "30s pull",
          load: "High Tension",
          cue: "Safe fallback if door angle limited",
        },
      },
      {
        id: "hm_chest_fly_iso",
        name: "Wide Countertop Stretch Push-Up",
        muscleGroup: "Upper Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Hands wider on edge; slow bottom stretch",
        swap: {
          name: "Feet-Elevated Bed Pike Push-Up",
          sets: 3,
          reps: "10-12",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Shifts load to clavicular pecs & delts",
        },
      },
      {
        id: "hm_pack_row",
        name: "Chair-Braced Backpack 1-Arm Row",
        muscleGroup: "Mid-Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Wide rear-foot stance; zero diaphragm crush",
        swap: {
          name: "Prone Floor Y-T-W Raises",
          sets: 3,
          reps: "15",
          load: "1-2.5 kg",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Scapular posture control",
        },
      },
      {
        id: "hm_lat_home",
        name: "2.5-3 kg Slow 3s Lateral Raise",
        muscleGroup: "Side Delts",
        sets: 3,
        reps: "12-15",
        load: "2.5-3 kg DBs",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 3,
        stepKg: 0.5,
        maxRepsRegular: 15,
        cue: "Zero swing; 3s lowering matches CG 12 kg cable stimulus",
        swap: {
          name: "Mechanical Delt Giant Set",
          sets: 3,
          reps: "15+15+15",
          load: "2.5-3 kg DBs",
          cue: "Rear fly -> slow lateral -> OHP nonstop",
        },
      },
      {
        id: "hm_sofa_curl",
        name: "45-60 deg Sofa Backpack Curl",
        muscleGroup: "Biceps",
        sets: 3,
        reps: "12-15",
        load: "10-15 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Keep torso 45-60 deg; squeeze pinky up at top",
        swap: {
          name: "Towel-Under-Foot Drag Curl",
          sets: 3,
          reps: "12-15",
          load: "Self-Resistance",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Smooth peak tension",
        },
      },
      {
        id: "hm_tri_push_a",
        progressKey: "hm_push_close",
        name: "Close-Grip Countertop Tricep Push-Up",
        muscleGroup: "Triceps",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Elbows tucked tightly to ribs; zero bench/chair dips",
        swap: {
          name: "Overhead Backpack Tricep Ext",
          sets: 3,
          reps: "12-15",
          load: "10-15 kg bag",
          trackLoad: true,
          defaultWeightKg: 12.5,
          stepKg: 2.5,
          cue: "Deep long-head stretch behind head",
        },
      },
    ],
    lower_a: [
      {
        id: "hm_occlusion",
        name: "Wall Sit -> Heels-Elevated Squat",
        muscleGroup: "Quads",
        sets: 3,
        reps: "45s + 15",
        load: "Isometric Occlusion",
        restSec: 90,
        timeBased: true,
        cue: "45s Wall Sit -> 15s breather -> 15 slow squats = heavy quad stimulus",
        swap: {
          name: "Heels-Elevated 1.5-Rep Squat",
          sets: 3,
          reps: "12-15",
          load: "Loaded Backpack",
          trackLoad: true,
          defaultWeightKg: 15,
          stepKg: 2.5,
          cue: "Heels on thin book for clean knee track",
        },
      },
      {
        id: "hm_kickstand_rdl",
        progressKey: "hm_rdl",
        name: "Kickstand Backpack RDL",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "8-12/leg",
        load: "15-20 kg bag",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "80% weight on front heel; hinges hips cleanly for hamstring stretch",
        swap: {
          name: "Towel Floor Hamstring Slide",
          sets: 3,
          reps: "12-15",
          load: "Socks on smooth tile",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Eccentric hamstring scorcher",
        },
      },
      {
        id: "hm_sl_bridge",
        name: "Single-Leg Bed-Edge Glute Bridge",
        muscleGroup: "Glutes",
        sets: 3,
        reps: "12-15/leg",
        load: "BW (~50 kg eq/leg)",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Zero belly pinch; beats 25 kg bilateral cap",
        swap: {
          name: "Floor Backpack Glute Bridge",
          sets: 3,
          reps: "15",
          load: "20 kg bag",
          trackLoad: true,
          defaultWeightKg: 20,
          stepKg: 2.5,
          cue: "2s pause at top",
        },
      },
      {
        id: "hm_step_up",
        name: "Staircase / Box Step-Ups (3s Down)",
        muscleGroup: "Quads + Knee Health",
        sets: 3,
        reps: "10-15/leg",
        load: "BW / 3 kg DBs",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Slow 3s step-down builds knee & patellar resilience (NO reverse lunges)",
        swap: {
          name: "Spanish Squat (Towel/Band)",
          sets: 3,
          reps: "15",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Knee-friendly quad tension",
        },
      },
      {
        id: "hm_calves_core",
        name: "Single-Leg Stair Calf Raise + Deadbug",
        muscleGroup: "Calves + Core",
        sets: 3,
        reps: "15 + 12",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Full heel stretch off stair edge -> slow controlled deadbugs",
        swap: {
          name: "Side Plank",
          sets: 3,
          reps: "35s/side",
          load: "Bodyweight",
          cue: "Steady anti-lateral bracing",
        },
      },
    ],
    upper_b: [
      {
        id: "hm_ohp_home",
        name: "Bed-Feet Pike Overhead Push-Up",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "8-12",
        load: "Bodyweight",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 12,
        cue: "Smooth vertical press; always run BEFORE backpack rows",
        swap: {
          name: "Backpack Overhead Press",
          sets: 3,
          reps: "8-12",
          load: "12-16 kg bag",
          trackLoad: true,
          defaultWeightKg: 12.5,
          stepKg: 2.5,
          cue: "Glutes tight, ribs down",
        },
      },
      {
        id: "hm_door_row_b",
        progressKey: "hm_door_row",
        name: "Knotted Door-Sheet Row (Narrow)",
        muscleGroup: "Lats + Biceps",
        sets: 3,
        reps: "12-15",
        load: "BW Angle",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Narrow neutral hand grip -> strong lat + bicep stretch",
        swap: {
          name: "Door-Towel Isometric Hold",
          sets: 3,
          reps: "30s",
          load: "High Tension",
          cue: "Squeeze lats down",
        },
      },
      {
        id: "hm_push_close",
        progressKey: "hm_pushup",
        name: "Close-Grip Countertop Push-Up",
        muscleGroup: "Chest + Triceps",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Replaces CG bench + rope work safely (NO chair/bed dips)",
        swap: {
          name: "Backpack Floor Press",
          sets: 3,
          reps: "12-15",
          load: "15-20 kg bag",
          trackLoad: true,
          defaultWeightKg: 15,
          stepKg: 2.5,
          cue: "Elbows 45 deg",
        },
      },
      {
        id: "hm_pack_row_b",
        progressKey: "hm_pack_row",
        name: "Chair-Braced Backpack Row",
        muscleGroup: "Mid/Upper Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Pull elbow toward hip with 1s pause",
        swap: {
          name: "Prone Y-T-W Raise",
          sets: 3,
          reps: "15",
          load: "BW / 1 kg",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Scapular posture",
        },
      },
      {
        id: "hm_rear_ytw",
        name: "Bent-Over 2.5 kg Rear Delt Fly",
        muscleGroup: "Rear Delts",
        sets: 3,
        reps: "12-15",
        load: "2.5-3 kg DBs",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 3,
        stepKg: 0.5,
        maxRepsRegular: 15,
        cue: "Chest supported on knees or hip hinge; thumbs out slightly",
        swap: {
          name: "Wall Scapular Slides",
          sets: 3,
          reps: "15",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Opens desk posture",
        },
      },
      {
        id: "hm_oh_tri",
        name: "Overhead Backpack Tricep Ext",
        muscleGroup: "Triceps Long Head",
        sets: 3,
        reps: "12-15",
        load: "10-15 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Deep stretch behind head; NO bench dips",
        swap: {
          name: "Diamond Wall / Counter Push-Up",
          sets: 3,
          reps: "12-15",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Keep elbows tucked",
        },
      },
      {
        id: "hm_drag_curl_b",
        progressKey: "hm_drag_curl",
        name: "Towel-Under-Foot Drag Curl",
        muscleGroup: "Biceps",
        sets: 3,
        reps: "12-15",
        load: "Self-Resistance",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Pair with Tricep Extension so Home Upper B hits both arm flexors & extensors",
        swap: {
          name: "Sofa Backpack Hammer Curl",
          sets: 3,
          reps: "12-15",
          load: "10-15 kg bag",
          trackLoad: true,
          defaultWeightKg: 12.5,
          stepKg: 2.5,
          cue: "Neutral grip brachialis bias",
        },
      },
    ],
    lower_b: [
      {
        id: "hm_towel_ham",
        progressKey: "hm_towel_ham",
        name: "Towel Floor Hamstring Slide",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "12-15",
        load: "Socks / Towel on Tile",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Bridge hips high, slide heels slow for 3s to target pure hamstrings",
        swap: {
          name: "Kickstand Backpack RDL",
          sets: 3,
          reps: "8-12/leg",
          load: "15-20 kg bag",
          trackLoad: true,
          defaultWeightKg: 17.5,
          stepKg: 2.5,
          cue: "80% load on front leg",
        },
      },
      {
        id: "hm_heels_sq",
        name: "Heels-Elevated 1.5-Rep Squat",
        muscleGroup: "Quads",
        sets: 3,
        reps: "8-12",
        load: "15-20 kg bag",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Heels on thin book; smooth depth without forward fold",
        swap: {
          name: "Wall Sit Occlusion",
          sets: 3,
          reps: "45s",
          load: "Bodyweight",
          cue: "Deep quad burn",
        },
      },
      {
        id: "hm_sl_bridge_b",
        progressKey: "hm_sl_bridge",
        name: "Single-Leg Bed-Edge Bridge",
        muscleGroup: "Glutes",
        sets: 3,
        reps: "12-15/leg",
        load: "Bodyweight",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "2s lockout squeeze",
        swap: {
          name: "Frog Pump Bridge",
          sets: 3,
          reps: "20",
          load: "Bodyweight",
          trackLoad: true,
          bodyweightOnly: true,
          cue: "Soles together, knees wide",
        },
      },
      {
        id: "hm_calf_stair",
        name: "Single-Leg Stair Calf Raise",
        muscleGroup: "Calves",
        sets: 3,
        reps: "15/leg",
        load: "Bodyweight",
        restSec: 45,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Slow 3s lowering past step level",
        swap: {
          name: "Two-Leg Tempo Calf Raise",
          sets: 3,
          reps: "20",
          load: "Backpack",
          trackLoad: true,
          defaultWeightKg: 15,
          stepKg: 2.5,
          cue: "2s hold at top",
        },
      },
      {
        id: "hm_core_deadbug",
        name: "Slow Deadbug + Hollow Hold",
        muscleGroup: "Core",
        sets: 3,
        reps: "12/side",
        load: "Bodyweight",
        restSec: 45,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Low back glued to mat",
        swap: {
          name: "Side Plank",
          sets: 3,
          reps: "35s/side",
          load: "Bodyweight",
          cue: "Brace obliques",
        },
      },
    ],
    ul_combo_a: [
      {
        id: "hm_pushup",
        blockSection: "upper",
        name: "Countertop Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight / 3s Eccentric",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Deep chest stretch pause",
        swap: { name: "Wide Stretch Push-Up", sets: 3, reps: "12-15", load: "BW", trackLoad: true, bodyweightOnly: true },
      },
      {
        id: "hm_door_row",
        blockSection: "upper",
        name: "Knotted Door-Sheet Inverted Row",
        muscleGroup: "Lats + Mid-Back",
        sets: 3,
        reps: "12-15",
        load: "BW Angle",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Pull away from door hinges",
        swap: { name: "Chair-Braced Backpack Row", sets: 3, reps: "8-12/arm", load: "15 kg bag", trackLoad: true, defaultWeightKg: 15, stepKg: 2.5 },
      },
      {
        id: "hm_lat_home",
        blockSection: "upper",
        name: "2.5-3 kg Slow 3s Lateral Raise",
        muscleGroup: "Side Delts",
        sets: 3,
        reps: "12-15",
        load: "2.5-3 kg DBs",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 3,
        stepKg: 0.5,
        maxRepsRegular: 15,
        cue: "3s lowering",
        swap: { name: "Mechanical Delt Giant Set", sets: 3, reps: "15+15+15", load: "3 kg DBs" },
      },
      {
        id: "hm_sofa_curl",
        blockSection: "upper",
        name: "45-60 deg Sofa Backpack Curl",
        muscleGroup: "Biceps",
        sets: 3,
        reps: "12-15",
        load: "10-15 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Superset w/ Tricep Push-Up",
        swap: { name: "Towel Drag Curl", sets: 3, reps: "12-15", load: "Self-Resist", trackLoad: true, bodyweightOnly: true },
      },
      {
        id: "hm_tri_push_a",
        progressKey: "hm_push_close",
        blockSection: "upper",
        name: "Close-Grip Countertop Tricep Push-Up",
        muscleGroup: "Triceps",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Elbows tucked",
        swap: { name: "Overhead Backpack Tricep Ext", sets: 3, reps: "12-15", load: "12.5 kg bag", trackLoad: true, defaultWeightKg: 12.5, stepKg: 2.5 },
      },
      {
        id: "hm_occlusion",
        blockSection: "lower",
        name: "Wall Sit -> Heels-Elevated Squat",
        muscleGroup: "Quads",
        sets: 3,
        reps: "45s + 15",
        load: "Isometric Occlusion",
        restSec: 90,
        timeBased: true,
        cue: "45s Wall Sit -> 15 squats",
        swap: { name: "Heels-Elevated 1.5-Rep Squat", sets: 3, reps: "10-12", load: "15 kg bag", trackLoad: true, defaultWeightKg: 15, stepKg: 2.5 },
      },
      {
        id: "hm_sl_bridge",
        blockSection: "lower",
        name: "Single-Leg Bed-Edge Glute Bridge",
        muscleGroup: "Glutes",
        sets: 3,
        reps: "12-15/leg",
        load: "Bodyweight",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "2s pause at top",
        swap: { name: "Kickstand Backpack RDL", sets: 3, reps: "8-12/leg", load: "17.5 kg bag", trackLoad: true, defaultWeightKg: 17.5, stepKg: 2.5 },
      },
    ],
    ul_combo_b: [
      {
        id: "hm_ohp_home",
        blockSection: "upper",
        name: "Bed-Feet Pike Overhead Push-Up",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "8-12",
        load: "Bodyweight",
        restSec: 90,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 12,
        cue: "Run BEFORE backpack rows",
        swap: { name: "Backpack Overhead Press", sets: 3, reps: "8-12", load: "12.5 kg bag", trackLoad: true, defaultWeightKg: 12.5, stepKg: 2.5 },
      },
      {
        id: "hm_pack_row_b",
        progressKey: "hm_pack_row",
        blockSection: "upper",
        name: "Chair-Braced Backpack Row",
        muscleGroup: "Mid/Upper Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "1s squeeze at top",
        swap: { name: "Knotted Door-Sheet Row", sets: 3, reps: "12-15", load: "BW", trackLoad: true, bodyweightOnly: true },
      },
      {
        id: "hm_rear_ytw",
        blockSection: "upper",
        name: "Bent-Over 2.5 kg Rear Delt Fly",
        muscleGroup: "Rear Delts",
        sets: 3,
        reps: "12-15",
        load: "2.5-3 kg DBs",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 3,
        stepKg: 0.5,
        maxRepsRegular: 15,
        cue: "Thumbs slightly out",
        swap: { name: "Wall Scapular Slides", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true },
      },
      {
        id: "hm_oh_tri",
        blockSection: "upper",
        name: "Overhead Backpack Tricep Ext",
        muscleGroup: "Triceps Long Head",
        sets: 3,
        reps: "12-15",
        load: "10-15 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Deep stretch behind head",
        swap: { name: "Close-Grip Countertop Push-Up", sets: 3, reps: "12-15", load: "BW", trackLoad: true, bodyweightOnly: true },
      },
      {
        id: "hm_drag_curl_b",
        progressKey: "hm_drag_curl",
        blockSection: "upper",
        name: "Towel-Under-Foot Drag Curl",
        muscleGroup: "Biceps",
        sets: 3,
        reps: "12-15",
        load: "Self-Resistance",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Pair w/ OH Tricep Ext",
        swap: { name: "Sofa Backpack Curl", sets: 3, reps: "12-15", load: "12.5 kg bag", trackLoad: true, defaultWeightKg: 12.5, stepKg: 2.5 },
      },
      {
        id: "hm_kickstand_rdl",
        progressKey: "hm_rdl",
        blockSection: "lower",
        name: "Kickstand Backpack RDL",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "8-12/leg",
        load: "15-20 kg bag",
        restSec: 90,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "80% front-heel bias",
        swap: { name: "Towel Floor Hamstring Slide", sets: 3, reps: "12-15", load: "BW", trackLoad: true, bodyweightOnly: true },
      },
      {
        id: "hm_step_up",
        blockSection: "lower",
        name: "Staircase / Box Step-Ups (3s Down)",
        muscleGroup: "Quads + Knee Health",
        sets: 3,
        reps: "10-15/leg",
        load: "BW / 3 kg DBs",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Slow 3s step-down",
        swap: { name: "Wall Sit Occlusion", sets: 3, reps: "45s", load: "BW" },
      },
    ],
    full_body_plus: [
      {
        id: "hm_fb_push",
        progressKey: "hm_pushup",
        name: "Countertop Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Extra chest volume cleanly away from CG gym",
        swap: { name: "Standard Deficit Push-Up", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Slow lower" },
      },
      {
        id: "hm_fb_row",
        progressKey: "hm_door_row",
        name: "Knotted Door-Sheet Inverted Row",
        muscleGroup: "Back",
        sets: 3,
        reps: "12-15",
        load: "BW Angle",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Balances pushing volume cleanly",
        swap: { name: "Backpack 1-Arm Row", sets: 3, reps: "12-15/arm", load: "15 kg", trackLoad: true, defaultWeightKg: 15, stepKg: 2.5, cue: "Chair braced" },
      },
      {
        id: "hm_fb_delt",
        progressKey: "hm_lat_home",
        name: "2.5-3 kg DB Mechanical Giant Set",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "15+15+15",
        load: "2.5-3 kg DBs",
        restSec: 75,
        cue: "Rear fly -> Lateral -> OHP nonstop",
        swap: { name: "Slow Lateral Raise", sets: 3, reps: "15", load: "3 kg", trackLoad: true, defaultWeightKg: 3, stepKg: 0.5, cue: "3s eccentric" },
      },
      {
        id: "hm_fb_arms",
        progressKey: "hm_sofa_curl",
        name: "Sofa Curl + Overhead Bag Tricep Pair",
        muscleGroup: "Arms",
        sets: 3,
        reps: "12-15",
        load: "10-15 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Zero rest switching curl <-> overhead tricep",
        swap: { name: "Towel Drag Curl", sets: 3, reps: "15", load: "Self-Resist", trackLoad: true, bodyweightOnly: true, cue: "Strict tension" },
      },
      {
        id: "hm_fb_leg_core",
        name: "Wall Sit 45s + Suitcase Carry",
        muscleGroup: "Legs + Core",
        sets: 3,
        reps: "45s",
        load: "15-20 kg bag",
        restSec: 60,
        timeBased: true,
        cue: "Builds posture & endurance quad stamina",
        swap: { name: "Side Plank", sets: 3, reps: "35s/side", load: "BW", cue: "Clean core hold" },
      },
    ],
    cardio_pool: [
      {
        id: "hm_jog_steps",
        name: "Campus Zone-2 Jog or Brisk Walk",
        muscleGroup: "Zone-2 Cardio",
        sets: 1,
        reps: "30-45 min",
        load: "Zone-2 Pace",
        restSec: 0,
        timeBased: true,
        cue: "Shoes ON; steady breathing pace (PFT friendly) toward 12k-15k steps",
        swap: {
          name: "Zone-2 Marching / Low-Impact Step-Jacks",
          sets: 1,
          reps: "15-20 min",
          load: "Zone-2 Pace (Shoes ON)",
          cue: "Zero high-impact jumps; protect knees in trainers",
        },
      },
      {
        id: "hm_mob_drill",
        name: "Ankle + Hip Flexor Mobility",
        muscleGroup: "Mobility",
        sets: 1,
        reps: "10-15 min",
        load: "Bodyweight",
        restSec: 0,
        timeBased: true,
        cue: "Wall ankle dorsiflexion + couch stretch for long desk days",
        swap: { name: "Easy Stretch Walk", sets: 1, reps: "15 min", load: "Easy", cue: "Loosen hips" },
      },
    ],
  },
  nomad_hotel: {
    upper_a: [
      {
        id: "nm_desk_push",
        name: "Hotel Desk Incline Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight / 3s Eccentric",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Clean deep stretch; zero wrist or shoulder pinch",
        swap: { name: "Backpack Floor Press", sets: 3, reps: "12-15", load: "15 kg bag", trackLoad: true, defaultWeightKg: 15, stepKg: 2.5, cue: "Pause at bottom" },
      },
      {
        id: "nm_pack_ohp",
        name: "Suitcase / Backpack Overhead Press",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "8-12",
        load: "12-16 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Glutes squeezed, ribs stacked; run BEFORE heavy bag rows",
        swap: { name: "Wall Pike Press", sets: 3, reps: "10-12", load: "Bodyweight", trackLoad: true, bodyweightOnly: true, cue: "Smooth depth" },
      },
      {
        id: "nm_suitcase_row",
        name: "Suitcase Chair-Braced 1-Arm Row",
        muscleGroup: "Mid-Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Pack laptop/clothes to hit target load",
        swap: { name: "Door-Towel Inverted Row", sets: 3, reps: "12-15", load: "BW Angle", trackLoad: true, bodyweightOnly: true, cue: "ANCHOR HINGE/PUSH SIDE · Pull into jamb" },
      },
      {
        id: "nm_strap_curl",
        name: "Carry-On Strap Curl + Floor Angels",
        muscleGroup: "Biceps + Posture",
        sets: 3,
        reps: "12-15",
        load: "12-16 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Opens slumped travel upper back",
        swap: { name: "Prone Y-T-W Floor Raise", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Slow squeeze" },
      },
      {
        id: "nm_desk_tri",
        name: "Close-Grip Desk Tricep Push-Up",
        muscleGroup: "Triceps",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Elbows narrow (Zero Chair Dips)",
        swap: { name: "Overhead Bag Tricep Ext", sets: 3, reps: "12-15", load: "12 kg bag", trackLoad: true, defaultWeightKg: 12, stepKg: 2.5, cue: "Full stretch" },
      },
    ],
    lower_a: [
      {
        id: "nm_wall_squat",
        name: "45s Wall Sit -> 15 BW Squats",
        muscleGroup: "Quads",
        sets: 3,
        reps: "45s + 15",
        load: "Occlusion Pair",
        restSec: 75,
        timeBased: true,
        cue: "Glycogen sponge before travel/wedding dinners",
        swap: { name: "Stair / Low-Chair Step-Ups", sets: 3, reps: "12/leg", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "NO Reverse Lunges" },
      },
      {
        id: "nm_bag_rdl",
        progressKey: "nm_rdl",
        name: "Kickstand Carry-On Bag RDL",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "8-12/leg",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Pure hamstring stretch without equipment",
        swap: { name: "Towel Hamstring Slide", sets: 3, reps: "12-15", load: "Hotel Tile", trackLoad: true, bodyweightOnly: true, cue: "Slow 3s slide" },
      },
      {
        id: "nm_bed_bridge",
        name: "Single-Leg Bed-Edge Glute Bridge",
        muscleGroup: "Glutes",
        sets: 3,
        reps: "12-15/side",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Zero equipment required",
        swap: { name: "Single-Leg Calf Raise", sets: 3, reps: "15/leg", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Tall calf stretch" },
      },
      {
        id: "nm_hotel_calves",
        name: "Single-Leg Step Calf Raise + Plank",
        muscleGroup: "Calves + Core",
        sets: 3,
        reps: "15 + 45s",
        load: "Bodyweight",
        restSec: 45,
        cue: "Full ankle range + clean core brace",
        swap: { name: "Side Plank", sets: 3, reps: "35s/side", load: "BW", cue: "Zero low-back strain" },
      },
    ],
    upper_b: [
      {
        id: "nm_ohp_b",
        progressKey: "nm_pack_ohp",
        name: "Backpack Overhead Press",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "8-12",
        load: "12-16 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Strict torso stack",
        swap: { name: "Wall Pike Press", sets: 3, reps: "10-12", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Controlled tempo" },
      },
      {
        id: "nm_towel_row_b",
        progressKey: "nm_suitcase_row",
        name: "Suitcase Row + Door Towel Pull",
        muscleGroup: "Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "High tension horizontal pull",
        swap: { name: "Prone Floor Y-T-W", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Rear delt + upper back" },
      },
      {
        id: "nm_push_b",
        progressKey: "nm_desk_push",
        name: "Desk Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Smooth pec stretch",
        swap: { name: "Close-Grip Desk Push-Up", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Lock triceps" },
      },
      {
        id: "nm_arms_b",
        progressKey: "nm_strap_curl",
        name: "Carry-On Curl + Overhead Bag Tricep",
        muscleGroup: "Arms",
        sets: 3,
        reps: "12-15",
        load: "12-16 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Balanced biceps & long-head triceps",
        swap: { name: "Close-Grip Desk Push-Up", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Elbows tucked" },
      },
    ],
    lower_b: [
      {
        id: "nm_rdl_b",
        progressKey: "nm_rdl",
        name: "Kickstand Carry-On RDL",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "8-12/leg",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Primary hotel hinge",
        swap: { name: "Single-Leg Bridge", sets: 3, reps: "15/leg", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "2s hold" },
      },
      {
        id: "nm_step_b",
        name: "Hotel Stair / Low-Chair Step-Ups",
        muscleGroup: "Quads + Knee Health",
        sets: 3,
        reps: "12/leg",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "3s controlled descent (NO Reverse Lunges)",
        swap: { name: "45s Wall Sit", sets: 3, reps: "45s", load: "BW", cue: "Deep quad burn" },
      },
      {
        id: "nm_bridge_b",
        progressKey: "nm_bed_bridge",
        name: "Single-Leg Bed-Edge Glute Bridge",
        muscleGroup: "Glutes",
        sets: 3,
        reps: "15/leg",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Squeeze glute cleanly at top",
        swap: { name: "Frog Bridge", sets: 3, reps: "20", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Smooth rep cadence" },
      },
      {
        id: "nm_calf_b",
        name: "Single-Leg Step Calf + Core",
        muscleGroup: "Calves + Core",
        sets: 3,
        reps: "15 + 15",
        load: "Bodyweight",
        restSec: 45,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Slow ankle mobility",
        swap: { name: "Deadbug", sets: 3, reps: "12/side", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Brace core" },
      },
    ],
    ul_combo_a: [
      {
        id: "nm_desk_push",
        blockSection: "upper",
        name: "Hotel Desk Incline Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 75,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Full pec stretch on sturdy desk edge; core braced tight",
        swap: { name: "Backpack Floor Press", sets: 3, reps: "12-15", load: "15 kg bag", trackLoad: true, defaultWeightKg: 15, stepKg: 2.5, cue: "Pause 1s on floor" },
      },
      {
        id: "nm_pack_ohp",
        blockSection: "upper",
        name: "Suitcase / Backpack Overhead Press",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "8-12",
        load: "12-16 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Glutes squeezed, ribs down; press BEFORE heavy suitcase rows",
        swap: { name: "Wall Pike Press", sets: 3, reps: "10-12", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Smooth depth" },
      },
      {
        id: "nm_suitcase_row",
        blockSection: "upper",
        name: "Suitcase Chair-Braced 1-Arm Row",
        muscleGroup: "Mid-Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Brace free hand firmly on sturdy chair/bed frame",
        swap: { name: "Door-Towel Row", sets: 3, reps: "12-15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "ANCHOR HINGE/PUSH SIDE" },
      },
      {
        id: "nm_desk_tri",
        blockSection: "upper",
        name: "Close-Grip Desk Tricep Push-Up",
        muscleGroup: "Triceps",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Elbows narrow beside ribs; zero chair dips",
        swap: { name: "Overhead Bag Tricep Ext", sets: 3, reps: "12-15", load: "12 kg bag", trackLoad: true, defaultWeightKg: 12, stepKg: 2.5, cue: "Full stretch overhead" },
      },
      {
        id: "nm_wall_squat",
        blockSection: "lower",
        name: "45s Wall Sit -> 15 BW Squats",
        muscleGroup: "Quads",
        sets: 3,
        reps: "45s + 15",
        load: "Occlusion Pair",
        restSec: 75,
        timeBased: true,
        cue: "45s hold -> 15s shake -> 15s hold or 15 controlled BW squats",
        swap: { name: "Hotel Step-Ups", sets: 3, reps: "12/leg", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "3s step-down; NO reverse lunges" },
      },
      {
        id: "nm_bag_rdl",
        progressKey: "nm_rdl",
        blockSection: "lower",
        name: "Kickstand Carry-On Bag RDL",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "8-12/leg",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Soft lead knee, hinge hips straight back without rounding lumbar",
        swap: { name: "Towel Hamstring Slide", sets: 3, reps: "12-15", load: "Tile", trackLoad: true, bodyweightOnly: true, cue: "Bridge hips smoothly" },
      },
      {
        id: "nm_bed_bridge",
        blockSection: "lower",
        name: "Single-Leg Bed-Edge Glute Bridge",
        muscleGroup: "Glutes",
        sets: 3,
        reps: "12-15/side",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Chin tucked; 1s top lockout per leg",
        swap: { name: "Side Plank", sets: 3, reps: "35s/side", load: "BW", cue: "Stack hips cleanly" },
      },
    ],
    ul_combo_b: [
      {
        id: "nm_ohp_b",
        progressKey: "nm_pack_ohp",
        blockSection: "upper",
        name: "Backpack Overhead Press",
        muscleGroup: "Shoulders",
        sets: 3,
        reps: "8-12",
        load: "12-16 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Glutes braced, press vertically with clean ribs",
        swap: { name: "Wall Pike Press", sets: 3, reps: "10-12", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Smooth control" },
      },
      {
        id: "nm_towel_row_b",
        progressKey: "nm_suitcase_row",
        blockSection: "upper",
        name: "Suitcase Row + Door Towel Pull",
        muscleGroup: "Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Pull smoothly toward hip pocket; chair-braced lumbar",
        swap: { name: "Prone Floor Y-T-W", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Squeeze upper back 1s" },
      },
      {
        id: "nm_push_b",
        progressKey: "nm_desk_push",
        blockSection: "upper",
        name: "Desk Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Deep pec stretch; controlled 2s lower",
        swap: { name: "Close-Grip Desk Push-Up", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Elbows narrow" },
      },
      {
        id: "nm_arms_b",
        progressKey: "nm_strap_curl",
        blockSection: "upper",
        name: "Carry-On Curl + Overhead Bag Tricep",
        muscleGroup: "Arms",
        sets: 3,
        reps: "12-15",
        load: "12-16 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Strict elbows-in curls supersetted with bag overhead extension",
        swap: { name: "Close-Grip Desk Push-Up", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Zero shoulder roll" },
      },
      {
        id: "nm_rdl_b",
        progressKey: "nm_rdl",
        blockSection: "lower",
        name: "Kickstand Carry-On RDL",
        muscleGroup: "Hamstrings",
        sets: 3,
        reps: "8-12/leg",
        load: "15-20 kg bag",
        restSec: 75,
        trackLoad: true,
        defaultWeightKg: 15,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Keep carry-on bag tight to shin; hinge at hip crease",
        swap: { name: "Single-Leg Bridge", sets: 3, reps: "15/leg", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Drive through heel" },
      },
      {
        id: "nm_step_b",
        blockSection: "lower",
        name: "Hotel Stair / Low-Chair Step-Ups",
        muscleGroup: "Quads + Knee Health",
        sets: 3,
        reps: "12/leg",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "3s controlled step-down; zero knee cave or reverse lunges",
        swap: { name: "45s Wall Sit", sets: 3, reps: "45s", load: "BW", cue: "Hands free; nasal pace" },
      },
      {
        id: "nm_calf_b",
        blockSection: "lower",
        name: "Single-Leg Step Calf + Core",
        muscleGroup: "Calves + Core",
        sets: 3,
        reps: "15 + 15",
        load: "Bodyweight",
        restSec: 45,
        trackLoad: true,
        bodyweightOnly: true,
        maxRepsRegular: 15,
        cue: "Full ankle stretch at bottom step + slow tempo",
        swap: { name: "Deadbug", sets: 3, reps: "12/side", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Press lower back flat" },
      },
    ],
    full_body_plus: [
      {
        id: "nm_fb_push",
        progressKey: "nm_desk_push",
        name: "Desk Deficit Push-Up",
        muscleGroup: "Chest",
        sets: 3,
        reps: "12-15",
        load: "Bodyweight",
        restSec: 60,
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
        maxRepsRegular: 15,
        cue: "Optional Day 5 travel upper pump",
        swap: { name: "Close-Grip Push-Up", sets: 3, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Triceps focus" },
      },
      {
        id: "nm_fb_row",
        progressKey: "nm_suitcase_row",
        name: "Suitcase 1-Arm Row",
        muscleGroup: "Back",
        sets: 3,
        reps: "8-12/arm",
        load: "15-20 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 17.5,
        stepKg: 2.5,
        maxRepsRegular: 12,
        cue: "Chair-braced zero back strain",
        swap: { name: "Prone Y-T-W", sets: 2, reps: "15", load: "BW", trackLoad: true, bodyweightOnly: true, cue: "Upper back" },
      },
      {
        id: "nm_fb_arm",
        progressKey: "nm_strap_curl",
        name: "Carry-On Curl + Floor Delt Angels",
        muscleGroup: "Arms + Delts",
        sets: 2,
        reps: "12-15",
        load: "12-16 kg bag",
        restSec: 60,
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        maxRepsRegular: 15,
        cue: "Clean upper pump before dinner out",
        swap: { name: "Wall Sit 45s", sets: 2, reps: "45s", load: "BW", cue: "Glycogen sponge" },
      },
    ],
    cardio_pool: [
      {
        id: "nm_walk",
        name: "15k Step Travel Zone-2 Jog / Walk",
        muscleGroup: "Zone-2 Cardio",
        sets: 1,
        reps: "45-60 min",
        load: "Zone-2 Pace",
        restSec: 0,
        timeBased: true,
        cue: "Shoes ON; de-bloats facial sodium without systemic cortisol",
        swap: {
          name: "Incline Walk / Zone-2 Mobility Flow",
          sets: 1,
          reps: "30 min",
          load: "Zone-2 Pace (Shoes ON)",
          cue: "Low-impact Zone-2 cardio before dinner out",
        },
      },
    ],
  },
};

const CG_BLOCK_2_MATRIX: Partial<Record<SplitId, ExerciseSpec[]>> = {
  upper_a: [
    {
      id: "cg_b2_bench",
      progressKey: "cg_bench_heavy",
      name: "Flat Barbell Bench Press (Strength)",
      muscleGroup: "Chest",
      sets: 3,
      reps: "5-8",
      load: "55-90 kg",
      restSec: 180,
      trackBench: true,
      trackLoad: true,
      isBarbellCompound: true,
      isPrimaryAnchor: true,
      defaultWeightKg: 60,
      stepKg: 5,
      maxRepsRegular: 8,
      maxRepsLowTime: 10,
      guardBadge: "SPOTTER >=80kg · Pause chest",
      cue: "Restored Block 2 heavy Slot 1 anchor for 100 kg wave; mandatory spotter >= 80 kg",
      swap: {
        name: "Flat DB Press (Pause)",
        sets: 2,
        reps: "8-12",
        load: "20-25 kg",
        trackLoad: true,
        defaultWeightKg: 22.5,
        stepKg: 2.5,
        cue: "Use when Flat Bench is busy; 2s chest pause",
      },
    },
    {
      id: "cg_b2_bb_row",
      progressKey: "cg_bb_row",
      name: "Barbell Bent-Over Row (Straps)",
      muscleGroup: "Mid/Upper Back",
      sets: 2,
      reps: "8-12",
      load: "45-65 kg",
      restSec: 120,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 50,
      stepKg: 5,
      maxRepsRegular: 12,
      maxRepsLowTime: 14,
      cue: "Breaks 25 kg DB ceiling cleanly; hinge 45 deg, straps on, pull to lower ribs",
      swap: {
        name: "Seated Cable Row (Neutral, Straps)",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
        cue: "Chest tall; zero diaphragm pad crush",
      },
    },
    {
      id: "cg_b2_inc_db",
      progressKey: "cg_inc_db",
      name: "Incline DB Press (Strength 6-10)",
      muscleGroup: "Upper Chest",
      sets: 2,
      reps: "6-10",
      load: "20-25 kg",
      restSec: 120,
      trackLoad: true,
      defaultWeightKg: 22.5,
      stepKg: 2.5,
      maxRepsRegular: 10,
      cue: "30 deg bench, 2s pause on chest; progress w/ 1.5-reps past CG 25 kg DB cap",
      swap: {
        name: "Flat / Low-Incline DB Fly (15-30 deg)",
        sets: 2,
        reps: "12-15",
        load: "10-17.5 kg DBs",
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
        cue: "Bilateral DB pec stretch without shoulder pinch",
      },
    },
    {
      id: "cg_b2_1arm_pd",
      progressKey: "cg_1arm_pd",
      name: "1-Arm Cable Lat Pulldown (Straps)",
      muscleGroup: "Lats",
      sets: 2,
      reps: "10-12/arm",
      load: "24-36 kg stack (12-18 eff)",
      restSec: 75,
      trackLoad: true,
      defaultWeightKg: 24,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Unilateral full stretch at top; drives elbow cleanly to hip pocket",
      swap: {
        name: "Lat Pulldown (Wide/Med, Straps)",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        trackLoad: true,
        defaultWeightKg: 48,
        stepKg: 6,
        cue: "Thumbless grip + straps",
      },
    },
    {
      id: "cg_b2_db_lat",
      progressKey: "cg_db_lat",
      name: "DB Lateral Raise (3s Lower)",
      muscleGroup: "Side Delts",
      sets: 2,
      reps: "12-15",
      load: "7.5-10 kg DBs",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 7.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Soft elbows, lead slightly with pinkies, 3s controlled descent",
      swap: {
        name: "Cable Lateral Raise (2:1)",
        sets: 2,
        reps: "12-15/arm",
        load: "12 kg stack",
        trackLoad: true,
        defaultWeightKg: 12,
        stepKg: 6,
        cue: "2-session gate on 12 -> 18 kg jump",
      },
    },
    {
      id: "cg_b2_preacher",
      progressKey: "cg_preacher_curl",
      name: "Preacher EZ-Bar Curl",
      muscleGroup: "Biceps (Peak)",
      sets: 2,
      reps: "12-15",
      load: "15-25 kg",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 20,
      stepKg: 5,
      maxRepsRegular: 15,
      cue: "Strict elbow-on-pad bottom stretch, zero shoulder swing",
      pairHint: "Antagonist pair: alternate with Cable Rope Pushdown",
      swap: {
        name: "Incline DB Curl (45-60 deg)",
        sets: 2,
        reps: "12-15",
        load: "7.5-12.5 kg",
        trackLoad: true,
        defaultWeightKg: 7.5,
        stepKg: 2.5,
        cue: "45-60 deg bench only (never 30 deg)",
      },
    },
    {
      id: "cg_b2_rope_tri",
      progressKey: "cg_rope_tri",
      name: "Cable Rope Pushdown (2:1)",
      muscleGroup: "Triceps",
      sets: 2,
      reps: "12-15",
      load: "24-36 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 24,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "Full elbow flex past 90 deg; flare rope cleanly at bottom",
      pairHint: "Antagonist pair: alternate with Preacher EZ-Bar Curl",
      swap: {
        name: "Controlled Bench Dips (BW / Plate in Lap)",
        sets: 2,
        reps: "10-15",
        load: "BW / +5-15 kg plate",
        trackLoad: true,
        defaultWeightKg: 0,
        stepKg: 5,
        cue: "Stop cleanly at 90 deg elbows",
      },
    },
  ],
  lower_a: [
    {
      id: "cg_b2_leg_ext",
      progressKey: "cg_leg_ext",
      name: "Leg Extension (First! Knee Prime)",
      muscleGroup: "Quads",
      sets: 2,
      reps: "12-15",
      load: "36-54 kg stack",
      restSec: 75,
      trackLoad: true,
      defaultWeightKg: 42,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "ALWAYS first - warms patellar tendon cleanly before split squats",
      swap: {
        name: "Wall Sit Occlusion",
        sets: 2,
        reps: "45s",
        load: "Bodyweight",
        bodyweightOnly: true,
      },
    },
    {
      id: "cg_b2_bss",
      progressKey: "cg_bss",
      name: "DB Bulgarian Split Squat (Front-Foot Focus)",
      muscleGroup: "Quads + Glutes + Balance",
      sets: 2,
      reps: "8-12/leg",
      load: "10-17.5 kg DBs",
      restSec: 120,
      trackLoad: true,
      defaultWeightKg: 12.5,
      stepKg: 2.5,
      maxRepsRegular: 12,
      cue: "Rear toes on bench, slight forward torso lean, steady 2-3s descent; huge unilateral overload past 25 kg DB cap",
      swap: {
        name: "Heels-Elevated Goblet Squat",
        sets: 2,
        reps: "10-15",
        load: "20-25 kg DB",
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 2.5,
      },
    },
    {
      id: "cg_b2_bb_rdl",
      progressKey: "cg_bb_rdl",
      name: "Barbell RDL (Straps On)",
      muscleGroup: "Hamstrings",
      sets: 2,
      reps: "6-10",
      load: "50-75 kg",
      restSec: 120,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 55,
      stepKg: 5,
      maxRepsRegular: 10,
      maxRepsLowTime: 10,
      cue: "Primary hamstring hinge past 25 kg DB cap; bar shaves thighs",
      swap: {
        name: "Lying DB Hamstring Curl",
        sets: 2,
        reps: "12-15",
        load: "12.5-17.5 kg DB",
        trackLoad: true,
        defaultWeightKg: 12.5,
        stepKg: 2.5,
      },
    },
    {
      id: "cg_b2_sl_press",
      progressKey: "cg_sl_leg_press",
      name: "Single-Leg Controlled Leg Press",
      muscleGroup: "Quads (Unilateral)",
      sets: 2,
      reps: "8-12/leg",
      load: "42-66 kg stack",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 48,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Zero lower-back shear; foot aligned cleanly with hip",
      swap: {
        name: "Controlled Leg Press",
        sets: 2,
        reps: "8-12",
        load: "84-132 kg stack",
        trackLoad: true,
        defaultWeightKg: 96,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_calf",
      progressKey: "cg_calf_raise",
      name: "Standing Calf Raise",
      muscleGroup: "Calves",
      sets: 2,
      reps: "12-15",
      load: "36-60 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 42,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "2s bottom stretch for ankle resilience",
      swap: {
        name: "Single-Leg BW Calf Raise",
        sets: 2,
        reps: "15/leg",
        load: "Bodyweight",
        bodyweightOnly: true,
      },
    },
    {
      id: "cg_b2_leg_raise",
      progressKey: "cg_leg_raise",
      name: "90-deg Slow Leg Raise",
      muscleGroup: "Core",
      sets: 2,
      reps: "12-15",
      load: "Bodyweight",
      restSec: 60,
      trackLoad: true,
      bodyweightOnly: true,
      defaultWeightKg: 0,
      maxRepsRegular: 15,
      cue: "Press lower back flat into bench/floor; 3s controlled lower",
      swap: {
        name: "Kneeling Cable Crunch",
        sets: 2,
        reps: "12-15",
        load: "24-42 kg stack",
        trackLoad: true,
        defaultWeightKg: 30,
        stepKg: 6,
      },
    },
  ],
  upper_b: [
    {
      id: "cg_b2_db_ohp",
      progressKey: "cg_db_ohp",
      name: "Seated DB Overhead Press (75-80 deg)",
      muscleGroup: "Shoulders",
      sets: 2,
      reps: "6-10",
      load: "15-22.5 kg (3s Tempo / 1.5-Rep)",
      restSec: 120,
      trackLoad: true,
      defaultWeightKg: 17.5,
      stepKg: 2.5,
      maxRepsRegular: 10,
      maxRepsLowTime: 12,
      guardBadge: "75-80 DEG BENCH · Ribs down",
      cue: "Replaces rackless BB OHP cleanly; progress with 3s tempo or 1.5-reps past 22.5-25 kg",
      swap: {
        name: "Half-Kneeling 2:1 Cable Shoulder Press",
        sets: 2,
        reps: "8-12/arm",
        load: "18-30 kg stack",
        trackLoad: true,
        defaultWeightKg: 18,
        stepKg: 6,
        cue: "Smooth ribcage stack; brace glutes",
      },
    },
    {
      id: "cg_b2_lat_wide",
      progressKey: "cg_lat_pd_wide",
      name: "Lat Pulldown (Wide/Med, Straps)",
      muscleGroup: "Lats",
      sets: 2,
      reps: "8-12",
      load: "42-54 kg stack",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 48,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Thumbless grip + straps; elbows toward pockets",
      swap: {
        name: "Close-Grip Neutral Lat Pulldown (Straps)",
        sets: 2,
        reps: "8-12",
        load: "42-54 kg stack",
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_db_fly",
      progressKey: "cg_db_fly",
      name: "Flat / Low-Incline DB Fly (15-30 deg)",
      muscleGroup: "Chest Iso",
      sets: 2,
      reps: "12-15",
      load: "10-17.5 kg DBs",
      restSec: 75,
      trackLoad: true,
      defaultWeightKg: 12.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Bilateral DB fly; soft 20-30 deg elbows, stop stretch at torso level & stop short of touching at top",
      swap: {
        name: "Deep Deficit Push-Ups (Hands on DBs)",
        sets: 2,
        reps: "10-15",
        load: "BW",
        trackLoad: true,
        bodyweightOnly: true,
        defaultWeightKg: 0,
      },
    },
    {
      id: "cg_b2_wide_row",
      progressKey: "cg_cable_row",
      name: "Seated Cable Row (Wide Upper-Back, Straps)",
      muscleGroup: "Upper Back + Traps",
      sets: 2,
      reps: "8-12",
      load: "42-54 kg stack",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 42,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Flare elbows 45 deg to bias rear delts, rhomboids & mid-traps",
      swap: {
        name: "Bench-Braced 1-Arm DB Row (Straps)",
        sets: 2,
        reps: "8-12/arm",
        load: "20-25 kg",
        trackLoad: true,
        defaultWeightKg: 20,
        stepKg: 2.5,
      },
    },
    {
      id: "cg_b2_lat_cable",
      progressKey: "cg_lat_cable",
      name: "Cable Lateral Raise (2:1)",
      muscleGroup: "Side Delts",
      sets: 2,
      reps: "12-15/arm",
      load: "12 kg stack (~6 kg eff)",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 12,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "Constant bottom tension; smooth wrist",
      swap: {
        name: "DB Lateral Raise",
        sets: 2,
        reps: "12-15",
        load: "7.5-10 kg",
        trackLoad: true,
        defaultWeightKg: 7.5,
        stepKg: 2.5,
      },
    },
    {
      id: "cg_b2_rear_fly",
      progressKey: "cg_rear_fly",
      name: "Bent-Over DB Rear Delt Fly",
      muscleGroup: "Rear Delts",
      sets: 2,
      reps: "12-15",
      load: "5-7.5 kg DBs",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 7.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Chest near knee height, soft elbows, sweep wide without trapping shoulder",
      swap: {
        name: "Rope Face Pull (Posture)",
        sets: 2,
        reps: "12-15",
        load: "18-30 kg stack",
        trackLoad: true,
        defaultWeightKg: 18,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_skull",
      progressKey: "cg_skullcrusher",
      name: "EZ-Bar Lying Skullcrusher",
      muscleGroup: "Triceps Long Head",
      sets: 2,
      reps: "12-15",
      load: "15-25 kg",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 20,
      stepKg: 5,
      maxRepsRegular: 15,
      cue: "Angle upper arms slightly back behind head for deep long-head stretch",
      pairHint: "Antagonist pair: alternate with Incline DB Curl",
      swap: {
        name: "Overhead Cable Rope Extension (2:1)",
        sets: 2,
        reps: "12-15",
        load: "24-36 kg stack",
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_inc_curl",
      progressKey: "cg_inc_curl",
      name: "Incline DB Curl (45-60 deg)",
      muscleGroup: "Biceps",
      sets: 2,
      reps: "12-15",
      load: "7.5-12.5 kg",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 7.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Bench at 45-60 deg (NEVER 30 deg); full stretched curl",
      pairHint: "Antagonist pair: alternate with EZ-Bar Skullcrusher",
      swap: {
        name: "Cable Rope Hammer Curl (2:1)",
        sets: 2,
        reps: "12-15",
        load: "24-30 kg stack",
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
      },
    },
  ],
  lower_b: [
    {
      id: "cg_b2_hip_thrust",
      progressKey: "cg_bench_hip_thrust",
      name: "Barbell Bench Hip Thrust (Heavy)",
      muscleGroup: "Glutes (Heavy Overload)",
      sets: 2,
      reps: "6-10",
      load: "60-100 kg (Pad/Mat)",
      restSec: 120,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 65,
      stepKg: 5,
      maxRepsRegular: 10,
      maxRepsLowTime: 12,
      cue: "Upper back on bench, folded mat across hips, 1s hard lockout at top",
      swap: {
        name: "DB Bench Hip Thrust (25 kg / 1-Leg)",
        sets: 2,
        reps: "12-15",
        load: "25 kg DB / 1-Leg",
        trackLoad: true,
        defaultWeightKg: 25,
        stepKg: 2.5,
      },
    },
    {
      id: "cg_b2_sumo",
      progressKey: "cg_sumo_squat",
      name: "Elevated DB Sumo Squat",
      muscleGroup: "Adductors + Quads + Glutes",
      sets: 2,
      reps: "10-15",
      load: "20-25 kg DB (3s Lower)",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 22.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Stand on two plates/steps for deep ROM, toes 30 deg out; warm hips first",
      swap: {
        name: "Single-Leg Controlled Leg Press",
        sets: 2,
        reps: "8-12/leg",
        load: "42-66 kg stack",
        trackLoad: true,
        defaultWeightKg: 48,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_lying_curl",
      progressKey: "cg_lying_db_curl",
      name: "Lying DB Hamstring Curl",
      muscleGroup: "Hamstrings (Flexion)",
      sets: 2,
      reps: "12-15",
      load: "10-17.5 kg DB",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 12.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Clamp DB cleanly between feet on bench; trains short head RDL misses",
      swap: {
        name: "Barbell RDL (Straps On)",
        sets: 2,
        reps: "8-12",
        load: "50-75 kg",
        trackLoad: true,
        isBarbellCompound: true,
        defaultWeightKg: 55,
        stepKg: 5,
      },
    },
    {
      id: "cg_b2_stepup",
      progressKey: "cg_stepup",
      name: "Controlled Step-Up (3s Step-Down)",
      muscleGroup: "Quads + Knee Health",
      sets: 2,
      reps: "10-15/leg",
      load: "10-15 kg DBs",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 10,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "NO Reverse Lunges - slow 3s step-down bulletproofs knees & patellar tendons",
      swap: {
        name: "Single-Leg Extension",
        sets: 2,
        reps: "12-15/leg",
        load: "18-30 kg stack",
        trackLoad: true,
        defaultWeightKg: 24,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_farmer",
      progressKey: "cg_farmer_walk",
      name: "Heavy Farmer Walk / DB Shrugs (Straps)",
      muscleGroup: "Traps + Forearms + Core",
      sets: 2,
      reps: "45s",
      load: "25 kg / hand",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 25,
      stepKg: 2.5,
      timeBased: true,
      cue: "Covers traps, grip & core bracing without pinching palm calluses",
      swap: {
        name: "Standing Calf Raise",
        sets: 2,
        reps: "12-15",
        load: "36-60 kg stack",
        trackLoad: true,
        defaultWeightKg: 42,
        stepKg: 6,
      },
    },
    {
      id: "cg_b2_calf_b",
      progressKey: "cg_calf_raise",
      name: "Standing Calf Raise",
      muscleGroup: "Calves",
      sets: 2,
      reps: "12-15",
      load: "36-60 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 42,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "2s bottom stretch for ankle resilience",
      swap: {
        name: "Single-Leg BW Calf Raise",
        sets: 2,
        reps: "15/leg",
        load: "Bodyweight",
        bodyweightOnly: true,
        cue: "Full heel drop on block",
      },
    },
    {
      id: "cg_b2_pallof",
      progressKey: "cg_pallof",
      name: "Cable Pallof Press (Anti-Rotation)",
      muscleGroup: "Core (Bracing)",
      sets: 2,
      reps: "12-15/side",
      load: "12-24 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 18,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "Press straight out & hold 2s/rep; trunk stability for Badminton & heavy carries",
      swap: {
        name: "Kneeling Cable Crunch",
        sets: 2,
        reps: "12-15",
        load: "24-42 kg stack",
        trackLoad: true,
        defaultWeightKg: 30,
        stepKg: 6,
        cue: "Controlled rib-to-pelvis curl",
      },
    },
  ],
  ul_combo_a: [
    {
      id: "cg_b2_bench",
      progressKey: "cg_bench_heavy",
      blockSection: "upper",
      name: "Flat Barbell Bench Press (Strength)",
      muscleGroup: "Chest",
      sets: 3,
      reps: "5-8",
      load: "55-90 kg",
      restSec: 180,
      trackBench: true,
      trackLoad: true,
      isBarbellCompound: true,
      isPrimaryAnchor: true,
      defaultWeightKg: 60,
      stepKg: 5,
      maxRepsRegular: 8,
      maxRepsLowTime: 10,
      cue: "Weekend Block 2 Bench anchor; mandatory spotter >= 80 kg",
      swap: { name: "Flat DB Press (Pause)", sets: 2, reps: "8-12", load: "20-25 kg", trackLoad: true, defaultWeightKg: 22.5, stepKg: 2.5, cue: "2s bottom pause" },
    },
    {
      id: "cg_b2_bb_row",
      progressKey: "cg_bb_row",
      blockSection: "upper",
      name: "Barbell Bent-Over Row (Straps)",
      muscleGroup: "Mid/Upper Back",
      sets: 2,
      reps: "8-12",
      load: "45-65 kg",
      restSec: 120,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 50,
      stepKg: 5,
      maxRepsRegular: 12,
      cue: "Straps on, 45 deg hinge, pull to ribs",
      swap: { name: "Seated Cable Row (Neutral, Straps)", sets: 2, reps: "8-12", load: "42-54 kg stack", trackLoad: true, defaultWeightKg: 42, stepKg: 6, cue: "Tall chest" },
    },
    {
      id: "cg_b2_1arm_pd",
      progressKey: "cg_1arm_pd",
      blockSection: "upper",
      name: "1-Arm Cable Lat Pulldown (Straps)",
      muscleGroup: "Lats",
      sets: 2,
      reps: "10-12/arm",
      load: "24-36 kg stack",
      restSec: 75,
      trackLoad: true,
      defaultWeightKg: 24,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Full top stretch; drive elbow cleanly to hip",
      swap: { name: "Lat Pulldown (Wide/Med, Straps)", sets: 2, reps: "8-12", load: "42-54 kg stack", trackLoad: true, defaultWeightKg: 48, stepKg: 6, cue: "Thumbless grip + straps" },
    },
    {
      id: "cg_b2_preacher",
      progressKey: "cg_preacher_curl",
      blockSection: "upper",
      name: "Preacher EZ-Bar Curl",
      muscleGroup: "Biceps (Peak)",
      sets: 2,
      reps: "12-15",
      load: "15-25 kg",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 20,
      stepKg: 5,
      maxRepsRegular: 15,
      cue: "Strict elbow on pad; zero swing",
      swap: { name: "Incline DB Curl (45-60 deg)", sets: 2, reps: "12-15", load: "7.5-12.5 kg", trackLoad: true, defaultWeightKg: 7.5, stepKg: 2.5, cue: "45-60 deg bench only" },
    },
    {
      id: "cg_b2_leg_ext_prime",
      progressKey: "cg_leg_ext",
      blockSection: "lower",
      name: "Leg Extension (2 Prime Sets)",
      muscleGroup: "Quads",
      sets: 2,
      reps: "12-15",
      load: "36-54 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 42,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "Prime knees before Bulgarian Split Squats",
      swap: { name: "Wall Sit Occlusion", sets: 2, reps: "45s", load: "Bodyweight", bodyweightOnly: true, cue: "Hands near knees OK" },
    },
    {
      id: "cg_b2_bss",
      progressKey: "cg_bss",
      blockSection: "lower",
      name: "DB Bulgarian Split Squat (Front-Foot Focus)",
      muscleGroup: "Quads + Glutes + Balance",
      sets: 2,
      reps: "8-12/leg",
      load: "10-17.5 kg DBs",
      restSec: 120,
      trackLoad: true,
      defaultWeightKg: 12.5,
      stepKg: 2.5,
      maxRepsRegular: 12,
      cue: "Block 2 only; slight forward torso lean, stop on psoas pinch",
      swap: { name: "Single-Leg Controlled Leg Press", sets: 2, reps: "8-12/leg", load: "42-66 kg stack", trackLoad: true, defaultWeightKg: 48, stepKg: 6, cue: "Zero lower-back shear" },
    },
    {
      id: "cg_b2_sl_press",
      progressKey: "cg_sl_leg_press",
      blockSection: "lower",
      name: "Single-Leg Controlled Leg Press",
      muscleGroup: "Quads (Unilateral)",
      sets: 2,
      reps: "8-12/leg",
      load: "42-66 kg stack",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 48,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Smooth unilateral drive without pelvis tuck",
      swap: { name: "Controlled Leg Press", sets: 2, reps: "8-12", load: "84-132 kg stack", trackLoad: true, defaultWeightKg: 96, stepKg: 6, cue: "Even foot drive" },
    },
  ],
  ul_combo_b: [
    {
      id: "cg_b2_db_ohp",
      progressKey: "cg_db_ohp",
      blockSection: "upper",
      name: "Seated DB Overhead Press (75-80 deg)",
      muscleGroup: "Shoulders",
      sets: 2,
      reps: "6-10",
      load: "15-22.5 kg",
      restSec: 120,
      trackLoad: true,
      defaultWeightKg: 17.5,
      stepKg: 2.5,
      maxRepsRegular: 10,
      cue: "Always before heavy posterior work",
      swap: { name: "Half-Kneeling 2:1 Cable Shoulder Press", sets: 2, reps: "8-12/arm", load: "18-30 kg stack", trackLoad: true, defaultWeightKg: 18, stepKg: 6, cue: "Ribs stacked" },
    },
    {
      id: "cg_b2_lat_wide",
      progressKey: "cg_lat_pd_wide",
      blockSection: "upper",
      name: "Lat Pulldown (Wide/Med, Straps)",
      muscleGroup: "Lats",
      sets: 2,
      reps: "8-12",
      load: "42-54 kg stack",
      restSec: 90,
      trackLoad: true,
      defaultWeightKg: 48,
      stepKg: 6,
      maxRepsRegular: 12,
      cue: "Thumbless grip + straps",
      swap: { name: "1-Arm Cable Lat Pulldown (Straps)", sets: 2, reps: "10-12/arm", load: "24-36 kg stack", trackLoad: true, defaultWeightKg: 24, stepKg: 6, cue: "Full lat length" },
    },
    {
      id: "cg_b2_db_fly",
      progressKey: "cg_db_fly",
      blockSection: "upper",
      name: "Flat / Low-Incline DB Fly (15-30 deg)",
      muscleGroup: "Chest Iso",
      sets: 2,
      reps: "12-15",
      load: "10-17.5 kg DBs",
      restSec: 75,
      trackLoad: true,
      defaultWeightKg: 12.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Bilateral DB fly; soft elbows, stop stretch at torso level",
      swap: { name: "Incline DB Press (Strength 6-10)", sets: 2, reps: "6-10", load: "20-25 kg", trackLoad: true, defaultWeightKg: 22.5, stepKg: 2.5, cue: "2s bottom pause" },
    },
    {
      id: "cg_b2_rear_fly",
      progressKey: "cg_rear_fly",
      blockSection: "upper",
      name: "Bent-Over DB Rear Delt Fly",
      muscleGroup: "Rear Delts",
      sets: 2,
      reps: "12-15",
      load: "5-7.5 kg DBs",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 7.5,
      stepKg: 2.5,
      maxRepsRegular: 15,
      cue: "Soft elbows, wide sweep without upper-trap shrug",
      swap: { name: "Rope Face Pull (Posture)", sets: 2, reps: "12-15", load: "18-30 kg stack", trackLoad: true, defaultWeightKg: 18, stepKg: 6, cue: "Pull to eyes" },
    },
    {
      id: "cg_b2_bb_rdl",
      progressKey: "cg_bb_rdl",
      blockSection: "lower",
      name: "Barbell RDL (Straps On)",
      muscleGroup: "Hamstrings",
      sets: 2,
      reps: "6-10",
      load: "50-75 kg",
      restSec: 120,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 55,
      stepKg: 5,
      maxRepsRegular: 10,
      maxRepsLowTime: 10,
      cue: "Bar shaves thighs; straps on",
      swap: { name: "Lying DB Hamstring Curl", sets: 2, reps: "12-15", load: "12.5-17.5 kg DB", trackLoad: true, defaultWeightKg: 12.5, stepKg: 2.5, cue: "Clamp DB cleanly" },
    },
    {
      id: "cg_b2_hip_thrust",
      progressKey: "cg_bench_hip_thrust",
      blockSection: "lower",
      name: "Barbell Bench Hip Thrust (Heavy)",
      muscleGroup: "Glutes (Heavy Overload)",
      sets: 2,
      reps: "6-10",
      load: "60-100 kg (Pad/Mat)",
      restSec: 120,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 65,
      stepKg: 5,
      maxRepsRegular: 10,
      cue: "Folded mat across hips, chin tucked, 1s top lockout",
      swap: { name: "Floor DB Glute Bridge (25 kg)", sets: 2, reps: "12-15", load: "25 kg DB", trackLoad: true, defaultWeightKg: 25, stepKg: 2.5, cue: "Zero hip-flexor pinch" },
    },
    {
      id: "cg_b2_calf_ul",
      progressKey: "cg_calf_raise",
      blockSection: "lower",
      name: "Standing Calf Raise",
      muscleGroup: "Calves",
      sets: 2,
      reps: "12-15",
      load: "36-60 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 42,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "2s bottom stretch for ankle resilience",
      swap: { name: "Single-Leg BW Calf Raise", sets: 2, reps: "15/leg", load: "Bodyweight", bodyweightOnly: true, cue: "Slow full range" },
    },
  ],
  full_body_plus: [
    {
      id: "cg_b2_bench_vol",
      progressKey: "cg_bench_vol",
      name: "Flat Barbell Bench (Clean Volume)",
      muscleGroup: "Chest",
      sets: 2,
      reps: "10-12",
      load: "50-65 kg",
      restSec: 120,
      trackBench: true,
      trackLoad: true,
      isBarbellCompound: true,
      defaultWeightKg: 50,
      stepKg: 5,
      maxRepsRegular: 12,
      cue: "Day 5 Block 2 clean volume touch; never corrupts Heavy Bench records",
      swap: { name: "Flat / Low-Incline DB Fly (15-30 deg)", sets: 2, reps: "12-15", load: "10-17.5 kg DBs", trackLoad: true, defaultWeightKg: 12.5, stepKg: 2.5, cue: "Bilateral DB stretch; stop at torso level" },
    },
    {
      id: "cg_b2_lat_cable",
      progressKey: "cg_lat_cable",
      name: "Cable Lateral Raise (2:1)",
      muscleGroup: "Side Delts",
      sets: 2,
      reps: "12-15/arm",
      load: "12 kg stack",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 12,
      stepKg: 6,
      maxRepsRegular: 15,
      cue: "Constant bottom tension; steady eccentric",
      swap: { name: "DB Lateral Raise (3s Lower)", sets: 2, reps: "12-15", load: "7.5-10 kg DBs", trackLoad: true, defaultWeightKg: 7.5, stepKg: 2.5, cue: "Soft elbows" },
    },
    {
      id: "cg_b2_preacher_fb",
      progressKey: "cg_preacher_curl",
      name: "Preacher EZ-Bar Curl",
      muscleGroup: "Biceps (Peak)",
      sets: 2,
      reps: "12-15",
      load: "15-25 kg",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 20,
      stepKg: 5,
      maxRepsRegular: 15,
      cue: "Strict elbow-on-pad curl",
      swap: { name: "Cable Rope Hammer Curl (2:1)", sets: 2, reps: "12-15", load: "24-30 kg stack", trackLoad: true, defaultWeightKg: 24, stepKg: 6, cue: "Neutral grip" },
    },
    {
      id: "cg_b2_skull_fb",
      progressKey: "cg_skullcrusher",
      name: "EZ-Bar Lying Skullcrusher",
      muscleGroup: "Triceps Long Head",
      sets: 2,
      reps: "12-15",
      load: "15-25 kg",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 20,
      stepKg: 5,
      maxRepsRegular: 15,
      cue: "Angle upper arms slightly back for long-head stretch",
      swap: { name: "Cable Rope Pushdown (2:1)", sets: 2, reps: "12-15", load: "24-36 kg stack", trackLoad: true, defaultWeightKg: 24, stepKg: 6, cue: "Flare rope cleanly" },
    },
    {
      id: "cg_b2_farmer_fb",
      progressKey: "cg_farmer_walk",
      name: "Heavy Farmer Walk / DB Shrugs (Straps)",
      muscleGroup: "Traps + Forearms + Core",
      sets: 2,
      reps: "45s",
      load: "25 kg / hand",
      restSec: 60,
      trackLoad: true,
      defaultWeightKg: 25,
      stepKg: 2.5,
      timeBased: true,
      cue: "Tall posture, straps on; zero callus pinch",
      swap: { name: "Standing Calf Raise", sets: 2, reps: "12-15", load: "36-60 kg stack", trackLoad: true, defaultWeightKg: 42, stepKg: 6, cue: "2s stretch at bottom" },
    },
  ],
};

export function normalizeGateRankInput(raw: string | undefined): GateRankId {
  if (raw === "regular" || raw === "express_2x" || raw === "low_mana_rir2") {
    return raw;
  }
  if (raw === "low_time_2x" || raw === "floor_5m" || raw === "express_25m") {
    return "express_2x";
  }
  return "regular";
}

function formatModeReps(
  baseReps: string,
  gateRank: GateRankId,
  regCap: number,
  _lowCap: number,
  _isBarbellCompound?: boolean,
  isTimeBased?: boolean
): string {
  if (isTimeBased) return baseReps;
  const suffixMatch = baseReps.match(/(\/(?:arm|leg|side|dir))$/i);
  const suffix = suffixMatch ? suffixMatch[1] : "";
  const rawBand = suffix ? baseReps.slice(0, -suffix.length).trim() : baseReps.trim();
  const baseBand =
    /^\d+-\d+$/.test(rawBand)
      ? `${rawBand}${suffix}`
      : regCap === 8
        ? `5-8${suffix}`
        : regCap === 10
          ? `6-10${suffix}`
          : regCap === 12
            ? `8-12${suffix}`
            : `12-15${suffix}`;

  if (gateRank === "regular") {
    return baseBand;
  }
  if (gateRank === "low_mana_rir2") {
    const recoveryBand = regCap === 8 ? `5-8${suffix}` : regCap === 10 ? `6-10${suffix}` : regCap === 12 ? `8-12${suffix}` : `10-12${suffix}`;
    return `${recoveryBand} · RIR 2-3`;
  }
  return `${baseBand} · RIR 1-2`;
}

export function inferExerciseMetadata(
  ex: ExerciseSpec,
  arena: ArenaId = "cg_gym"
): {
  equipmentType: EquipmentType;
  arenaMaxKg: number | null;
  highFailureRisk: boolean;
  isPrimaryCompound: boolean;
  patternGroup: string;
  guardBadge: string;
  muscleCredits: Partial<Record<MuscleBucket, number>>;
} {
  const key = ex.progressKey ?? ex.id;
  const lowerName = ex.name.toLowerCase();
  const equipmentType: EquipmentType =
    ex.equipmentType ??
    (ex.isBarbellCompound || /barbell|ez-bar|ez bar/i.test(ex.name)
      ? "barbell_20kg"
      : ex.bodyweightOnly
        ? /plate|weighted/i.test(ex.load)
          ? "bw_weighted"
          : "bw_only"
        : /2:1|cable|pulldown|face pull|pallof/i.test(ex.name + " " + ex.load)
          ? "cable_2to1"
          : /leg press|leg ext|calf|seated cable row|lat pulldown/i.test(ex.name)
            ? "machine"
            : /1-arm|goblet|sumo|curl.*db|shoulder/i.test(ex.name) &&
                !/db ohp|db press|flat db|incline db|lateral|rear delt|farmer|bench|bss|step-up/i.test(ex.name)
              ? "dumbbell_single"
              : /db|dumbbell|suitcase|carry-on|bag/i.test(ex.name + " " + ex.load)
                ? "dumbbell_pair"
                : "bw_only");

  const arenaMaxKg =
    ex.arenaMaxKg !== undefined
      ? ex.arenaMaxKg
      : equipmentType === "dumbbell_pair" || equipmentType === "dumbbell_single"
        ? arena === "cg_gym"
          ? 25
          : arena === "home_zero"
            ? 3
            : 20
        : null;

  const isPrimaryCompound =
    ex.isPrimaryCompound ??
    Boolean(
      ex.isBarbellCompound ||
        ex.trackBench ||
        /goblet|sumo|bss|bulgarian|leg press|ohp|press|row|pulldown|hip thrust/i.test(ex.name)
    );

  const highFailureRisk =
    ex.highFailureRisk ??
    Boolean(
      ex.isBarbellCompound ||
        /bench dip|bulgarian|goblet|sumo|leg press|hip thrust|ohp|press/i.test(ex.name)
    );

  const guardBadge =
    ex.guardBadge ??
    (ex.trackBench && key === "cg_bench_heavy"
      ? "SPOTTER >=80kg · Pause chest"
      : /incline db curl|incline.*curl/i.test(ex.name)
        ? "45-60 DEG ONLY · NEVER 30"
        : /bench dip/i.test(ex.name)
          ? "90 DEG STOP · Torso upright"
          : /hip thrust/i.test(ex.name)
            ? "PAD/MAT ON HIPS · Chin tucked"
            : /sumo/i.test(ex.name)
              ? "WARM HIPS · Toes 30 deg"
              : /bulgarian|bss/i.test(ex.name)
                ? "BLOCK 2 ONLY · Slight lean"
                : /hm_door_row/i.test(key)
                  ? "ANCHOR HINGE SIDE · Pull into jamb"
                  : /straps/i.test(lowerName + " " + (ex.cue ?? ""))
                    ? "STRAPS ON · Protect calluses"
                    : /ohp/i.test(lowerName)
                      ? "75-80 DEG BENCH · Ribs down"
                      : /swim/i.test(lowerName)
                        ? "LIFT BEFORE SWIM · Nasal pace"
                        : /step-up|stepup/i.test(lowerName)
                          ? "3s STEP-DOWN · NO reverse lunges"
                          : /leg ext/i.test(lowerName)
                            ? "PRIME KNEES FIRST · Smooth ROM"
                            : "CONTROLLED ECCENTRIC · >= RIR 1-2");

  const mg = ex.muscleGroup.toLowerCase();
  const credits: Partial<Record<MuscleBucket, number>> = { ...(ex.muscleCredits ?? {}) };
  if (Object.keys(credits).length === 0) {
    if (mg.includes("upper chest") || mg.includes("chest")) {
      credits.chest = 1;
      if (/press|bench|push-up/i.test(lowerName)) {
        credits.triceps = 0.5;
        credits.side_delts = 0.25;
      }
    }
    if (mg.includes("mid/upper back") || mg.includes("mid-back") || mg.includes("back") || mg.includes("lats")) {
      credits.back = 1;
      credits.biceps = 0.5;
      credits.rear_delts = 0.25;
    }
    if (mg.includes("shoulders") || mg.includes("side delt")) {
      credits.side_delts = 1;
      if (/ohp|press/i.test(lowerName)) {
        credits.triceps = 0.5;
      }
    }
    if (mg.includes("rear delt")) {
      credits.rear_delts = 1;
      credits.back = Math.max(credits.back ?? 0, 0.25);
    }
    if (mg.includes("quads")) {
      credits.quads = 1;
      if (/press|squat|bss|bulgarian/i.test(lowerName)) {
        credits.glutes = 0.5;
      }
    }
    if (mg.includes("hamstrings")) {
      credits.hamstrings = 1;
      if (/rdl/i.test(lowerName)) {
        credits.glutes = Math.max(credits.glutes ?? 0, 0.5);
      }
    }
    if (mg.includes("glutes")) {
      credits.glutes = 1;
      if (/thrust|bridge/i.test(lowerName)) {
        credits.hamstrings = Math.max(credits.hamstrings ?? 0, 0.25);
      }
    }
    if (mg.includes("adductors")) {
      credits.quads = Math.max(credits.quads ?? 0, 1);
      credits.glutes = Math.max(credits.glutes ?? 0, 0.5);
    }
    if (mg.includes("biceps")) {
      credits.biceps = 1;
    }
    if (mg.includes("triceps")) {
      credits.triceps = 1;
      if (/dip/i.test(lowerName)) {
        credits.chest = Math.max(credits.chest ?? 0, 0.5);
      }
    }
    if (mg.includes("calves") || mg.includes("core") || mg.includes("traps")) {
      credits.core_calves = 1;
    }
  }

  const patternGroup =
    ex.patternGroup ??
    (key.includes("bench") || lowerName.includes("push") || lowerName.includes("fly")
      ? "horizontal_push"
      : lowerName.includes("ohp") || (lowerName.includes("press") && mg.includes("shoulder"))
        ? "vertical_push"
        : lowerName.includes("pulldown") || lowerName.includes("row")
          ? "upper_pull"
          : lowerName.includes("squat") || lowerName.includes("leg press") || lowerName.includes("leg ext") || lowerName.includes("step-up")
            ? "quad_dominant"
            : lowerName.includes("rdl") || lowerName.includes("thrust") || lowerName.includes("bridge") || lowerName.includes("hamstring")
              ? "posterior_chain"
              : "isolation_accessory");

  return {
    equipmentType,
    arenaMaxKg,
    highFailureRisk,
    isPrimaryCompound,
    patternGroup,
    guardBadge: guardBadge.slice(0, 42),
    muscleCredits: credits,
  };
}

export function getAllWorkoutCatalogSpecs(): Array<{ arena: ArenaId; split: SplitId; block: MesocycleBlockId; ex: ExerciseSpec }> {
  const out: Array<{ arena: ArenaId; split: SplitId; block: MesocycleBlockId; ex: ExerciseSpec }> = [];
  for (const arena of Object.keys(WORKOUT_MATRIX) as ArenaId[]) {
    for (const split of Object.keys(WORKOUT_MATRIX[arena]) as SplitId[]) {
      for (const ex of WORKOUT_MATRIX[arena][split]) {
        out.push({ arena, split, block: "block_1", ex });
      }
    }
  }
  for (const split of Object.keys(CG_BLOCK_2_MATRIX) as SplitId[]) {
    const list = CG_BLOCK_2_MATRIX[split];
    if (list) {
      for (const ex of list) {
        out.push({ arena: "cg_gym", split, block: "block_2", ex });
      }
    }
  }
  return out;
}

export function getPrescribedWorkout(
  arena: ArenaId,
  split: SplitId,
  gateRank: GateRankId | string,
  mesocycleBlock: MesocycleBlockId = "block_1"
): ExerciseSpec[] {
  const arenaMap = WORKOUT_MATRIX[arena] ?? WORKOUT_MATRIX.cg_gym;
  const raw = split as string;
  const safeSplit: SplitId =
    raw === "push"
      ? "upper_a"
      : raw === "pull"
        ? "upper_b"
        : raw === "legs"
          ? "lower_a"
          : raw === "pool_steps"
            ? "cardio_pool"
            : split;

  const normRank = normalizeGateRankInput(gateRank as string);
  const blockOverride =
    arena === "cg_gym" && mesocycleBlock === "block_2"
      ? CG_BLOCK_2_MATRIX[safeSplit]
      : undefined;
  const rawList: ExerciseSpec[] = blockOverride ?? arenaMap[safeSplit] ?? arenaMap.upper_a;
  const isCardio = safeSplit === "cardio_pool";
  const list: ExerciseSpec[] =
    normRank === "express_2x" && !isCardio && rawList.length > 4
      ? rawList.slice(0, 4)
      : rawList;

  return list.map((ex) => {
    const meta = inferExerciseMetadata(ex, arena);
    const lowNum = parseMinRepTarget(ex.reps);
    const highNum = ex.maxRepsRegular ?? (lowNum <= 8 ? 8 : lowNum <= 10 ? 10 : lowNum <= 12 ? 12 : 15);
    const defaultRegularSets = isCardio ? ex.sets : Math.min(3, ex.sets || 2);
    const scaledSets = isCardio
      ? ex.sets
      : normRank === "regular"
        ? defaultRegularSets
        : 2;
    const progression: ProgressionProfile = ex.progression ?? {
      repRange: [lowNum, Math.max(lowNum, highNum)],
      targetSets: scaledSets,
      equipmentType: meta.equipmentType,
      arenaMaxKg: meta.arenaMaxKg,
      stepKg: ex.stepKg ?? 2.5,
      isPrimaryCompound: meta.isPrimaryCompound,
      highFailureRisk: meta.highFailureRisk,
    };

    const prereqGuard =
      ex.prereqGuard ??
      (ex.id.includes("leg_press")
        ? {
            requiresAnyKeys: ["cg_leg_ext", "cg_leg_ext_prime", "cg_b2_leg_ext", "cg_b2_leg_ext_prime"],
            message: "Prime knees on Leg Extension (or Ham Curl) before heavy Leg Press",
          }
        : ex.id.includes("goblet_squat") || ex.id.includes("bss")
          ? {
              requiresAnyKeys: [
                "cg_leg_ext",
                "cg_leg_ext_prime",
                "cg_b2_leg_ext",
                "cg_b2_leg_ext_prime",
                "cg_lying_db_curl",
              ],
              message: "Run 2 light Leg Extension prime sets before deep split/goblet squats",
            }
          : ex.id.includes("swim")
            ? {
                warnsIfBeforeKeys: ["upper_a", "lower_a", "upper_b", "lower_b", "ul_combo_a", "ul_combo_b"],
                message: "Jagdish Rule: Lift weights BEFORE pool swim",
              }
            : undefined);

    if (isCardio) {
      return {
        ...ex,
        ...meta,
        progression,
        prereqGuard,
      };
    }

    const regCap = ex.maxRepsRegular ?? 15;
    const lowCap = ex.maxRepsLowTime ?? regCap;
    const scaledReps = formatModeReps(
      ex.reps,
      normRank,
      regCap,
      lowCap,
      ex.isBarbellCompound,
      ex.timeBased
    );

    const isSwapTimeBased = /\d+s\b|\bmin\b/i.test(ex.swap.reps);
    const scaledSwapReps = formatModeReps(
      ex.swap.reps,
      normRank,
      regCap,
      lowCap,
      ex.swap.isBarbellCompound,
      isSwapTimeBased
    );

    return {
      ...ex,
      ...meta,
      progression,
      prereqGuard,
      sets: scaledSets,
      reps: scaledReps,
      swap: {
        ...ex.swap,
        sets: scaledSets,
        reps: scaledSwapReps,
      },
    };
  });
}


export interface WarmupDrill {
  id: string;
  name: string;
  durationOrReps: string;
  cue: string;
}

export function getSplitWarmupRoutine(splitId: string): WarmupDrill[] {
  const id = String(splitId || "").toLowerCase();
  if (id === "ul_combo_a" || id === "ul_combo_b") {
    return [
      {
        id: "wu_hybrid_march",
        name: "Incline Walk / Bike Primer",
        durationOrReps: "90 sec",
        cue: "Settle steady nasal breathing and raise tissue temp before hybrid lifts",
      },
      {
        id: "wu_hybrid_9090",
        name: "90/90 Hip Capsule + Thoracic Open Book",
        durationOrReps: "6 / side",
        cue: "Unlock upper-back extension and hip capsule cleanly before compound work",
      },
      {
        id: "wu_hybrid_wallslide",
        name: "Wall Slides + Prone Y-T-W",
        durationOrReps: "10 reps",
        cue: "Pack shoulder blades smoothly downward; zero neck tension",
      },
      {
        id: "wu_hybrid_legext",
        name: "Leg Extension + Glute Bridge Primer",
        durationOrReps: "12 + 10 reps",
        cue: "Light knee-tendon grease before heavy leg press, squats, or RDL",
      },
    ];
  }

  if (id === "lower_a" || id === "lower_b") {
    const drills: WarmupDrill[] = [
      {
        id: "wu_lower_march",
        name: "Brisk Incline March / Bike",
        durationOrReps: "2 min",
        cue: "Easy nasal pace to raise core & knee joint temp before loading",
      },
      {
        id: "wu_lower_9090",
        name: "90/90 Hip Capsule Switches",
        durationOrReps: "8 / side",
        cue: "Slow controlled internal + external hip rotation with tall chest",
      },
      {
        id: "wu_lower_ankle",
        name: "Knee-Over-Toe Ankle Rocks",
        durationOrReps: "10 / side",
        cue: "Keep heel flat on floor to open dorsiflexion for presses & step-downs",
      },
      {
        id: "wu_lower_bridge",
        name: "Glute Bridge w/ 2s Squeeze",
        durationOrReps: "10 reps",
        cue: "Tuck ribs down and drive through heels before first compound set",
      },
    ];
    if (id === "lower_b") {
      drills.push({
        id: "wu_lowerb_legext",
        name: "2 Light Leg Extension Prime Sets",
        durationOrReps: "2 x 12-15 @ 24-30 kg",
        cue: "Warm patellar tendon before hip thrust & lying hamstring curl",
      });
    }
    return drills;
  }

  if (id === "cardio_pool") {
    return [
      {
        id: "wu_cardio_walk",
        name: "Easy Brisk Walk Primer",
        durationOrReps: "2 min",
        cue: "Relax shoulders and settle into Zone-2 nasal breathing rhythm",
      },
      {
        id: "wu_cardio_swings",
        name: "Leg Swings (Front + Side)",
        durationOrReps: "10 / leg",
        cue: "Light support on wall/rail; smooth hip pendulum without forcing height",
      },
      {
        id: "wu_cardio_calves",
        name: "Calf Pumps + Ankle Circles",
        durationOrReps: "15 reps",
        cue: "Warm Achilles & ankles before jogging strides or pool kick sets",
      },
    ];
  }

  if (id === "upper_a" || id === "upper_b" || id === "full_body_plus") {
    return [
      {
        id: "wu_upper_slides",
        name: "Wall Slides + Prone Y-T-W",
        durationOrReps: "12 reps",
        cue: "Glide shoulder blades cleanly without bands or shrugging",
      },
      {
        id: "wu_upper_circles",
        name: "Slow Controlled Arm Circles + Floor Bench Stretch",
        durationOrReps: "10 / dir",
        cue: "Open thoracic spine and anterior shoulder softly before pressing",
      },
      {
        id: "wu_upper_er",
        name: "Light 2.5 kg Side-Lying / Cable External Rotation",
        durationOrReps: "10 / side",
        cue: "Prime rotator cuff gently before heavy bench or DB OHP",
      },
      {
        id: "wu_upper_tspine",
        name: "Cat-Camel / Open Book T-Spine",
        durationOrReps: "6 / side",
        cue: "Unlock upper-back arch so shoulders pack safely on bench & OHP",
      },
    ];
  }

  return [
    {
      id: "wu_gen_march",
      name: "Light March + Open Book Reach",
      durationOrReps: "90 sec",
      cue: "Raise body temp gently before picking up first weight",
    },
    {
      id: "wu_gen_hips",
      name: "World's Greatest Stretch",
      durationOrReps: "4 / side",
      cue: "Long lunge + gentle chest rotation toward front knee",
    },
    {
      id: "wu_gen_glute",
      name: "Wall Slides + Glute Bridges",
      durationOrReps: "10 + 10 reps",
      cue: "Wake up upper back and hips cleanly in 90 seconds",
    },
  ];
}

export interface WarmupSetSpec {
  id: string;
  label: string;
  pct: number;
  weightKg: number;
  reps: number;
  restSec: number;
}

export function parseMinRepTarget(reps: string): number {
  const m = String(reps || "").match(/\d+/);
  return m ? Math.max(1, Number(m[0])) : 8;
}

export function computeWarmupSets(
  workingWeightKg: number,
  isCompound: boolean,
  opts?: { stepKg?: number; isBarbell?: boolean }
): WarmupSetSpec[] {
  if (!isCompound || !Number.isFinite(workingWeightKg) || workingWeightKg <= 20) {
    return [];
  }
  const isBarbell = opts?.isBarbell ?? true;
  const step = isBarbell ? 5 : Math.max(1, opts?.stepKg ?? 5);
  const minKg = isBarbell ? 20 : step === 6 ? 18 : Math.max(10, step);

  if (workingWeightKg <= minKg) {
    return [];
  }

  const snap = (raw: number) => {
    const snapped = minKg + Math.round((raw - minKg) / step) * step;
    return Math.min(workingWeightKg - step, Math.max(minKg, snapped));
  };

  const candidates = [
    { pct: 50, reps: 8, restSec: 45 },
    { pct: 70, reps: 5, restSec: 60 },
    ...(workingWeightKg >= 50 ? [{ pct: 85, reps: 2, restSec: 90 }] : []),
  ];

  const sets: WarmupSetSpec[] = [];
  if (isBarbell && workingWeightKg >= 40) {
    sets.push({
      id: "w0",
      label: "W0",
      pct: 0,
      weightKg: 20,
      reps: 8,
      restSec: 45,
    });
  }

  let rampedIdx = 0;
  for (const c of candidates) {
    const w = snap((workingWeightKg * c.pct) / 100);
    if (w >= workingWeightKg) continue;
    if (isBarbell && w <= 20 && workingWeightKg >= 40) continue;
    if (sets.length > 0 && w <= sets[sets.length - 1].weightKg) continue;
    rampedIdx += 1;
    sets.push({
      id: `w${rampedIdx}`,
      label: `W${rampedIdx}`,
      pct: c.pct,
      weightKg: w,
      reps: c.reps,
      restSec: c.restSec,
    });
  }
  return sets;
}

export function formatBarbellPlateBreakdown(totalKg: number): string | null {
  if (!Number.isFinite(totalKg) || totalKg < 20) {
    return null;
  }
  if (totalKg === 20) {
    return "Empty Bar";
  }
  let remCents = Math.round(((totalKg - 20) / 2) * 100);
  if (remCents <= 0) {
    return null;
  }
  const plates: number[] = [];
  for (const plate of [20, 15, 10, 5, 2.5, 1.25]) {
    const plateCents = Math.round(plate * 100);
    while (remCents >= plateCents) {
      plates.push(plate);
      remCents -= plateCents;
    }
  }
  if (remCents !== 0 || plates.length === 0) {
    return null;
  }
  return `Bar + ${plates.join("+")}/side`;
}

export function suggestNearestLoadableBarbellKg(targetKg: number): number {
  if (!Number.isFinite(targetKg) || targetKg <= 20) return 20;
  const above = Math.max(0, targetKg - 20);
  const rounded = Math.round(above / 2.5) * 2.5;
  return Math.round((20 + rounded) * 100) / 100;
}
