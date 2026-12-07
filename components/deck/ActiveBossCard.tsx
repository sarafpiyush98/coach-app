"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Swords,
  ChevronDown,
  ChevronUp,
  Sparkles,
  ShieldAlert,
  ShieldCheck,
  Footprints,
  Moon,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { BossAuraCanvas } from "@/components/vfx/BossAuraCanvas";
import { BossLoadoutDrawer } from "@/components/deck/GateCard";
import {
  formatWeaknessTag,
  type BossSigilId,
  type DungeonRaidState,
} from "@/lib/boss-engine";
import type {
  ArmorBreakTier,
  BossPhase,
  FiveMinFloorTrackId,
  MovementKind,
  MovementLogEntry,
} from "@/lib/store/types";
import { emitVfx } from "@/lib/vfx-bus";
import { dispatchCue, haptic } from "@/lib/sounds";

export interface BossSigilProps {
  sigil: BossSigilId;
  size?: number;
  broken?: boolean;
  armorTier?: ArmorBreakTier;
  phase?: BossPhase;
  className?: string;
}

export function BossSigil({
  sigil,
  size = 44,
  broken = false,
  armorTier,
  phase = "ARMORED",
  className = "",
}: BossSigilProps) {
  const isShattered = broken || armorTier === "SHATTERED" || armorTier === "CRACKED";
  const ringStroke = isShattered
    ? "#34d399"
    : phase === "EXECUTION_WINDOW"
      ? "#fde047"
      : phase === "ENRAGED"
        ? "#fb7185"
        : "rgba(var(--sys-rgb), 0.78)";
  const iconStroke = isShattered
    ? "#a7f3d0"
    : phase === "EXECUTION_WINDOW"
      ? "#fef08a"
      : "#fda4af";

  const renderGlyph = () => {
    switch (sigil) {
      case "fang":
        return (
          <>
            <path d="M21 15l5 16 5-16" stroke={iconStroke} strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M33 15l4 16 4-16" stroke={iconStroke} strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M18 42h28" stroke={ringStroke} strokeWidth="1.8" strokeLinecap="round" />
          </>
        );
      case "hound":
        return (
          <>
            <path d="M18 22l7-6 7 5 7-5 7 6-4 18-10 8-10-8z" stroke={iconStroke} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
            <circle cx="26" cy="30" r="2" fill={ringStroke} />
            <circle cx="38" cy="30" r="2" fill={ringStroke} />
          </>
        );
      case "helm":
        return (
          <>
            <path d="M19 36c0-11 5-19 13-19s13 8 13 19l-5 9H24z" stroke={iconStroke} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
            <path d="M32 13v32M22 30h20" stroke={ringStroke} strokeWidth="2" strokeLinecap="round" />
          </>
        );
      case "blade":
        return (
          <>
            <path d="M44 16L22 38M44 16l-3 10M44 16l-10 3" stroke={iconStroke} strokeWidth="2.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M19 33l12 12M16 44l6-6" stroke={ringStroke} strokeWidth="2.2" strokeLinecap="round" />
          </>
        );
      case "anvil":
        return (
          <>
            <path d="M15 26h34l-5 8H21zM24 34l-3 11h22l-3-11" stroke={iconStroke} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
            <path d="M26 20h12" stroke={ringStroke} strokeWidth="2.2" strokeLinecap="round" />
          </>
        );
      case "crown":
        return (
          <>
            <path d="M16 40l3-17 7 8 6-13 6 13 7-8 3 17z" stroke={iconStroke} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
            <path d="M18 45h28" stroke={ringStroke} strokeWidth="2.2" strokeLinecap="round" />
          </>
        );
      case "lightning":
        return (
          <path
            d="M35 13L21 33h11l-3 18 14-20H32z"
            stroke={iconStroke}
            strokeWidth="2.2"
            fill="none"
            strokeLinejoin="round"
          />
        );
      case "wings":
        return (
          <>
            <path d="M32 34L14 19c2 9 7 15 18 22 11-7 16-13 18-22z" stroke={iconStroke} strokeWidth="2.1" fill="none" strokeLinejoin="round" />
            <path d="M32 16v29" stroke={ringStroke} strokeWidth="2" strokeLinecap="round" />
          </>
        );
      case "eye":
      default:
        return (
          <>
            <path d="M14 32c5-8 11-12 18-12s13 4 18 12c-5 8-11 12-18 12s-13-4-18-12z" stroke={iconStroke} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
            <circle cx="32" cy="32" r="5" stroke={ringStroke} strokeWidth="2.2" fill="none" />
          </>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <polygon
        points="32,4 56,18 56,46 32,60 8,46 8,18"
        fill="rgba(8, 13, 25, 0.72)"
        stroke={ringStroke}
        strokeWidth="2.2"
        strokeDasharray={isShattered ? "5 3" : undefined}
      />
      {renderGlyph()}
      {isShattered && (
        <path
          d="M14 14l10 10m16 16l10 10M48 16L38 26"
          stroke="#34d399"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export interface ActiveBossCardProps {
  raid: DungeonRaidState;
  splitLabel: string;
  arenaShortLabel: string;
  contextShortLabel: string;
  modeShortLabel: string;
  armorBreak: { tier: ArmorBreakTier; pctBonus: number; goldBonus: number };
  weaknessTags: string[];
  crashOrFatAlert?: string | null;
  questFloorProteinG: number;
  estDamage: number;
  hasActiveSession: boolean;
  activeSessionDoneSets?: number;
  activeSessionTotalSets?: number;
  isRestDay: boolean;
  supercompensationArmed?: boolean;
  survivalFloorCleared: boolean;
  vanguardGuardArmed: boolean;
  equippedTitleName: string;
  fatigueBand: string;
  todayMovements: MovementLogEntry[];
  rawSteps: number;
  hcStepsLive?: boolean;
  onClearSurvivalFloor: () => void;
  onOpenFiveMinFloor?: (track?: FiveMinFloorTrackId) => void;
  onToggleRestDay: () => void;
  onLogMovement: (kind: MovementKind) => void;
  onRemoveMovement: (entryId: string) => void;
  onOpenStepsModal?: () => void;
  onStrike?: () => void;
}

export function ActiveBossCard({
  raid,
  splitLabel,
  arenaShortLabel,
  contextShortLabel,
  modeShortLabel,
  armorBreak,
  weaknessTags,
  crashOrFatAlert,
  questFloorProteinG,
  estDamage,
  hasActiveSession,
  activeSessionDoneSets = 0,
  activeSessionTotalSets = 0,
  isRestDay,
  supercompensationArmed = false,
  survivalFloorCleared,
  vanguardGuardArmed,
  equippedTitleName,
  fatigueBand,
  todayMovements,
  rawSteps,
  hcStepsLive = false,
  onClearSurvivalFloor,
  onOpenFiveMinFloor,
  onToggleRestDay,
  onLogMovement,
  onRemoveMovement,
  onOpenStepsModal,
  onStrike,
}: ActiveBossCardProps) {
  const [drawer, setDrawer] = useState<"none" | "loadout" | "move">("none");
  const [burstKey, setBurstKey] = useState(0);

  const hpScale = Math.max(0, Math.min(1, raid.currentBossHpPct / 100));
  const pedometerActive = hcStepsLive || rawSteps >= 2500;
  const phaseLabel =
    raid.bossPhase === "EXECUTION_WINDOW"
      ? "EXECUTION <=25%"
      : raid.bossPhase === "ENRAGED"
        ? "ENRAGED <=60%"
        : "ARMORED";
  const formattedWeakness =
    weaknessTags.length > 0
      ? weaknessTags.map(formatWeaknessTag).join(" + ")
      : raid.currentBoss.weakness;

  const phaseStyle =
    raid.bossPhase === "EXECUTION_WINDOW"
      ? "border-yellow-400/50 bg-yellow-500/18 text-yellow-200"
      : raid.bossPhase === "ENRAGED"
        ? "border-rose-400/45 bg-rose-500/18 text-rose-200"
        : "border-white/15 bg-white/[0.06] text-[var(--text-2)]";

  const handleSigilClick = () => {
    haptic("tap");
    dispatchCue("system_ping");
    setBurstKey((prev) => prev + 1);
    emitVfx({
      kind: "set_lock_spark",
      tone: armorBreak.tier === "SHATTERED" ? "emerald" : "crimson",
      intensity: 0.55,
    });
  };

  const toggleDrawer = (next: "loadout" | "move") => {
    haptic("tap");
    setDrawer((cur) => (cur === next ? "none" : next));
  };

  return (
    <section
      data-testid="active-boss-card"
      className="sys-panel relative overflow-hidden rounded-2xl p-3"
    >
      <div className="space-y-2">
        {/* Rows 1-2: Boss Identity, Sigil + Aura, Rank Badge & Phase */}
        <div className="flex items-start justify-between gap-2.5">
          <button
            type="button"
            onClick={handleSigilClick}
            aria-label="Ping Boss Sigil"
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/35 transition active:scale-95"
          >
            <BossAuraCanvas
              sigil={raid.currentBoss.sigil}
              phase={raid.bossPhase}
              armorTier={armorBreak.tier}
              hpPct={raid.currentBossHpPct}
              burstKey={burstKey}
              size={44}
              className="pointer-events-none absolute inset-0"
            />
            <BossSigil
              sigil={raid.currentBoss.sigil}
              size={30}
              armorTier={armorBreak.tier}
              phase={raid.bossPhase}
              broken={armorBreak.tier !== "INTACT"}
              className="relative z-10"
            />
          </button>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`pointer-events-none shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase ${raid.floorRankBadge.toneClass}`}
                >
                  {raid.floorRankBadge.label}
                </span>
                <span className="shrink-0 font-mono text-[10px] font-bold tracking-[0.08em] uppercase text-[var(--text-2)]">
                  F{raid.demonCastleFloor}/100
                </span>
              </div>
              <span
                className={`pointer-events-none shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase ${phaseStyle}`}
              >
                {phaseLabel}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <h2 className="min-w-0 text-[15px] font-extrabold leading-tight text-[var(--text-1)]">
                {raid.currentBoss.name}
              </h2>
              <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-2)]">
                {raid.currentBossHpRemaining.toLocaleString()}/
                {raid.currentBoss.hpMax.toLocaleString()} HP
              </span>
            </div>
          </div>
        </div>

        {/* Row 3: GPU scaleX HP Bar with Theme-Aware Ghost Trail */}
        <div>
          <div className="boss-hp-track relative h-3 w-full overflow-hidden rounded-full border border-white/12 bg-black/55">
            <div
              className="boss-hp-ghost pointer-events-none absolute inset-0 origin-left transition-transform duration-[580ms] delay-[180ms] ease-out will-change-transform"
              style={{ transform: `scaleX(${hpScale})` }}
            />
            <div
              className="pointer-events-none absolute inset-0 origin-left transition-transform duration-300 ease-out will-change-transform"
              style={{
                background:
                  "var(--boss-hp-gradient, linear-gradient(90deg, #dc2626, #f43f5e))",
                transform: `scaleX(${hpScale})`,
              }}
            />
            <div className="boss-hp-segments pointer-events-none" />
          </div>
          <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[var(--text-3)]">
            <span>HP {Math.round(raid.currentBossHpPct)}%</span>
            <span>
              Today{" "}
              {raid.todayDamageDealt > 0
                ? `-${raid.todayDamageDealt.toLocaleString()}`
                : "0"}{" "}
              DMG · Slay +{raid.currentBoss.rewardGold} G
            </span>
          </div>
        </div>

        {/* Row 4: Two-Tier Armor Break + Weakness Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {armorBreak.tier === "SHATTERED" ? (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
              <ShieldCheck className="h-3 w-3" />
              ARMOR SHATTERED (+{Math.round(armorBreak.pctBonus * 100)}% · +{armorBreak.goldBonus} G)
            </span>
          ) : armorBreak.tier === "CRACKED" ? (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-[var(--border-accent)] bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--sys-accent-text,var(--sys-accent))]">
              <Sparkles className="h-3 w-3" />
              ARMOR CRACKED (+{Math.round(armorBreak.pctBonus * 100)}%)
            </span>
          ) : crashOrFatAlert ? (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-200">
              <AlertTriangle className="h-3 w-3" />
              {crashOrFatAlert}
            </span>
          ) : (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
              <ShieldAlert className="h-3 w-3 text-amber-300" />
              Armor: P&gt;={questFloorProteinG}g or OMAD (+18%)
            </span>
          )}

          <span className="pointer-events-none rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-200">
            Weak: {formattedWeakness}
          </span>
          {supercompensationArmed && !isRestDay && (
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200">
              <Sparkles className="h-3 w-3" />
              SUPERCOMP +10% DMG ARMED
            </span>
          )}
        </div>

        {/* Row 5: Calm Recovery State when Rest Day Active, else 48px STRIKE CTA */}
        {isRestDay && !hasActiveSession ? (
          <div className="space-y-2 rounded-xl border border-violet-400/40 bg-violet-500/12 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-mono text-[12px] font-extrabold tracking-wider uppercase text-violet-100">
                  <Moon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                  <span>RECOVERY DAY ACTIVE</span>
                </div>
                <p className="mt-0.5 text-[11px] text-violet-200/85">
                  Muscle Repair + Supercompensation (+10% Next Strike DMG)
                </p>
              </div>
              <span className="shrink-0 rounded-md border border-violet-400/40 bg-violet-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-violet-200">
                FLOOR OK
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  if (onOpenFiveMinFloor) {
                    onOpenFiveMinFloor("mobility_5m");
                  } else {
                    onClearSurvivalFloor();
                  }
                }}
                className="min-h-[40px] flex-1 rounded-lg border border-violet-400/40 bg-violet-500/20 px-2.5 font-mono text-[10px] font-bold uppercase text-violet-100 transition hover:bg-violet-500/30"
              >
                {survivalFloorCleared ? "5m Mobility OK" : "5m Mobility"}
              </button>
              {onStrike ? (
                <button
                  type="button"
                  onClick={() => {
                    haptic("tap");
                    onStrike();
                  }}
                  className="min-h-[40px] rounded-lg border border-white/15 bg-white/[0.04] px-3 font-mono text-[10px] font-semibold uppercase text-[var(--text-2)] transition hover:border-white/30"
                >
                  Train Anyway
                </button>
              ) : (
                <Link
                  href="/?sheet=gate"
                  className="flex min-h-[40px] items-center rounded-lg border border-white/15 bg-white/[0.04] px-3 font-mono text-[10px] font-semibold uppercase text-[var(--text-2)]"
                >
                  Train Anyway
                </Link>
              )}
            </div>
          </div>
        ) : onStrike ? (
          <button
            type="button"
            onClick={() => {
              haptic("medium");
              dispatchCue("system_ping");
              onStrike();
            }}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2 font-extrabold tracking-wide transition active:scale-[0.99]"
            style={{
              background:
                "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
              color: "var(--sys-cta-fg, #ffffff)",
              border: "1px solid rgba(var(--sys-rgb), 0.55)",
            }}
          >
            <span className="flex min-w-0 items-center gap-2 truncate text-[14px] tracking-wider uppercase">
              <Swords className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {hasActiveSession
                  ? `RESUME ${splitLabel} (${activeSessionDoneSets}/${Math.max(1, activeSessionTotalSets)})`
                  : `STRIKE - ${splitLabel}`}
              </span>
            </span>
            <span className="shrink-0 font-mono text-[11px] font-bold opacity-95">
              ~{estDamage.toLocaleString()} DMG
            </span>
          </button>
        ) : (
          <Link
            href="/?sheet=gate"
            onClick={() => {
              haptic("medium");
              dispatchCue("system_ping");
            }}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2 font-extrabold tracking-wide transition active:scale-[0.99]"
            style={{
              background:
                "var(--sys-cta-bg, linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.94), rgba(var(--sys-rgb), 0.88)))",
              color: "var(--sys-cta-fg, #ffffff)",
              border: "1px solid rgba(var(--sys-rgb), 0.55)",
            }}
          >
            <span className="flex min-w-0 items-center gap-2 truncate text-[14px] tracking-wider uppercase">
              <Swords className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {hasActiveSession
                  ? `RESUME ${splitLabel} (${activeSessionDoneSets}/${Math.max(1, activeSessionTotalSets)})`
                  : `STRIKE - ${splitLabel}`}
              </span>
            </span>
            <span className="shrink-0 font-mono text-[11px] font-bold opacity-95">
              ~{estDamage.toLocaleString()} DMG
            </span>
          </Link>
        )}

        {/* Row 6: Compact Telemetry Line */}
        <div className="min-w-0 truncate font-mono text-[10px] text-[var(--text-3)]">
          {contextShortLabel} · {modeShortLabel} · {equippedTitleName}
        </div>

        {/* Row 7: 4-Slot Compact 44px Footer (Loadout | 5m Home | 1-Tap Rest | Move Drawer) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleDrawer("loadout")}
            className={`flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-1 rounded-xl border px-2.5 py-1.5 text-left font-mono text-[11px] font-bold transition ${
              drawer === "loadout"
                ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.04] text-[var(--text-2)] hover:border-white/25"
            }`}
          >
            <span className="truncate">
              {arenaShortLabel} · {splitLabel}
            </span>
            {drawer === "loadout" ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              haptic("tap");
              if (onOpenFiveMinFloor) {
                onOpenFiveMinFloor(isRestDay ? "mobility_5m" : "bw_circuit");
              } else {
                onClearSurvivalFloor();
              }
            }}
            className={`min-h-[44px] shrink-0 rounded-xl border px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-wider uppercase transition ${
              survivalFloorCleared
                ? "border-emerald-400/45 bg-emerald-500/18 text-emerald-200"
                : "border-white/12 bg-white/[0.04] text-[var(--text-2)] hover:border-white/25"
            }`}
          >
            {survivalFloorCleared ? "5m OK" : "5m Home"}
          </button>

          <button
            type="button"
            onClick={() => {
              haptic("tap");
              onToggleRestDay();
            }}
            className={`flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-wider uppercase transition ${
              isRestDay
                ? "border-violet-400/50 bg-violet-500/20 text-violet-200"
                : "border-white/12 bg-white/[0.04] text-[var(--text-2)] hover:border-white/25"
            }`}
          >
            <Moon className="h-3.5 w-3.5 shrink-0" />
            <span>{isRestDay ? "Rest ON" : "Rest"}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawer("move")}
            aria-label="Toggle quick movement drawer"
            className={`flex min-h-[44px] w-11 shrink-0 items-center justify-center rounded-xl border transition ${
              drawer === "move"
                ? "border-[var(--border-accent)] bg-[var(--surface-2)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.04] text-[var(--text-2)] hover:border-white/25"
            }`}
          >
            <Footprints className="h-4 w-4 shrink-0" />
          </button>
        </div>
      </div>

      {/* Inline Loadout & Prescribed Exercises Drawer */}
      {drawer === "loadout" && (
        <BossLoadoutDrawer
          vanguardGuardArmed={vanguardGuardArmed}
          fatigueBand={fatigueBand}
          onClose={() => setDrawer("none")}
        />
      )}

      {/* Inline Quick Movement & Rest Drawer */}
      {drawer === "move" && (
        <div className="mt-2.5 space-y-2.5 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 font-mono text-[10px] font-bold tracking-[0.14em] uppercase text-[var(--text-3)]">
              <Footprints className="h-3 w-3" />
              QUICK MOVEMENT & REST
            </span>
            {onOpenStepsModal && (
              <button
                type="button"
                onClick={() => {
                  haptic("tap");
                  onOpenStepsModal();
                }}
                className="min-h-[44px] rounded-lg border border-white/12 bg-white/[0.04] px-2.5 font-mono text-[10px] font-bold uppercase text-[var(--sys-accent-text,var(--sys-accent))]"
              >
                All Timers -&gt;
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onLogMovement("brisk_walk");
              }}
              className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-left transition hover:border-white/25"
            >
              <div className="text-[12px] font-bold text-[var(--text-1)]">
                Brisk Walk 30m
              </div>
              <div className="font-mono text-[10px] text-[var(--text-3)]">
                {pedometerActive
                  ? "+0 eq steps (counted in HC)"
                  : "+3,000 eq steps - Zone 2"}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onLogMovement("badminton_1h");
              }}
              className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-left transition hover:border-white/25"
            >
              <div className="text-[12px] font-bold text-[var(--text-1)]">
                Badminton 60m
              </div>
              <div className="font-mono text-[10px] text-[var(--text-3)]">
                +6,000 eq steps - Sport Flex
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onLogMovement("cg_swim");
              }}
              className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-left transition hover:border-white/25"
            >
              <div className="text-[12px] font-bold text-[var(--text-1)]">
                CG Pool Swim
              </div>
              <div className="font-mono text-[10px] text-[var(--text-3)]">
                +0 eq steps (Water/Z2)
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic("tap");
                onLogMovement("zone2_jog");
              }}
              className="min-h-[44px] rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-left transition hover:border-white/25"
            >
              <div className="text-[12px] font-bold text-[var(--text-1)]">
                Zone-2 Jog
              </div>
              <div className="font-mono text-[10px] text-[var(--text-3)]">
                {pedometerActive
                  ? "+0 eq steps (counted in HC)"
                  : "+4,000 eq steps - Aerobic"}
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              haptic("tap");
              onToggleRestDay();
            }}
            className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 font-mono text-[11px] font-bold tracking-wider uppercase transition ${
              isRestDay
                ? "border-[var(--omad-accent,var(--purple))]/50 bg-[var(--surface-2)] text-[var(--text-1)]"
                : "border-white/12 bg-white/[0.04] text-[var(--text-2)] hover:border-white/25"
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            {isRestDay
              ? "Rest Day Active (Tap to Cancel)"
              : "Mark Today as Planned Rest Day"}
          </button>

          {todayMovements.length > 0 && (
            <div className="space-y-1.5 border-t border-white/8 pt-2">
              <div className="font-mono text-[10px] tracking-wider uppercase text-[var(--text-3)]">
                LOGGED TODAY ({todayMovements.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {todayMovements.map((mv) => (
                  <div
                    key={mv.id}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] pl-3 pr-1"
                  >
                    <span className="text-[11px] font-semibold text-[var(--text-1)]">
                      {mv.label}
                      {typeof mv.durationMin === "number"
                        ? ` (${mv.durationMin}m)`
                        : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        haptic("tap");
                        onRemoveMovement(mv.id);
                      }}
                      aria-label={`Undo ${mv.label}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 font-mono text-[10px] font-bold text-amber-300 hover:border-amber-400/45"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Undo
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
