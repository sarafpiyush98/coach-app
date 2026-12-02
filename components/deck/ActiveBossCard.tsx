"use client";

import { motion } from "framer-motion";
import { ChevronDown, ChevronUp, ShieldAlert, Sparkles, Swords } from "lucide-react";
import type { BossSigilId, DungeonRaidState } from "@/lib/boss-engine";
import { haptic } from "@/lib/sounds";

function getBossRankLabel(floor: number): {
  label: string;
  toneClass: string;
} {
  if (floor >= 100) {
    return {
      label: "ARCHITECT",
      toneClass: "bg-[#f59e0b]/18 border-[#f59e0b]/55 text-[#fcd34d]",
    };
  }
  if (floor >= 85) {
    return {
      label: "MONARCH",
      toneClass: "bg-[#a855f7]/20 border-[#a855f7]/55 text-[#d8b4fe]",
    };
  }
  if (floor >= 65) {
    return {
      label: "S-RANK",
      toneClass: "bg-[#ef4444]/18 border-[#ef4444]/55 text-[#fca5a5]",
    };
  }
  if (floor >= 50) {
    return {
      label: "A-RANK",
      toneClass: "bg-[#f97316]/18 border-[#f97316]/50 text-[#fdba74]",
    };
  }
  if (floor >= 35) {
    return {
      label: "B-RANK",
      toneClass: "bg-[#3b82f6]/20 border-[#3b82f6]/50 text-[#93c5fd]",
    };
  }
  if (floor >= 20) {
    return {
      label: "C-RANK",
      toneClass: "bg-[#06b6d4]/18 border-[#06b6d4]/50 text-[#67e8f9]",
    };
  }
  return {
    label: "E-RANK",
    toneClass: "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]",
  };
}

function renderSigilGlyph(sigil: BossSigilId) {
  switch (sigil) {
    case "fang":
      return (
        <>
          <path d="M16 15L20 33L22.5 23L16 15Z" fill="currentColor" opacity="0.92" />
          <path d="M32 15L28 33L25.5 23L32 15Z" fill="currentColor" opacity="0.92" />
          <path d="M19 14L24 19L29 14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      );
    case "hound":
      return (
        <>
          <path
            d="M15 17L18 12L21 17H27L30 12L33 17L31 28L24 35L17 28L15 17Z"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="currentColor"
            fillOpacity="0.14"
            strokeLinejoin="round"
          />
          <path d="M20 22L22 24M28 22L26 24M22 29L24 31L26 29" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      );
    case "helm":
      return (
        <>
          <path
            d="M24 11C19 13 17 18 17 24V31L24 36L31 31V24C31 18 29 13 24 11Z"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="currentColor"
            fillOpacity="0.14"
            strokeLinejoin="round"
          />
          <path d="M24 11V35M19 23H29" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M24 9L27 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case "blade":
      return (
        <>
          <path d="M15 33L32 14L34 16L17 35L15 33Z" fill="currentColor" opacity="0.9" />
          <path d="M33 33L16 14L14 16L31 35L33 33Z" fill="currentColor" opacity="0.65" />
          <path d="M24 12V36" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
        </>
      );
    case "anvil":
      return (
        <>
          <path
            d="M14 19H34L31 24H28V30H32V34H16V30H20V24H16L14 19Z"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="currentColor"
            fillOpacity="0.18"
            strokeLinejoin="round"
          />
          <path d="M24 12V16M19 13L21 16M29 13L27 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      );
    case "crown":
      return (
        <>
          <path
            d="M14 31L16 17L21 23L24 14L27 23L32 17L34 31H14Z"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="currentColor"
            fillOpacity="0.18"
            strokeLinejoin="round"
          />
          <path d="M15 34H33" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );
    case "lightning":
      return (
        <path
          d="M26 11L16 25H23L21 37L32 22H25L26 11Z"
          stroke="currentColor"
          strokeWidth="1.7"
          fill="currentColor"
          fillOpacity="0.22"
          strokeLinejoin="round"
        />
      );
    case "wings":
      return (
        <>
          <path
            d="M24 22C20 16 14 14 11 16C13 20 15 24 14 29C17 28 20 26 24 28C28 26 31 28 34 29C33 24 35 20 37 16C34 14 28 16 24 22Z"
            stroke="currentColor"
            strokeWidth="1.6"
            fill="currentColor"
            fillOpacity="0.16"
            strokeLinejoin="round"
          />
          <path d="M24 16V34" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      );
    case "eye":
      return (
        <>
          <path
            d="M11 24C15 17 19.5 15 24 15C28.5 15 33 17 37 24C33 31 28.5 33 24 33C19.5 33 15 31 11 24Z"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="currentColor"
            fillOpacity="0.12"
            strokeLinejoin="round"
          />
          <path d="M24 18L28 24L24 30L20 24L24 18Z" fill="currentColor" opacity="0.92" />
        </>
      );
  }
}

/** Minimal geometric Boss Sigil emblem inside a glowing hex-diamond frame. */
export function BossSigil({
  sigil,
  size = 52,
  className = "",
}: {
  sigil: BossSigilId;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{
        color: "var(--sys-accent)",
        filter: "drop-shadow(0 0 8px rgba(var(--sys-rgb), 0.45))",
      }}
    >
      <polygon
        points="24,2 43,13 43,35 24,46 5,35 5,13"
        fill="rgba(var(--sys-rgb), 0.08)"
        stroke="rgba(var(--sys-rgb), 0.65)"
        strokeWidth="1.4"
      />
      <polygon
        points="24,6 39.5,15 39.5,33 24,42 8.5,33 8.5,15"
        stroke="rgba(var(--sys-rgb), 0.25)"
        strokeWidth="0.9"
      />
      {renderSigilGlyph(sigil)}
    </svg>
  );
}

/** Hero Dungeon Boss Encounter card at the top of the Command Deck. */
export function ActiveBossCard({
  raid,
  armorBroken,
  splitTitle,
  estDamage,
  activeResume,
  workoutDoneToday,
  changeSplitOpen,
  onEnterGate,
  onToggleChangeSplit,
}: {
  raid: DungeonRaidState;
  armorBroken: boolean;
  splitTitle: string;
  estDamage: number;
  activeResume: { checkedSets: number; totalSets: number } | null;
  workoutDoneToday: boolean;
  changeSplitOpen: boolean;
  onEnterGate: () => void;
  onToggleChangeSplit: () => void;
}) {
  const rankBadge = getBossRankLabel(raid.currentBoss.floor);
  const hpFillWidth =
    raid.currentBossHpRemaining <= 0
      ? 0
      : Math.max(3, Math.min(100, raid.currentBossHpPct));

  return (
    <section
      aria-label="Active Dungeon Boss Encounter"
      className="rounded-2xl system-window hud-corners p-4 space-y-3.5 min-w-0 max-w-full"
    >
      {/* Top Eyebrow & Rank Badge */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="sys-eyebrow truncate min-w-0">
          [ ! DEMON CASTLE · FLOOR {raid.demonCastleFloor}/100 ]
        </span>
        <span
          className={`shrink-0 px-2 py-0.5 rounded border font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider ${rankBadge.toneClass}`}
        >
          {rankBadge.label}
        </span>
      </div>

      {/* Boss Identity & Sigil */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="shrink-0">
          <BossSigil sigil={raid.currentBoss.sigil} size={52} />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold tracking-wide text-[var(--text-primary)] leading-tight">
            {raid.currentBoss.name}
          </h2>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
            <span className="truncate">{raid.currentBoss.dungeon}</span>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="font-mono tabular-nums font-semibold text-[#fbbf24] shrink-0">
              Reward: +{raid.currentBoss.rewardGold.toLocaleString()} G
            </span>
          </div>
        </div>
      </div>

      {/* Segmented Boss HP Bar */}
      <div className="space-y-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums min-w-0">
          <span className="text-[#fca5a5] font-semibold truncate min-w-0">
            {raid.currentBossHpRemaining.toLocaleString()} /{" "}
            {raid.currentBoss.hpMax.toLocaleString()} HP
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {raid.todayDamageDealt > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[#ef4444]/15 border border-[#ef4444]/35 text-[10px] text-[#fca5a5]">
                Today: -{raid.todayDamageDealt.toLocaleString()} DMG
              </span>
            )}
            <span className="text-[var(--text-secondary)] font-semibold">
              {raid.currentBossHpPct}%
            </span>
          </div>
        </div>
        <div className="relative h-3 rounded-full bg-[var(--surface-0)] overflow-hidden border border-[#ef4444]/35">
          <div
            className="h-full boss-hp-fill transition-all duration-500"
            style={{ width: `${hpFillWidth}%` }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 boss-hp-segments pointer-events-none"
          />
        </div>
      </div>

      {/* Weakness & Armor Break Strip */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] min-w-0">
        <span className="text-[var(--text-secondary)] truncate min-w-0 max-w-full">
          <span className="text-[var(--text-muted)]">Weakness:</span>{" "}
          <span className="text-[var(--text-primary)] font-medium">
            {raid.currentBoss.weakness}
          </span>
        </span>
        {armorBroken ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22c55e]/15 border border-[#22c55e]/45 font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[#4ade80] shrink-0">
            <Sparkles size={10} />
            <span>ARMOR BREAK +15%</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-0)]/80 border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-muted)] shrink-0">
            <ShieldAlert size={10} />
            <span>Seal OMAD/140g P: +15%</span>
          </span>
        )}
      </div>

      {/* Strike Preview & Change Split Pill */}
      <div className="space-y-2 pt-0.5 min-w-0">
        <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
          <span className="font-mono tabular-nums text-[var(--text-secondary)] truncate min-w-0 flex-1">
            Loadout: <span className="text-[var(--text-primary)] font-semibold">{splitTitle}</span>
            {" · "}
            <span style={{ color: "var(--sys-accent)" }}>
              ~{estDamage.toLocaleString()} DMG
            </span>
            {workoutDoneToday ? " · Cleared today" : ""}
          </span>
          <button
            type="button"
            onClick={onToggleChangeSplit}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] font-semibold transition-colors whitespace-nowrap"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.1)",
              borderColor: "rgba(var(--sys-rgb), 0.32)",
              color: "var(--sys-accent)",
            }}
          >
            <span>Change Split</span>
            {changeSplitOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </button>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          onClick={() => {
            haptic("tick");
            onEnterGate();
          }}
          className="h-12 w-full min-w-0 max-w-full overflow-hidden rounded-xl font-[family-name:var(--font-rajdhani)] uppercase tracking-wider font-bold text-sm inline-flex items-center justify-center gap-2 px-3 transition-all border"
          style={{
            background:
              "linear-gradient(90deg, rgba(var(--sys-accent-2-rgb), 0.92), rgba(var(--sys-rgb), 0.85))",
            borderColor: "rgba(var(--sys-rgb), 0.72)",
            color: "var(--sys-cta-fg, #ffffff)",
            boxShadow:
              "0 0 24px rgba(var(--sys-rgb), 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.25)",
          }}
        >
          <Swords size={15} className="shrink-0" />
          <span className="truncate min-w-0">
            {activeResume
              ? `RESUME STRIKE (${activeResume.checkedSets}/${activeResume.totalSets} sets)`
              : `STRIKE · ENTER ${splitTitle} (~${estDamage.toLocaleString()} DMG)`}
          </span>
        </motion.button>
      </div>
    </section>
  );
}
