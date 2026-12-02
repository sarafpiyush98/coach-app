// ============================================================
// 5-STAT ENGINE - Derived from tracked data, no new DB tables
// ============================================================

export interface PlayerStats {
  STR: number; // Strength workouts + PRs
  AGI: number; // Cardio + walks + active minutes
  VIT: number; // Sleep quality + wake consistency + no late eating
  INT: number; // Meal logging + macro accuracy
  DSC: number; // Streaks + combo + completion rate
}

export function getDistributablePoints(
  level: number,
  allocatedPoints: number
): number {
  return Math.max(level * 3 - allocatedPoints, 0);
}

export const STAT_COLORS: Record<keyof PlayerStats, string> = {
  STR: "#EF4444",
  AGI: "#06B6D4",
  VIT: "#22C55E",
  INT: "#1B45D7",
  DSC: "#A855F7",
};
