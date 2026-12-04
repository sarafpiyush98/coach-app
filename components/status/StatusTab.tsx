"use client";

import { useState } from "react";
import { Award, Check, ChevronDown, ChevronUp, Crown, RotateCcw, Shield, Sparkles } from "lucide-react";
import { RadarChart } from "@/components/ui/radar-chart";
import { XPRing } from "@/components/ui/xp-ring";
import { useToastStore } from "@/components/ui/system-toast";
import {
  SYSTEM_TITLES,
  useMonarchStore,
} from "@/lib/monarch-store";
import type {
  AuthoritativeReadinessSummary,
  PlayerIdentitySummary,
} from "@/lib/boss-engine";
import { STAT_COLORS } from "@/lib/store/selectors";
import type {
  FatigueBand,
  MonarchStatBreakdown,
  PlayerStats,
} from "@/lib/store/types";
import { haptic, playQuestComplete, playSystemPing } from "@/lib/sounds";

function formatShortSourceLabel(label: string): string {
  switch (label) {
    case "Badminton & Cardio":
      return "Cardio";
    case "PRs & Bench":
      return "PR/Bench";
    case "Weight Lost":
      return "Loss";
    case "OMAD Seals":
      return "OMAD";
    case "Protein Days":
      return "Protein";
    case "Macro Precision":
      return "Macros";
    case "Good Weeks":
      return "Weeks";
    case "Sweeps & Comebacks":
      return "Sweeps";
    case "Core Consistency":
      return "Core";
    case "Allocated":
      return "Alloc";
    default:
      return label;
  }
}

const FATIGUE_STYLES: Record<FatigueBand, string> = {
  FRESH: "text-[#4ade80]",
  STEADY: "text-[var(--sys-accent-text,var(--sys-accent))]",
  STRAINED: "text-[#fbbf24]",
  CRITICAL: "text-[var(--danger-text,#fca5a5)]",
};

interface StatusTabProps {
  levelInfo: {
    level: number;
    xpIntoLevel: number;
    currentLevelXp: number;
    rank: { title: string; benefit: string };
  };
  identity: PlayerIdentitySummary;
  demonCastleFloor: number;
  readiness: AuthoritativeReadinessSummary;
  statBreakdown: MonarchStatBreakdown;
  availablePts: number;
  allocatedTotal: number;
  comboMultiplier: number;
  bestStreak: number;
}

export function StatusTab({
  levelInfo,
  identity,
  demonCastleFloor,
  readiness,
  statBreakdown,
  availablePts,
  allocatedTotal,
  comboMultiplier,
  bestStreak,
}: StatusTabProps) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  const [selectedStat, setSelectedStat] = useState<keyof PlayerStats>("STR");
  const [titlesOpen, setTitlesOpen] = useState(false);
  const [confirmResetAlloc, setConfirmResetAlloc] = useState(false);

  const stats = statBreakdown.totals;
  const normalizedStats = statBreakdown.normalizedTotals ?? stats;
  const radarData = (Object.keys(stats) as Array<keyof PlayerStats>).map((k) => ({
    label: k,
    value: normalizedStats[k],
    max: 100,
    displayValue: stats[k],
    color: STAT_COLORS[k],
  }));

  const equippedTitle =
    SYSTEM_TITLES.find((t) => t.id === identity.equippedTitle.id) ??
    identity.equippedTitle ??
    SYSTEM_TITLES[0];
  const unlockedTitleSet = new Set(identity.unlockedTitleIds);

  const needsRankAck =
    levelInfo.level > (store.lastAcknowledgedLevel ?? 0) ||
    identity.jobClass !== (store.lastAcknowledgedJob ?? "");

  function handleAllocate(stat: keyof PlayerStats, count: number) {
    if (availablePts <= 0) return;
    const steps = Math.min(count, availablePts);
    let allocated = 0;
    for (let i = 0; i < steps; i++) {
      const res = store.allocateStatPoint(stat);
      if (!res.ok) break;
      allocated += 1;
    }
    if (allocated > 0) {
      haptic("set");
      playSystemPing();
      addToast({
        title: `${stat} +${allocated}`,
        message: `${Math.max(0, availablePts - allocated)} stat pt(s) left`,
        variant: "info",
        duration: 2000,
      });
    }
  }

  function handleResetAllocations() {
    if (!confirmResetAlloc) {
      setConfirmResetAlloc(true);
      haptic("tick");
      return;
    }
    store.resetStatAllocations();
    setConfirmResetAlloc(false);
    haptic("set");
    playSystemPing();
    addToast({
      title: "STAT ALLOCATIONS RESET",
      message: "All allocated points refunded.",
      variant: "info",
      duration: 2200,
    });
  }

  const activeEntry = statBreakdown.breakdown[selectedStat];

  return (
    <div className="space-y-2.5 min-w-0">
      {/* Compact Identity + Vessel EMA KPI + Radar Card (kept compact so Stat grid + Readiness fit cleanly above BottomNav) */}
      <section className="rounded-2xl sys-panel p-3 space-y-2 min-w-0">
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className="font-mono tabular-nums text-[11px] font-bold px-2 py-0.5 rounded-md border"
                style={{
                  borderColor: "rgba(var(--sys-rgb), 0.48)",
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  color: "var(--sys-accent-text, var(--sys-accent))",
                }}
              >
                LV.{levelInfo.level} · {levelInfo.rank.title.toUpperCase()}
              </span>
              <span className="font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-wide text-[var(--text-primary)] truncate">
                {identity.jobClass}
              </span>
            </div>
            {identity.nextJobClass && identity.nextJobRequirement && (
              <p className="text-[10px] font-mono text-[var(--text-muted)] mt-1 leading-snug">
                Next Job: {identity.nextJobClass} ({identity.nextJobRequirement})
              </p>
            )}
          </div>

          <div className="text-right shrink-0">
            <div className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              VESSEL EMA
            </div>
            <div className="font-mono tabular-nums text-base font-extrabold text-[var(--text-primary)] whitespace-nowrap">
              {store.weightEma.toFixed(1)} kg
            </div>
          </div>
        </div>

        {needsRankAck && (
          <button
            type="button"
            onClick={() => {
              store.acknowledgeRankAndJob(levelInfo.level, identity.jobClass);
              haptic("levelup");
              playQuestComplete();
              addToast({
                title: "AWAKENING REGISTERED",
                message: `Lv.${levelInfo.level} · ${identity.jobClass}`,
                variant: "quest",
                duration: 2800,
              });
            }}
            className="w-full min-h-[44px] px-3 rounded-xl border text-xs font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity hover:opacity-95"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.16)",
              borderColor: "rgba(var(--sys-rgb), 0.55)",
              color: "var(--sys-accent-text, var(--sys-accent))",
            }}
          >
            <Sparkles size={14} />
            <span>Register Lv.{levelInfo.level} {identity.jobClass} Promotion</span>
          </button>
        )}

        <div className="flex items-center justify-around gap-2 min-w-0">
          <XPRing
            level={levelInfo.level}
            xpProgress={levelInfo.xpIntoLevel / Math.max(levelInfo.currentLevelXp, 1)}
            rank={levelInfo.rank.title}
            size={84}
          />
          <RadarChart stats={radarData} size={132} />
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center font-mono tabular-nums">
          <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] truncate">XP MULT</div>
            <div
              className="text-xs font-bold mt-0.5 truncate"
              style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}
            >
              {comboMultiplier}x
            </div>
          </div>
          <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] truncate">BEST STREAK</div>
            <div className="text-xs font-bold text-[#4ade80] mt-0.5 truncate">
              {bestStreak}d
            </div>
          </div>
          <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
            <div className="text-[9px] text-[var(--text-muted)] truncate">BEST TREND</div>
            <div className="text-xs font-bold text-[var(--omad-accent,#c4b5fd)] mt-0.5 truncate">
              {store.bestWeightEma.toFixed(1)} kg
            </div>
          </div>
        </div>
      </section>

      {/* EQUIPPED TITLE Card - sits visibly above 843px at 412x915 */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="sys-eyebrow text-[10px] text-[var(--text-muted)] flex items-center gap-1">
              <Crown size={12} className="text-[#fbbf24] shrink-0" />
              <span>EQUIPPED TITLE</span>
            </div>
            <div className="font-[family-name:var(--font-rajdhani)] text-base font-bold uppercase tracking-wide text-[var(--text-primary)] truncate mt-0.5">
              {equippedTitle.name}
            </div>
            <div className="text-[10px] font-mono text-[var(--sys-accent-text,var(--sys-accent))] truncate">
              {equippedTitle.bonusTag} - {identity.unlockedTitleIds.length}/{SYSTEM_TITLES.length} unlocked
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              haptic("tick");
              setTitlesOpen((v) => !v);
            }}
            aria-expanded={titlesOpen}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] text-xs font-mono font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5 shrink-0"
          >
            <Award size={13} />
            <span>{titlesOpen ? "Close" : "Titles"}</span>
          </button>
        </div>

        {titlesOpen && (
          <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
            {SYSTEM_TITLES.map((t) => {
              const unlocked = unlockedTitleSet.has(t.id);
              const isEquipped = equippedTitle.id === t.id;
              return (
                <div
                  key={t.id}
                  className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 ${
                    isEquipped
                      ? "bg-[var(--surface-2)] border-[var(--border-accent)]"
                      : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase text-[var(--text-primary)] truncate">
                        {t.name}
                      </span>
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--text-muted)] shrink-0">
                        {t.bonusTag}
                      </span>
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                      {unlocked ? t.description : `Unlock: ${t.requirement}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!unlocked || isEquipped}
                    onClick={() => {
                      const res = store.equipTitle(t.id);
                      if (res.ok) {
                        haptic("set");
                        playSystemPing();
                        addToast({
                          title: "TITLE EQUIPPED",
                          message: t.name,
                          variant: "success",
                          duration: 2000,
                        });
                      }
                    }}
                    className={`min-h-[44px] min-w-[74px] px-2.5 rounded-xl border text-[11px] font-mono font-bold shrink-0 inline-flex items-center justify-center gap-1 ${
                      isEquipped
                        ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                        : unlocked
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-55"
                    }`}
                  >
                    {isEquipped ? (
                      <>
                        <Check size={12} />
                        <span>ACTIVE</span>
                      </>
                    ) : unlocked ? (
                      <span>EQUIP</span>
                    ) : (
                      <span>LOCKED</span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* STATUS POINT ALLOCATION: 3x2 grid-cols-2 with disjoint 107x48 inspect + 44x44 [+] & full-width Bulk Bar */}
      <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
          <div className="min-w-0">
            <div className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--text-muted)] truncate">
              STATUS POINT ALLOCATION
            </div>
            <div
              className="font-mono tabular-nums text-xs font-bold mt-0.5 truncate"
              style={{
                color:
                  availablePts > 0
                    ? "var(--sys-accent-text, var(--sys-accent))"
                    : "var(--text-secondary)",
              }}
            >
              {availablePts > 0 ? `+${availablePts} PTS AVAILABLE` : "0 PTS AVAILABLE"}
            </div>
          </div>

          {allocatedTotal > 0 && (
            <div className="flex items-center gap-1.5 shrink-0">
              {confirmResetAlloc && (
                <button
                  type="button"
                  onClick={() => setConfirmResetAlloc(false)}
                  className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-muted)]"
                >
                  Keep
                </button>
              )}
              <button
                type="button"
                onClick={handleResetAllocations}
                className={`min-h-[44px] px-3 rounded-xl border text-[11px] font-mono font-bold inline-flex items-center gap-1.5 shrink-0 ${
                  confirmResetAlloc
                    ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                    : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                <RotateCcw size={12} />
                <span>{confirmResetAlloc ? "Confirm?" : "Reset"}</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(stats) as Array<keyof PlayerStats>).map((k) => {
            const allocBonus = Math.max(0, Math.floor(store.statAllocations?.[k] ?? 0));
            const entry = statBreakdown.breakdown[k];
            const isSelected = selectedStat === k;
            const topSource = entry.sources[0];
            const summaryLabel =
              allocBonus > 0
                ? `+${allocBonus} alloc`
                : topSource
                  ? `${formatShortSourceLabel(topSource.label)} +${topSource.value}`
                  : "0 sources";

            return (
              <div
                key={k}
                className={`p-1.5 rounded-xl border flex items-center gap-1.5 min-w-0 ${
                  isSelected
                    ? "bg-[var(--surface-2)] border-[var(--border-accent)]"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    haptic("tick");
                    setSelectedStat(k);
                  }}
                  aria-expanded={isSelected}
                  aria-label={`Inspect ${k} breakdown`}
                  className="flex-1 min-w-0 min-h-[48px] px-2 py-1 rounded-lg text-left flex flex-col justify-center cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1 w-full min-w-0">
                    <span
                      className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold"
                      style={{ color: STAT_COLORS[k] }}
                    >
                      {k}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono tabular-nums text-sm font-bold text-[var(--text-primary)]">
                        {stats[k]}
                      </span>
                      {isSelected ? (
                        <ChevronUp size={11} className="text-[var(--text-secondary)]" />
                      ) : (
                        <ChevronDown size={11} className="text-[var(--text-muted)]" />
                      )}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                    {summaryLabel}
                  </div>
                </button>

                <button
                  type="button"
                  disabled={availablePts <= 0}
                  onClick={() => handleAllocate(k, 1)}
                  aria-label={`Allocate +1 to ${k}`}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] shrink-0 rounded-lg border font-mono text-sm font-extrabold flex items-center justify-center transition-opacity disabled:opacity-35"
                  style={
                    availablePts > 0
                      ? {
                          backgroundColor: "rgba(var(--sys-rgb), 0.16)",
                          borderColor: "rgba(var(--sys-rgb), 0.5)",
                          color: "var(--sys-accent-text, var(--sys-accent))",
                        }
                      : {
                          backgroundColor: "var(--surface-1)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-muted)",
                        }
                  }
                >
                  +
                </button>
              </div>
            );
          })}

          {/* Slot 6: Authoritative Readiness & Floor Summary */}
          <div className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-0)] flex flex-col justify-center min-h-[60px] min-w-0">
            <div className="flex items-center justify-between gap-1 min-w-0">
              <span className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] truncate flex items-center gap-1">
                <Shield size={11} className="shrink-0" />
                <span>READINESS</span>
              </span>
              <span
                className={`font-mono text-[10px] font-bold uppercase shrink-0 ${
                  FATIGUE_STYLES[readiness.fatigueBand] ?? "text-[var(--text-primary)]"
                }`}
              >
                {readiness.fatigueBand}
              </span>
            </div>
            <div className="font-mono tabular-nums text-[11px] font-bold text-[var(--text-primary)] truncate mt-0.5">
              {readiness.readinessScore}/100 - {readiness.readinessTier.replace(/_/g, " ")}
            </div>
            <div className="text-[10px] font-mono text-[var(--text-muted)] truncate">
              Gate Floor {demonCastleFloor} · {identity.floorRankBadge.label}
            </div>
          </div>
        </div>

        {/* Full-width Bulk Allocation Bar when points remain */}
        {availablePts > 0 && (
          <div className="flex gap-2 pt-0.5">
            {availablePts >= 5 && (
              <button
                type="button"
                onClick={() => handleAllocate(selectedStat, 5)}
                className="flex-1 min-h-[44px] px-3 rounded-xl border text-xs font-mono font-bold transition-colors"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.45)",
                  color: "var(--sys-accent-text, var(--sys-accent))",
                }}
              >
                +5 {selectedStat}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAllocate(selectedStat, availablePts)}
              className="flex-1 min-h-[44px] px-3 rounded-xl border text-xs font-mono font-extrabold [font-variant-ligatures:none]"
              style={{
                background: "var(--sys-cta-bg, var(--sys-accent-2))",
                borderColor: "rgba(var(--sys-rgb), 0.55)",
                color: "var(--sys-cta-fg, #ffffff)",
              }}
            >
              Allocate All (+{availablePts}) -&gt; {selectedStat}
            </button>
          </div>
        )}

        {/* Selected Stat Source Breakdown */}
        <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider"
              style={{ color: STAT_COLORS[selectedStat] }}
            >
              {selectedStat} MULTI-SOURCE BREAKDOWN ({activeEntry.total})
            </span>
          </div>
          {activeEntry.sources.length === 0 ? (
            <p className="text-[11px] font-mono text-[var(--text-muted)]">
              No logged contributors yet.
            </p>
          ) : (
            <div className="space-y-1">
              {activeEntry.sources.map((src) => (
                <div
                  key={src.label}
                  className="flex items-center justify-between gap-2 text-[11px] font-mono min-w-0"
                >
                  <span className="text-[var(--text-secondary)] truncate">{src.label}</span>
                  <span className="text-[var(--text-primary)] font-semibold shrink-0 tabular-nums">
                    +{src.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
