export interface RaidBossDef {
  id: string;
  name: string;
  targetKg: number;
  floorKg: number;
  statusNote: string;
}

export type VesselBossDef = RaidBossDef;

export const VESSEL_BOSSES: VesselBossDef[] = [
  { id: "kasaka_mass", name: "Blue Fang Kasaka", targetKg: 110, floorKg: 114.8, statusNote: "110 kg First Vessel Break" },
  { id: "cerberus_mass", name: "Hellhound Cerberus", targetKg: 105, floorKg: 110, statusNote: "Demon Gate Cut" },
  { id: "igris_mass", name: "Blood-Red Igris", targetKg: 100, floorKg: 105, statusNote: "Two-Digit Breakthrough" },
  { id: "baruka_mass", name: "Ice Elf Baruka", targetKg: 96, floorKg: 100, statusNote: "Sub-100 Red Gate" },
  { id: "baran_mass", name: "Demon King Baran", targetKg: 92, floorKg: 96, statusNote: "Demon Castle 100F" },
  { id: "beru_mass", name: "Ant King Beru", targetKg: 88, floorKg: 92, statusNote: "Final Monarch Vessel" },
];

export const WEIGHT_RAID_BOSSES: RaidBossDef[] = VESSEL_BOSSES;

export interface ShadowPassiveDef {
  id: string;
  name: string;
  role: string;
  trigger: string;
}

/**
 * 6 Canonical Army Shadows (v4.0): Tank permanently purged.
 */
export const SHADOW_PASSIVES: ShadowPassiveDef[] = [
  {
    id: "igris",
    name: "Igris",
    role: "1/wk Phoenix Guard",
    trigger: "Absorbs 1 missed travel/work day cleanly (even checked in the morning)",
  },
  {
    id: "iron",
    name: "Iron",
    role: "Heavy Iron Might",
    trigger: "Scales strength Gate strikes and unlocks safe machine swaps",
  },
  {
    id: "greed",
    name: "Greed",
    role: "OMAD Treasury Seal",
    trigger: "Deals sealed OMAD shadow DMG (2,000-3,200 post-extract) & banks Swiggy Rs",
  },
  {
    id: "kaisel",
    name: "Kaisel",
    role: "Wings of Endurance",
    trigger: "Drives Zone-2 cardio, swim & badminton strikes (+400 to +850 DMG, Swim-Before-Lift gated)",
  },
  {
    id: "vulcan",
    name: "Vulcan",
    role: "Forge Compound Aura",
    trigger: "Amplifies multi-joint barbell & dumbbell compound strikes",
  },
  {
    id: "bellion",
    name: "Bellion",
    role: "PR Crit & 2x PR Slice",
    trigger: "Unlocks at S-Rank or <100 kg; crits verified compound PRs & doubles PR-slice XP",
  },
];

export interface VoiceSentinelDef {
  id: "beru" | "tusk";
  name: string;
  role: string;
  trigger: string;
}

/**
 * System Voice Sentinels (directives / status narration; not collectible passive cards).
 */
export const VOICE_SENTINELS: VoiceSentinelDef[] = [
  {
    id: "beru",
    name: "Beru",
    role: "Recovery Sentinel",
    trigger: "<5.5h sleep, 7d debt, or elevated RHR arms Low-Mana 2 sets @ RIR 2-3",
  },
  {
    id: "tusk",
    name: "Tusk",
    role: "De-Bloat Sentinel",
    trigger: "High-sodium raid +48h triggers 4L water + electrolytes + Zone-2 sweep",
  },
];
