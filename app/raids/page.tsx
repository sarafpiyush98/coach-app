"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Coins,
  FileText,
  Flame,
  Lock,
  Shield,
  ShieldAlert,
  Skull,
  Sparkles,
  Swords,
} from "lucide-react";
import { BossSigil } from "@/components/deck/ActiveBossCard";
import { WeeklyDebriefModal } from "@/components/weekly-debrief-modal";
import { WeightTrendChart } from "@/components/weight-trend-chart";
import { useToastStore } from "@/components/ui/system-toast";
import {
  computeDungeonRaidState,
  computeIronTrials,
  computeStreakAndCombo,
  computeWeeklyZone2Stats,
  createEmptyDay,
  DUNGEON_BOSSES,
  EPOCH_BASELINE_KG,
  isDayActive,
  useMonarchStore,
  VESSEL_BOSSES,
} from "@/lib/monarch-store";
import { useTodayKey } from "@/lib/use-today-key";
import {
  computeAdaptiveTdeeCheckin,
  DEFAULT_EMA_ALPHA,
  recomputeWeightTrend,
  shiftDateKey,
} from "@/lib/weight-engine";
import { haptic, playSystemPing } from "@/lib/sounds";

type RaidFilterTab = "all" | "dungeon" | "vessel";

function getFloorRankBadge(floor: number): { label: string; toneClass: string } {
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

function getShortBossLabel(name: string): string {
  switch (name) {
    case "Blue Venom-Fanged Kasaka":
      return "Kasaka";
    case "Cerberus, Gatekeeper of Hell":
      return "Cerberus";
    case "Blood-Red Commander Igris":
      return "Igris";
    case "Ice Elf Baruka":
      return "Baruka";
    case "Vulcan, Demon Baron":
      return "Vulcan";
    case "Metus, Undead Guide":
      return "Metus";
    case "Demon King Baran":
      return "Baran";
    case "Ant King Beru":
      return "Beru";
    case "Statue of God (The Architect)":
      return "Architect";
    default:
      return name;
  }
}

function dateKeyToLocalNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (y && m && d) {
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  return new Date();
}

export default function RaidsPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();
  const refDate = useMemo(() => dateKeyToLocalNoon(todayKey), [todayKey]);
  const [debriefOpen, setDebriefOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<RaidFilterTab>("all");

  const streak = useMemo(
    () => computeStreakAndCombo(store.days, refDate),
    [store.days, refDate]
  );
  const todayRec = store.days[todayKey] ?? createEmptyDay(todayKey);
  const todayProtein = (todayRec.foods ?? []).reduce(
    (sum, f) => sum + (f.proteinG || 0),
    0
  );
  const armorBroken = Boolean(todayRec.dinnerSkipped || todayProtein >= 140);

  const weightTrend = useMemo(
    () =>
      recomputeWeightTrend(
        store.days,
        EPOCH_BASELINE_KG,
        store.rawWeight,
        DEFAULT_EMA_ALPHA,
        todayKey
      ),
    [store.days, store.rawWeight, todayKey]
  );

  const tdeeCheckin = useMemo(
    () =>
      computeAdaptiveTdeeCheckin(
        store.days,
        store.kcalTarget || 1800,
        weightTrend,
        todayKey
      ),
    [store.days, store.kcalTarget, weightTrend, todayKey]
  );

  const zone2Stats = useMemo(
    () => computeWeeklyZone2Stats(store.days, refDate),
    [store.days, refDate]
  );

  const dungeonRaid = useMemo(
    () => computeDungeonRaidState(store.days, todayKey),
    [store.days, todayKey]
  );

  const ironTrials = useMemo(
    () =>
      computeIronTrials({
        exerciseLogs: store.exerciseLogs,
        benchBest: store.benchBest,
      }),
    [store.exerciseLogs, store.benchBest]
  );

  const last28Days = useMemo(() => {
    const cells: { key: string; workout: boolean; seal: boolean; active: boolean }[] = [];
    for (let i = 27; i >= 0; i--) {
      const key = shiftDateKey(todayKey, -i);
      const rec = store.days[key];
      const workout = Boolean(
        rec &&
          (rec.survivalFloorCleared ||
            rec.workouts.length > 0 ||
            rec.movements.length > 0)
      );
      const seal = Boolean(rec?.dinnerSkipped);
      cells.push({
        key,
        workout,
        seal,
        active: isDayActive(rec),
      });
    }
    return cells;
  }, [store.days, todayKey]);

  const activeWeightBossIdx = VESSEL_BOSSES.findIndex(
    (b) => store.weightEma > b.targetKg
  );
  const currentWeightBoss =
    activeWeightBossIdx >= 0
      ? VESSEL_BOSSES[activeWeightBossIdx]
      : VESSEL_BOSSES[VESSEL_BOSSES.length - 1];
  const weightRange = Math.max(currentWeightBoss.floorKg - currentWeightBoss.targetKg, 1);
  const weightProgress = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        ((currentWeightBoss.floorKg - store.weightEma) / weightRange) * 100
      )
    )
  );
  const remainingBossKg = Math.max(
    0,
    Math.round((store.weightEma - currentWeightBoss.targetKg) * 10) / 10
  );
  const vesselHpRemainingPct =
    remainingBossKg <= 0 ? 0 : Math.max(4, 100 - weightProgress);

  const dungeonHpFillWidth =
    dungeonRaid.currentBossHpRemaining <= 0
      ? 0
      : Math.max(3, Math.min(100, dungeonRaid.currentBossHpPct));

  const floorRankBadge = getFloorRankBadge(dungeonRaid.demonCastleFloor);
  const slainDungeonIds = new Set(dungeonRaid.slainBosses.map((b) => b.id));
  const benchVol = store.exerciseLogs?.cg_bench_vol;

  const zone2Pct = Math.min(
    100,
    Math.round((zone2Stats.zone2MinutesThisWeek / zone2Stats.zone2TargetMin) * 100)
  );

  const estKcalAvoided = store.lateNightsSaved * 750;
  const estRupeesSaved = store.lateNightsSaved * 450;

  const showDungeonAndTrials = filterTab === "all" || filterTab === "dungeon";
  const showVesselMass = filterTab === "all" || filterTab === "vessel";

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-5 pt-3 pb-24 space-y-4">
      {/* HEADER */}
      <header className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <h1 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold uppercase tracking-wider text-[var(--text-primary)] truncate">
            Dungeon Gates &amp; Iron Trials
          </h1>
          <p className="text-xs text-[var(--text-secondary)] truncate">
            Demon Castle 1F-100F, 4 Iron Trials &amp; Vessel Cut
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              haptic("tick");
              playSystemPing();
              setDebriefOpen(true);
            }}
            className="h-7 px-2.5 rounded-full border transition-colors inline-flex items-center gap-1 font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider whitespace-nowrap"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.14)",
              borderColor: "rgba(var(--sys-rgb), 0.42)",
              color: "var(--sys-accent)",
            }}
          >
            <FileText size={11} />
            <span>Weekly Review</span>
          </button>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--surface-1)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs text-[#fbbf24]">
            <Flame size={12} /> {streak.activeStreak}d
          </span>
        </div>
      </header>

      {/* 3-PILL FILTER STRIP */}
      <nav
        aria-label="Raid category filter"
        className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)]"
      >
        {(
          [
            { id: "all", label: "All Raids" },
            { id: "dungeon", label: "Dungeon & Trials" },
            { id: "vessel", label: "Vessel Mass" },
          ] as const
        ).map((tab) => {
          const active = filterTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                haptic("tick");
                setFilterTab(tab.id);
              }}
              className={`h-8 px-1.5 sm:px-2 rounded-xl font-[family-name:var(--font-rajdhani)] text-[10px] sm:text-[11px] font-bold uppercase tracking-wider transition-all min-w-0 truncate ${
                active
                  ? "border"
                  : "text-[var(--text-muted)] hover:text-[var(--text-secondary)] border border-transparent"
              }`}
              style={
                active
                  ? {
                      backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                      borderColor: "rgba(var(--sys-rgb), 0.5)",
                      color: "var(--sys-accent)",
                    }
                  : undefined
              }
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* SECTION A: ACTIVE DUNGEON BOSS & DEMON CASTLE (1F -> 100F) */}
      {showDungeonAndTrials && (
        <section
          aria-label="Active Dungeon Boss and Demon Castle"
          className="rounded-2xl system-window hud-corners p-4 space-y-3.5 min-w-0 max-w-full"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
            <span className="sys-eyebrow truncate min-w-0">
              [ ! DEMON CASTLE · FLOOR {dungeonRaid.demonCastleFloor}/100 ]
            </span>
            <span
              className={`shrink-0 px-2 py-0.5 rounded border font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider ${floorRankBadge.toneClass}`}
            >
              {floorRankBadge.label} · {dungeonRaid.slainBosses.length}/9 SLAIN
            </span>
          </div>

          {/* Boss Identity & Sigil */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="shrink-0">
              <BossSigil sigil={dungeonRaid.currentBoss.sigil} size={52} />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold tracking-wide text-[var(--text-primary)] leading-tight">
                {dungeonRaid.currentBoss.name}
              </h2>
              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
                <span className="truncate">{dungeonRaid.currentBoss.dungeon}</span>
                <span className="text-[var(--text-muted)]">·</span>
                <span className="font-mono tabular-nums font-semibold text-[#fbbf24] inline-flex items-center gap-1 shrink-0">
                  <Coins size={11} /> +{dungeonRaid.currentBoss.rewardGold.toLocaleString()} G
                </span>
              </div>
            </div>
          </div>

          {/* Segmented Boss HP Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-[#fca5a5] font-semibold truncate">
                {dungeonRaid.currentBossHpRemaining.toLocaleString()} /{" "}
                {dungeonRaid.currentBoss.hpMax.toLocaleString()} HP
              </span>
              <span className="text-[var(--text-secondary)] font-semibold shrink-0">
                {dungeonRaid.currentBossHpPct}% HP LEFT
              </span>
            </div>
            <div className="relative h-3 rounded-full bg-[var(--surface-0)] overflow-hidden border border-[#ef4444]/35">
              <div
                className="h-full boss-hp-fill transition-all duration-500"
                style={{ width: `${dungeonHpFillWidth}%` }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 boss-hp-segments pointer-events-none"
              />
            </div>
          </div>

          {/* Damage & Zone-2 Telemetry */}
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 font-mono tabular-nums">
            <div className="p-2 sm:p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
              <div className="text-[9px] text-[var(--text-muted)] uppercase truncate">TODAY DMG</div>
              <div className="text-sm font-bold text-[#fca5a5] mt-0.5 truncate">
                {dungeonRaid.todayDamageDealt.toLocaleString()}
              </div>
            </div>
            <div className="p-2 sm:p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
              <div className="text-[9px] text-[var(--text-muted)] uppercase truncate">CAMPAIGN DMG</div>
              <div className="text-sm font-bold text-[var(--sys-accent)] mt-0.5 truncate">
                {dungeonRaid.totalDamageDealt.toLocaleString()}
              </div>
            </div>
            <div className="p-2 sm:p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-1 text-[9px] text-[var(--text-muted)] uppercase">
                <span className="inline-flex items-center gap-0.5 truncate">
                  <Activity size={9} className="text-[#22c55e] shrink-0" /> ZONE-2
                </span>
              </div>
              <div className="text-sm font-bold text-[#4ade80] mt-0.5 truncate">
                {zone2Stats.zone2MinutesThisWeek}/{zone2Stats.zone2TargetMin}m
              </div>
              <div className="mt-1 h-1 rounded-full bg-[var(--surface-2)] overflow-hidden">
                <div
                  className="h-full progress-green transition-all duration-300"
                  style={{ width: `${zone2Pct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Weakness & Armor Break */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
            <span className="text-[var(--text-secondary)] truncate min-w-0">
              <span className="text-[var(--text-muted)]">Weakness:</span>{" "}
              <span className="text-[var(--text-primary)] font-medium">
                {dungeonRaid.currentBoss.weakness}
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

          {/* 9-Boss Demon Castle Gauntlet Strip */}
          <div className="pt-1 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] min-w-0">
              <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)] truncate">
                Demon Castle Gauntlet (10F-100F)
              </span>
              <span className="font-mono tabular-nums text-[#fbbf24] shrink-0">
                Banked: {dungeonRaid.bossSlayGoldTotal.toLocaleString()} G
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {DUNGEON_BOSSES.map((boss) => {
                const isSlain = slainDungeonIds.has(boss.id);
                const isEngaged =
                  !isSlain && dungeonRaid.currentBoss.id === boss.id;
                return (
                  <div
                    key={boss.id}
                    className={`p-2 rounded-xl border min-w-0 overflow-hidden transition-colors ${
                      isSlain
                        ? "bg-[#22c55e]/12 border-[#22c55e]/45 text-[#4ade80] s-tier-glint"
                        : isEngaged
                          ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-75"
                    }`}
                    style={
                      isEngaged
                        ? {
                            borderColor: "rgba(var(--sys-rgb), 0.6)",
                            boxShadow: "0 0 14px rgba(var(--sys-rgb), 0.14)",
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between gap-1 font-mono tabular-nums text-[9px]">
                      <span className="font-bold">{boss.floor}F</span>
                      <span className="text-[#fbbf24] truncate">
                        +{boss.rewardGold}G
                      </span>
                    </div>
                    <div className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase leading-tight mt-0.5 truncate">
                      {getShortBossLabel(boss.name)}
                    </div>
                    <div className="mt-1 flex items-center gap-1 font-mono text-[9px]">
                      {isSlain ? (
                        <span className="text-[#4ade80] font-semibold">SLAIN ✓</span>
                      ) : isEngaged ? (
                        <span
                          className="font-semibold"
                          style={{ color: "var(--sys-accent)" }}
                        >
                          ENGAGED
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[var(--text-muted)]">
                          <Lock size={8} /> LOCKED
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* SECTION B: THE 4 IRON TRIALS (MULTI-LIFT STRENGTH BOSSES) */}
      {showDungeonAndTrials && (
        <section aria-label="The 4 Iron Trials" className="space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 px-0.5 min-w-0">
            <span className="sys-eyebrow flex items-center gap-1.5 min-w-0 truncate">
              <Swords size={12} className="shrink-0" />
              <span className="truncate">IRON TRIALS · 4 MULTI-LIFT BOSSES</span>
            </span>
            <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] shrink-0">
              {ironTrials.filter((t) => t.cleared).length}/4 Cleared
            </span>
          </div>

          <div className="space-y-3">
            {ironTrials.map((trial) => {
              const hpRemainingKg = Math.max(
                0,
                Math.round((trial.targetKg - trial.currentKg) * 10) / 10
              );
              const hpRemainingPct = trial.cleared
                ? 0
                : Math.max(4, 100 - trial.pct);
              return (
                <article
                  key={trial.id}
                  style={
                    trial.cleared
                      ? { "--hud-corner-color": "rgba(34, 197, 94, 0.72)" } as React.CSSProperties
                      : { "--hud-corner-color": "rgba(245, 158, 11, 0.65)" } as React.CSSProperties
                  }
                  className="rounded-2xl sys-panel hud-corners p-4 space-y-2.5 min-w-0 max-w-full"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <p className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-[0.14em] text-[#fbbf24] truncate">
                        {trial.title} · {trial.liftLabel}
                      </p>
                      <h3 className="font-[family-name:var(--font-rajdhani)] text-base font-bold uppercase text-[var(--text-primary)] mt-0.5 truncate">
                        {trial.name}
                      </h3>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-bold text-[#fbbf24] whitespace-nowrap">
                        {trial.currentKg} / {trial.targetKg} kg
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] whitespace-nowrap">
                        {trial.cleared ? "TRIAL SLAIN ✓" : `${hpRemainingKg} kg HP left`}
                      </div>
                    </div>
                  </div>

                  {/* Segmented Trial Boss HP Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                      <span className="text-[#fca5a5]">
                        BOSS HP · {trial.cleared ? "0% (DEFEATED)" : `${hpRemainingPct}%`}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {trial.pct}% POWER
                      </span>
                    </div>
                    <div className="relative h-2.5 rounded-full bg-[var(--surface-0)] overflow-hidden border border-[#ef4444]/30">
                      {trial.cleared ? (
                        <div className="h-full progress-green w-full transition-all duration-500" />
                      ) : (
                        <>
                          <div
                            className="h-full boss-hp-fill transition-all duration-500"
                            style={{ width: `${hpRemainingPct}%` }}
                          />
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 boss-hp-segments pointer-events-none"
                          />
                        </>
                      )}
                    </div>
                  </div>

                  {/* 4 Wave Checkpoints */}
                  <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums text-[10px]">
                    {trial.waves.map((wave) => (
                      <div
                        key={wave.label}
                        className={`py-1.5 px-1 rounded-lg border text-center min-w-0 overflow-hidden ${
                          wave.cleared
                            ? "bg-[#f59e0b]/15 border-[#f59e0b]/50 text-[#fcd34d] font-semibold"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        <div className="truncate">{wave.label}</div>
                        <div className="text-[9px] opacity-85 truncate">
                          {wave.cleared ? "SLAIN ✓" : "WAVE"}
                        </div>
                      </div>
                    ))}
                  </div>

                  {trial.id === "vulcan_push" && benchVol && (
                    <p className="text-[10px] font-mono text-[var(--text-muted)]">
                      Day 5 Volume Touch: {benchVol.lastWeightKg}kg x {benchVol.lastReps} (isolated from Heavy PR track)
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* SECTION C: VESSEL MASS RAID (6 CANON WEIGHT BOSSES + EMA CHART + ADAPTIVE TDEE) */}
      {showVesselMass && (
        <section
          aria-label="Vessel Mass Raid"
          className="rounded-2xl sys-panel hud-corners p-4 space-y-3.5 min-w-0 max-w-full"
        >
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <p className="sys-eyebrow truncate">
                [ ! VESSEL MASS RAID · ALPHA 0.14 TREND ]
              </p>
              <h2 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold uppercase mt-0.5 flex items-center gap-1.5 text-[var(--text-primary)] truncate">
                <Skull size={15} className="text-[#ef4444] shrink-0" />
                <span className="truncate">
                  {currentWeightBoss.name} ({currentWeightBoss.targetKg} kg)
                </span>
              </h2>
            </div>
            <div className="text-right font-mono tabular-nums shrink-0">
              <div className="text-sm font-bold text-[var(--text-primary)] whitespace-nowrap">
                {store.weightEma} kg
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                Raw: {store.rawWeight} · Best: {store.bestWeightEma}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
              <span className="text-[#fca5a5] font-semibold">
                BOSS HP · {remainingBossKg.toFixed(1)} kg LEFT
              </span>
              <span style={{ color: "var(--sys-accent)" }}>{weightProgress}% DEALT</span>
            </div>
            <div className="relative h-2.5 rounded-full bg-[var(--surface-0)] overflow-hidden border border-[#ef4444]/30">
              <div
                className="h-full boss-hp-fill transition-all duration-500"
                style={{ width: `${vesselHpRemainingPct}%` }}
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 boss-hp-segments pointer-events-none"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[var(--text-secondary)] truncate">
                14-Day Trend (Line) vs Raw Scale (Dots)
              </span>
              <span className="font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                {weightTrend.weeklyRateKg !== null
                  ? `${weightTrend.weeklyRateKg > 0 ? "+" : ""}${weightTrend.weeklyRateKg} kg/wk`
                  : `${weightTrend.weighInCount14d} weigh-in(s)`}
              </span>
            </div>
            <WeightTrendChart series={weightTrend.series14d} height={140} />
            <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
              {weightTrend.fluctuationNote}
            </p>
          </div>

          {/* Adaptive TDEE Check-In */}
          <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles size={12} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
                <span className="truncate">{tdeeCheckin.headline}</span>
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                {tdeeCheckin.detail}
              </p>
            </div>
            {tdeeCheckin.deltaKcal !== 0 && (
              <button
                type="button"
                onClick={() => {
                  store.setTargets({ kcalTarget: tdeeCheckin.recommendedKcal });
                  haptic("tick");
                  playSystemPing();
                  addToast({
                    title: `TARGET SET: ${tdeeCheckin.recommendedKcal} KCAL`,
                    variant: "info",
                  });
                }}
                className="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border"
                style={{
                  backgroundColor: "rgba(var(--sys-accent-2-rgb), 0.9)",
                  borderColor: "rgba(var(--sys-rgb), 0.55)",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                Apply {tdeeCheckin.recommendedKcal}
              </button>
            )}
          </div>

          {/* 6 Canon Weight Boss Milestones */}
          <div className="grid grid-cols-2 gap-1.5">
            {VESSEL_BOSSES.map((boss) => {
              const currentlySlain = store.weightEma <= boss.targetKg;
              const previouslySlain = (store.slainBossIds ?? []).includes(boss.id);
              const badgeText = currentlySlain
                ? "SLAIN ✓"
                : previouslySlain
                  ? "RE-CONTESTED"
                  : `${boss.targetKg}kg`;
              return (
                <div
                  key={boss.id}
                  className={`p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-1 min-w-0 ${
                    currentlySlain
                      ? "bg-[#22c55e]/12 border-[#22c55e]/45 text-[#4ade80] s-tier-glint"
                      : previouslySlain
                        ? "bg-[#8b5cf6]/10 border-[#8b5cf6]/35 text-[#c4b5fd]"
                        : boss.id === currentWeightBoss.id
                          ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                  }`}
                  style={
                    !currentlySlain && !previouslySlain && boss.id === currentWeightBoss.id
                      ? { borderColor: "rgba(var(--sys-rgb), 0.55)" }
                      : undefined
                  }
                >
                  <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-[10px] leading-tight truncate">
                    {boss.name}
                  </span>
                  <span className="font-mono tabular-nums text-[10px] shrink-0">
                    {badgeText}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* SECTION D: GREED VAULT + CLICKABLE 28-DAY CHRONICLE MATRIX */}
      {(filterTab === "all" || filterTab === "vessel") && (
        <>
          <section className="rounded-2xl sys-panel p-4 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3 min-w-0">
              <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[#c4b5fd] truncate">
                GREED VAULT · OMAD FAST DIVIDENDS
              </p>
              <CheckCircle2 size={14} className="text-[#8b5cf6] shrink-0" />
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-center font-mono tabular-nums">
              <div className="p-2 sm:p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
                <div className="text-base font-bold text-[#c4b5fd] truncate">
                  {store.lateNightsSaved}
                </div>
                <div className="text-[9px] text-[var(--text-muted)] truncate">OMAD SEALED</div>
              </div>
              <div className="p-2 sm:p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
                <div className="text-base font-bold text-[#4ade80] truncate">
                  {estKcalAvoided.toLocaleString()}
                </div>
                <div className="text-[9px] text-[var(--text-muted)] truncate">KCAL SAVED</div>
              </div>
              <div className="p-2 sm:p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
                <div className="text-base font-bold text-[#f59e0b] truncate">
                  Rs {estRupeesSaved.toLocaleString()}
                </div>
                <div className="text-[9px] text-[var(--text-muted)] truncate">SWIGGY SAVED</div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl sys-panel p-4 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2.5 min-w-0">
              <p className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)] flex items-center gap-1.5 min-w-0 truncate">
                <Shield size={13} className="shrink-0" style={{ color: "var(--sys-accent)" }} />
                <span className="truncate">28-DAY NO-SKIP MATRIX</span>
              </p>
              <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] shrink-0">
                {store.legacyWorkouts} prior CG sessions
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {last28Days.map((cell) => (
                <Link
                  key={cell.key}
                  href={`/log?date=${cell.key}`}
                  title={`Inspect ${cell.key} in Hunter's Chronicle`}
                  className={`h-7 min-w-0 rounded-lg border flex items-center justify-center font-mono tabular-nums text-[9px] transition-colors ${
                    cell.workout && cell.seal
                      ? "bg-[#22c55e]/20 border-[#22c55e]/50 text-[#4ade80]"
                      : cell.active
                        ? "bg-[var(--surface-2)] text-[var(--text-primary)]"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                  }`}
                  style={
                    !(cell.workout && cell.seal) && cell.active
                      ? {
                          borderColor: "rgba(var(--sys-rgb), 0.5)",
                          color: "var(--sys-accent)",
                        }
                      : undefined
                  }
                >
                  {cell.key.slice(8)}
                </Link>
              ))}
            </div>
          </section>
        </>
      )}

      <WeeklyDebriefModal
        open={debriefOpen}
        onClose={() => setDebriefOpen(false)}
      />
    </div>
  );
}
