import type { BossSigilId } from "../../lib/boss-engine";
import type { ArmorBreakTier, BossPhase } from "../../lib/store/types";

export type VfxBurstKind =
  | "set_lock_spark"
  | "slash_burst"
  | "armor_break"
  | "boss_slain"
  | "shadow_arise"
  | "omad_seal"
  | "urge_pulse";

export type VfxTone = "cyan" | "crimson" | "violet" | "gold" | "emerald" | "amber";

export interface VfxEvent {
  id?: string;
  kind: VfxBurstKind;
  tone?: VfxTone;
  originX?: number;
  originY?: number;
  intensity?: number;
  label?: string;
}

export interface BossAuraCanvasProps {
  sigil: BossSigilId;
  phase?: BossPhase;
  armorTier?: ArmorBreakTier;
  armorBroken?: boolean;
  hpPct?: number;
  burstKey?: number;
  size?: number;
  className?: string;
}

export const VFX_MAX_PARTICLES = 64;
