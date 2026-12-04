export interface HunterRank {
  title: string;
  minLevel: number;
  color: string;
  glow: string;
  benefit: string;
}

export const HUNTER_RANKS: HunterRank[] = [
  { title: "E-Rank", minLevel: 1, color: "#94A3B8", glow: "slate", benefit: "System access initialized; Awakened Title active" },
  { title: "D-Rank", minLevel: 5, color: "#00D4FF", glow: "teal", benefit: "Job promotion eligible: Dungeon Striker" },
  { title: "C-Rank", minLevel: 10, color: "#60A5FA", glow: "blue", benefit: "All 4 Iron Trials & Armory consumables live" },
  { title: "B-Rank", minLevel: 18, color: "#818CF8", glow: "indigo", benefit: "Shadow Vanguard / Necromancer gate approaches" },
  { title: "A-Rank", minLevel: 28, color: "#C084FC", glow: "purple", benefit: "High-tier Abyssal Boss & Grade milestones" },
  { title: "S-Rank", minLevel: 40, color: "#FBBF24", glow: "gold", benefit: "Marshal Bellion awakens (2x PR XP slice & PR Crit)" },
  { title: "National Level", minLevel: 55, color: "#F8FAFC", glow: "white", benefit: "Elite S-Rank endurance & Abyssal mastery" },
  { title: "Shadow Monarch", minLevel: 75, color: "#C084FC", glow: "purple", benefit: "Abyssal Cycle command. Maximum System Ascension." },
];

export function getHunterRank(level: number): HunterRank {
  for (let i = HUNTER_RANKS.length - 1; i >= 0; i--) {
    if (level >= HUNTER_RANKS[i].minLevel) return HUNTER_RANKS[i];
  }
  return HUNTER_RANKS[0];
}

export function rankAuraRgb(glowOrTitle: string): string {
  switch ((glowOrTitle ?? "").trim().toLowerCase()) {
    case "teal":
    case "d-rank":
      return "0, 212, 255";
    case "blue":
    case "c-rank":
      return "96, 165, 250";
    case "indigo":
    case "b-rank":
      return "129, 140, 248";
    case "purple":
    case "a-rank":
    case "shadow monarch":
      return "192, 132, 252";
    case "gold":
    case "s-rank":
      return "251, 191, 36";
    case "white":
    case "national level":
      return "248, 250, 252";
    case "slate":
    case "none":
    case "e-rank":
    default:
      return "148, 163, 184";
  }
}
