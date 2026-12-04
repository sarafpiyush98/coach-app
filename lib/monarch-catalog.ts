export * from "./catalog/workouts";
export * from "./catalog/foods";
export * from "./catalog/lore";

import type { ArenaId, SplitId } from "./catalog/workouts";

export function formatSplitTitle(id: SplitId): string {
  if (id === "upper_a") return "Upper A";
  if (id === "lower_a") return "Lower A";
  if (id === "upper_b") return "Upper B";
  if (id === "lower_b") return "Lower B";
  if (id === "ul_combo_a") return "U+L A (Heavy)";
  if (id === "ul_combo_b") return "U+L B (Heavy)";
  if (id === "full_body_plus") return "Full Body +";
  return "Jog & Pool";
}

export function formatArenaTitle(id: ArenaId): string {
  if (id === "cg_gym") return "CG Gym";
  if (id === "home_zero") return "Home";
  return "Hotel";
}
