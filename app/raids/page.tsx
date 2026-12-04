"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  ChevronDown,
  ChevronUp,
  Coins,
  FileText,
  Flame,
  Shield,
  Skull,
  Sparkles,
  Swords,
} from "lucide-react";
import { BossSigil } from "@/components/deck/ActiveBossCard";
import { useToastStore } from "@/components/ui/system-toast";
import { WeightTrendChart } from "@/components/weight-trend-chart";
import { WeeklyDebriefModal } from "@/components/weekly-debrief-modal";
import {
  computeDungeonRaidState,
  computeFloorGatedArmorBreak,
  computeIronTrials,
  DUNGEON_BOSSES,
} from "@/lib/boss-engine";
import { VESSEL_BOSSES } from "@/lib/monarch-catalog";
import {
  createEmptyDay,
  EPOCH_BASELINE_KG,
  EPOCH_START_DATE,
  useMonarchStore,
} from "@/lib/monarch-store";
import { haptic, playSystemPing } from "@/lib/sounds";
import {
  computeStreakAndCombo,
  computeWeeklyZone2Stats,
  effectiveCrashFloor,
  FAT_FLOOR_G,
  getDailyTotals,
  getMondayKey,
  questFloorProteinG,
} from "@/lib/store/selectors";
import { useTodayKey } from "@/lib/use-today-key";
import {
  computeAdaptiveTdeeCheckin,
  computeVesselEtaProjection,
  DEFAULT_EMA_ALPHA,
  recomputeWeightTrend,
} from "@/lib/weight-engine";

type RaidTab = "dungeon" | "vessel";

const noopSubscribe = () => () => {};

function getUrlTabSnapshot(): RaidTab | null {
  if (typeof window === "undefined") return null;
  return window.location.search.includes("tab=vessel") ? "vessel" : null;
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

  const urlTab = useSyncExternalStore(noopSubscribe, getUrlTabSnapshot, () => null);
  const [selectedTab, setSelectedTab] = useState<RaidTab | null>(null);
  const activeTab: RaidTab = selectedTab ?? urlTab ?? "dungeon";

  const [debriefOpen, setDebriefOpen] = useState(false);
  const [horizonExpanded, setHorizonExpanded] = useState(false);
  const [bossLoreOpen, setBossLoreOpen] = useState(false);

  const streak = useMemo(
    () => computeStreakAndCombo(store.days, refDate),
    [store.days, refDate]
  );

  const todayRec = store.days[todayKey] ?? createEmptyDay(todayKey);
  const todayTotals = getDailyTotals(todayRec, store.kcalTarget, store.proteinTargetG);
  const armorBreak = computeFloorGatedArmorBreak(
    todayRec,
    store.kcalTarget,
    store.proteinTargetG
  );
  const crashFloorKcal = effectiveCrashFloor(todayRec);
  const minQuestProteinG = questFloorProteinG(store.proteinTargetG);

  const raidState = useMemo(
    () => computeDungeonRaidState(store.days, todayKey, store),
    [store, todayKey]
  );

  const ironTrials = useMemo(
    () => computeIronTrials(store, todayKey),
    [store, todayKey]
  );

  const weightTrend = useMemo(
    () =>
      recomputeWeightTrend(
        store.days,
        EPOCH_BASELINE_KG,
        store.rawWeight,
        DEFAULT_EMA_ALPHA,
        todayKey,
        { minDateKey: EPOCH_START_DATE }
      ),
    [store.days, store.rawWeight, todayKey]
  );

  const tdeeCheckin = useMemo(
    () =>
      computeAdaptiveTdeeCheckin(
        store.days,
        store.kcalTarget,
        weightTrend,
        todayKey,
        store.lastTdeeCheckinDate
      ),
    [store.days, store.kcalTarget, weightTrend, todayKey, store.lastTdeeCheckinDate]
  );

  const zone2 = useMemo(
    () => computeWeeklyZone2Stats(store.days, refDate),
    [store.days, refDate]
  );

  const currentWeightBoss =
    VESSEL_BOSSES.find((b) => store.weightEma > b.targetKg) ??
    VESSEL_BOSSES[VESSEL_BOSSES.length - 1];

  const etaProjection = useMemo(
    () => computeVesselEtaProjection(weightTrend, currentWeightBoss.targetKg, todayKey),
    [weightTrend, currentWeightBoss.targetKg, todayKey]
  );

  const currentGateIdx =
    Math.max(0, DUNGEON_BOSSES.findIndex((b) => b.id === raidState.currentBoss.id)) + 1;
  const hpRatio = Math.max(
    0,
    Math.min(
      1,
      raidState.currentBossHpRemaining / Math.max(1, raidState.currentBoss.hpMax)
    )
  );

  const currentWeekKey = getMondayKey(refDate);
  const activeContract = store.redGateByWeek?.[currentWeekKey];
  const slainSet = new Set(store.slainBossIds ?? []);

  const phaseBadge =
    raidState.bossPhase === "EXECUTION_WINDOW"
      ? { label: "EXECUTION <=25%", cls: "bg-[#ef4444]/18 border-[#ef4444]/50 text-[#fca5a5]" }
      : raidState.bossPhase === "ENRAGED"
        ? { label: "ENRAGED <=60%", cls: "bg-[#f59e0b]/18 border-[#f59e0b]/50 text-[#fbbf24]" }
        : { label: "ARMORED", cls: "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]" };

  const claimedTrialSet = useMemo(
    () =>
      new Set(
        Object.values(store.days ?? {}).flatMap((d) => d?.ironTrialSurgesClaimed ?? [])
      ),
    [store.days]
  );
  const unclaimedTrials = ironTrials.filter(
    (t) => t.waves.some((w) => w.cleared) && !claimedTrialSet.has(t.id)
  );

  const maskEstTdee =
    tdeeCheckin.estimatedTdeeKcal === null ||
    tdeeCheckin.estimatedTdeeKcal === undefined ||
    tdeeCheckin.status === "calibrating" ||
    weightTrend.recompWaterMask;

  function handleApplyTdee() {
    if (tdeeCheckin.cooldownActive || tdeeCheckin.deltaKcal === 0) return;
    store.setTargets({ kcalTarget: tdeeCheckin.recommendedKcal });
    useMonarchStore.setState({ lastTdeeCheckinDate: todayKey });
    haptic("seal");
    playSystemPing();
    addToast({
      title: "TARGET UPDATED",
      message: `Daily floor tuned to ${tdeeCheckin.recommendedKcal} kcal (7d lock armed).`,
      variant: "success",
      duration: 2800,
    });
  }

  return (
    <main className="min-h-dvh pb-[calc(80px+env(safe-area-inset-bottom))] px-3 sm:px-4 pt-3 max-w-xl mx-auto space-y-3 overflow-x-hidden">
      {/* Compact 2-Row Header */}
      <header className="space-y-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Swords size={18} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} className="shrink-0" />
            <h1 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold uppercase tracking-wider text-[var(--text-primary)] truncate">
              RAIDS &amp; TRIALS
            </h1>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic("tick");
              setDebriefOpen(true);
            }}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[11px] font-mono font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5 shrink-0"
          >
            <FileText size={13} />
            <span>Weekly Review</span>
          </button>
        </div>

        {/* Non-interactive status <span> strip */}
        <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)]">
            <Flame size={11} className="text-[#fbbf24]" />
            <span>
              Streak {streak.activeStreak}d · {streak.comboMultiplier}x
            </span>
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-bold ${raidState.floorRankBadge.toneClass}`}
          >
            Floor {raidState.demonCastleFloor}/100 · {raidState.floorRankBadge.label}
          </span>
        </div>
      </header>

      {/* 2 Equal-Width 44px Tabs */}
      <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Raid sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "dungeon"}
          onClick={() => {
            haptic("tick");
            setSelectedTab("dungeon");
          }}
          className={`min-h-[44px] px-3 rounded-xl border text-xs font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 ${
            activeTab === "dungeon"
              ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
              : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
          }`}
        >
          <Skull size={14} />
          <span>Dungeon &amp; Trials</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "vessel"}
          onClick={() => {
            haptic("tick");
            setSelectedTab("vessel");
          }}
          className={`min-h-[44px] px-3 rounded-xl border text-xs font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 ${
            activeTab === "vessel"
              ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
              : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
          }`}
        >
          <Shield size={14} />
          <span>Vessel &amp; TDEE</span>
        </button>
      </div>

      {/* TAB 1: DUNGEON & TRIALS (<= 1350px mobile budget) */}
      {activeTab === "dungeon" && (
        <div className="space-y-3 min-w-0">
          {/* SECTION A: Active Dungeon Raid */}
          <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="sys-eyebrow text-[10px] text-[var(--sys-accent-text,var(--sys-accent))] truncate">
                {raidState.currentBoss.dungeon} · GATE {currentGateIdx}/{DUNGEON_BOSSES.length}
              </div>
              <span
                className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${phaseBadge.cls}`}
              >
                {phaseBadge.label}
              </span>
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  haptic("tick");
                  setBossLoreOpen((v) => !v);
                }}
                aria-expanded={bossLoreOpen}
                aria-label="Inspect boss sigil details"
                className="w-12 h-12 min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-0)] flex items-center justify-center shrink-0"
              >
                <BossSigil sigil={raidState.currentBoss.sigil} size={32} />
              </button>
              <div className="min-w-0 flex-1">
                <h2 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold uppercase text-[var(--text-primary)] leading-tight truncate">
                  {raidState.currentBoss.name}
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                  <span className="text-[var(--text-muted)]">
                    Weakness: {raidState.currentBoss.weakness}
                  </span>
                  <span className="font-bold text-[#fbbf24] shrink-0">
                    +{raidState.currentBoss.rewardGold} G
                  </span>
                </div>
              </div>
            </div>

            {bossLoreOpen && (
              <div className="px-2.5 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-secondary)]">
                Gate Clear Bonus: +{raidState.currentBoss.rewardGold} G ({raidState.currentBoss.gauntletBadge}) · Execution Pool +{raidState.executionGoldTotal} G · Armor Break +{raidState.armorBreakGoldTotal} G
              </div>
            )}

            {/* Dual-Layer GPU ScaleX HP Bar */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono tabular-nums">
                <span className="text-[var(--text-secondary)]">BOSS HP</span>
                <span className="font-bold text-[var(--text-primary)]">
                  {raidState.currentBossHpRemaining.toLocaleString()} /{" "}
                  {raidState.currentBoss.hpMax.toLocaleString()}
                </span>
              </div>
              <div className="relative h-3 rounded-full bg-[var(--surface-0)] border border-[var(--border-subtle)] overflow-hidden">
                <div
                  className="h-full w-full origin-left boss-hp-fill transition-transform duration-300"
                  style={{ transform: `scaleX(${hpRatio})` }}
                />
                <div className="boss-hp-segments absolute inset-0 pointer-events-none" />
              </div>
            </div>

            {/* Floor-Gated Armor Break & Contract Status */}
            <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                <span
                  className={`font-bold ${
                    armorBreak.tier === "SHATTERED"
                      ? "text-[#4ade80]"
                      : armorBreak.tier === "CRACKED"
                        ? "text-[#fbbf24]"
                        : "text-[var(--text-secondary)]"
                  }`}
                >
                  ARMOR: {armorBreak.tier}
                  {armorBreak.pctBonus > 0
                    ? ` (+${Math.round(armorBreak.pctBonus * 100)}% DMG)`
                    : ""}
                </span>
                <span className="text-[var(--text-muted)] shrink-0">
                  Today {raidState.todayDamageDealt} DMG · Cap {raidState.todayDailyCapRemaining}
                </span>
              </div>
              {armorBreak.tier === "INTACT" && (
                <p className="text-[10px] font-mono text-[var(--text-muted)]">
                  Reach {crashFloorKcal}+ kcal ({todayTotals.kcal}), {minQuestProteinG}g P ({todayTotals.proteinG}g), {FAT_FLOOR_G}g fat ({todayTotals.fatG}g) to break armor.
                </p>
              )}
              {activeContract && (
                <p className="text-[10px] font-mono text-[var(--omad-accent,#c4b5fd)]">
                  Weekly Contract ({activeContract.kind.replace("_", " ")}): {activeContract.committedWorkouts} workouts · {activeContract.committedZone2Min}m Z2
                </p>
              )}
            </div>

            {/* Armory Link + Collapsible 9-Boss Horizon Strip Toggle */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  haptic("tick");
                  setHorizonExpanded((v) => !v);
                }}
                aria-expanded={horizonExpanded}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] text-xs font-mono font-semibold text-[var(--text-primary)] inline-flex items-center justify-between gap-2"
              >
                <span>
                  Horizon ({raidState.slainBosses.length}/{DUNGEON_BOSSES.length} slain)
                </span>
                {horizonExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              <Link
                href="/status#store"
                className="min-h-[44px] px-3 rounded-xl border border-[#f59e0b]/45 bg-[#f59e0b]/12 text-[#fbbf24] text-xs font-mono font-bold inline-flex items-center gap-1 shrink-0 [font-variant-ligatures:none]"
              >
                <Coins size={12} />
                <span>Armory -&gt;</span>
              </Link>
            </div>

            {horizonExpanded && (
              <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
                {DUNGEON_BOSSES.map((boss) => {
                  const isSlain = raidState.slainBosses.some((s) => s.id === boss.id);
                  const isCurrent = raidState.currentBoss.id === boss.id;
                  return (
                    <div
                      key={boss.id}
                      className={`p-2 rounded-xl border flex items-center justify-between gap-2 text-[11px] font-mono min-w-0 ${
                        isCurrent
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)]"
                          : isSlain
                            ? "bg-[#22c55e]/10 border-[#22c55e]/35 text-[#4ade80]"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-bold text-[var(--text-primary)]">
                          {boss.name}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] ml-1.5">
                          F{boss.campaignFloorMilestone}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                          {boss.gauntletBadge}
                        </span>
                        <span className="text-[10px] font-bold">
                          {isSlain ? "SLAIN" : isCurrent ? "ACTIVE" : `+${boss.rewardGold}G`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* SECTION B: 4 Disambiguated Iron Trials (Trial #1 visible above BottomNav!) */}
          <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
                FOUR IRON TRIALS (28D ROLL vs PEAK)
              </h2>
              {unclaimedTrials.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const res = store.claimIronTrialSurges(unclaimedTrials.map((t) => t.id));
                    if (res.xpAwarded > 0) {
                      haptic("quest");
                      playSystemPing();
                      addToast({
                        title: "TRIAL SURGE CLAIMED",
                        message: `+${res.xpAwarded} XP`,
                        variant: "quest",
                      });
                    }
                  }}
                  className="min-h-[44px] px-2.5 rounded-xl border border-[#f59e0b]/45 bg-[#f59e0b]/15 text-[#fbbf24] text-[10px] font-mono font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <Sparkles size={11} />
                  <span>Claim Surge</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {ironTrials.map((trial) => {
                const isBenchSeedOnly =
                  trial.id === "vulcan_push" &&
                  trial.peakKg <= 75 &&
                  !store.benchBest?.spotterConfirmed &&
                  !store.benchBest?.updatedAt;

                return (
                  <div
                    key={trial.id}
                    className={`p-2.5 rounded-xl border space-y-1.5 min-w-0 ${
                      trial.cleared
                        ? "bg-[#22c55e]/10 border-[#22c55e]/40"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <div className="font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase leading-snug text-[var(--text-primary)]">
                          {trial.name} - {trial.title}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)] leading-snug">
                          {trial.liftLabel} · 28d Roll {trial.currentRollingKg} kg · Peak{" "}
                          {trial.peakKg} kg
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-xs font-bold text-[var(--sys-accent-text,var(--sys-accent))] shrink-0">
                        {trial.pct}%
                      </span>
                    </div>

                    {isBenchSeedOnly && (
                      <div className="text-[10px] font-mono text-[#fbbf24]">
                        Baseline seed active (benchBest=75) - Log epoch press sets to verify progression
                      </div>
                    )}
                    {trial.spotterLocked && (
                      <div className="text-[10px] font-mono text-[#fbbf24]">
                        Spotter Gate: Confirm spotter checkbox for &gt;= 80 kg progression
                      </div>
                    )}

                    <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full w-full origin-left bg-[var(--sys-accent)] transition-transform duration-300"
                        style={{ transform: `scaleX(${Math.max(0, Math.min(1, trial.pct / 100))})` }}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {trial.waves.map((w) => (
                        <span
                          key={w.label}
                          className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                            w.cleared
                              ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80] font-bold"
                              : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                          }`}
                        >
                          {w.label}{w.cleared ? " SLAIN" : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: VESSEL & TDEE (<= 1010px mobile budget) */}
      {activeTab === "vessel" && (
        <div className="space-y-3 min-w-0">
          {/* SECTION C1: Vessel EMA + P25-P75 1-Line ETA + Chart */}
          <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <div className="sys-eyebrow text-[10px] text-[var(--sys-accent-text,var(--sys-accent))]">
                  VESSEL TREND &amp; ETA
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="font-mono tabular-nums text-xl font-extrabold text-[var(--text-primary)]">
                    {weightTrend.latestEmaKg.toFixed(1)} kg
                  </span>
                  <span className="font-mono tabular-nums text-xs text-[var(--text-secondary)]">
                    {weightTrend.weeklyRateKg !== null
                      ? `${weightTrend.weeklyRateKg > 0 ? "+" : ""}${weightTrend.weeklyRateKg} kg/wk`
                      : "Calibrating rate"}
                  </span>
                </div>
              </div>
              {weightTrend.recompWaterMask && (
                <span className="px-2 py-0.5 rounded-md border border-[#8b5cf6]/45 bg-[#8b5cf6]/15 text-[var(--omad-accent,#c4b5fd)] text-[10px] font-mono font-bold shrink-0">
                  Recomp Mask
                </span>
              )}
            </div>

            {/* Strictly 1-line P25-P75 ETA string (zero SVG CI ribbon) */}
            <p className="text-[11px] font-mono text-[var(--text-secondary)] truncate">
              Next Boss ({currentWeightBoss.targetKg} kg):{" "}
              {etaProjection.reachable && etaProjection.etaDateP25 && etaProjection.etaDateP75
                ? `${etaProjection.confidenceLabel} · ${etaProjection.etaDateP25}..${etaProjection.etaDateP75}`
                : etaProjection.confidenceLabel}
            </p>

            <WeightTrendChart series={weightTrend.series14d} height={124} />
          </section>

          {/* SECTION C2: Adaptive TDEE Check-In */}
          <section className="rounded-2xl sys-panel p-3.5 space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
                ADAPTIVE TDEE CHECK-IN
              </h2>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[var(--sys-accent-text,var(--sys-accent))] shrink-0">
                Est. TDEE:{" "}
                {maskEstTdee ? "calibrating" : `${tdeeCheckin.estimatedTdeeKcal} kcal`}
              </span>
            </div>

            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {tdeeCheckin.headline}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
              {tdeeCheckin.detail}
            </p>

            {(tdeeCheckin.deltaKcal !== 0 || tdeeCheckin.cooldownActive) && (
              <button
                type="button"
                disabled={Boolean(tdeeCheckin.cooldownActive) || tdeeCheckin.deltaKcal === 0}
                onClick={handleApplyTdee}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-accent)] text-xs font-mono font-bold disabled:opacity-50"
                style={{
                  background: "var(--sys-cta-bg, var(--sys-accent-2))",
                  color: "var(--sys-cta-fg, #ffffff)",
                }}
              >
                {tdeeCheckin.cooldownActive
                  ? `7d TDEE Cooldown Active (${tdeeCheckin.daysUntilNextCheckin ?? 1}d left)`
                  : `Apply ${tdeeCheckin.recommendedKcal} kcal Target (${tdeeCheckin.deltaKcal > 0 ? `+${tdeeCheckin.deltaKcal}` : tdeeCheckin.deltaKcal})`}
              </button>
            )}
          </section>

          {/* SECTION C3: 6 Canon Vessel Weight Boss Milestones (Permanent SLAIN) */}
          <section className="rounded-2xl sys-panel p-3.5 space-y-2 min-w-0">
            <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
              VESSEL MILESTONES
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {VESSEL_BOSSES.map((boss) => {
                const isSlain =
                  slainSet.has(boss.id) || store.weightEma <= boss.targetKg;
                const isActive = !isSlain && boss.id === currentWeightBoss.id;
                return (
                  <div
                    key={boss.id}
                    className={`p-2 rounded-xl border text-[11px] flex items-center justify-between gap-1.5 min-w-0 ${
                      isSlain
                        ? "bg-[#22c55e]/12 border-[#22c55e]/45 text-[#4ade80]"
                        : isActive
                          ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                    }`}
                  >
                    <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-[10px] truncate">
                      {boss.name}
                    </span>
                    <span className="font-mono tabular-nums text-[10px] font-bold shrink-0">
                      {isSlain ? "SLAIN" : `${boss.targetKg}kg`}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SECTION D: OMAD & SHADOW GUARD LEDGER + Inspect Full Chronicle */}
          <section className="rounded-2xl sys-panel p-3.5 space-y-2.5 min-w-0">
            <div className="sys-eyebrow text-[10px] text-[var(--omad-accent,#c4b5fd)]">
              OMAD &amp; SHADOW GUARD LEDGER
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono tabular-nums">
              <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                <div className="text-sm font-bold text-[var(--omad-accent,#c4b5fd)]">
                  {store.lateNightsSaved}
                </div>
                <div className="text-[9px] text-[var(--text-muted)] truncate">OMAD SEALS</div>
              </div>
              <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                <div className="text-sm font-bold text-[#4ade80]">
                  {zone2.zone2MinutesThisWeek}/{zone2.zone2TargetMin}m
                </div>
                <div className="text-[9px] text-[var(--text-muted)] truncate">WEEKLY Z2</div>
              </div>
              <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
                <div className="text-sm font-bold text-[#fbbf24]">
                  {streak.activeStreak}d
                </div>
                <div className="text-[9px] text-[var(--text-muted)] truncate">STREAK</div>
              </div>
            </div>

            <Link
              href="/log"
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-xs font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))] inline-flex items-center justify-center gap-1.5 [font-variant-ligatures:none]"
            >
              <span>Inspect Full Chronicle -&gt;</span>
            </Link>
          </section>
        </div>
      )}

      {debriefOpen && (
        <WeeklyDebriefModal open={debriefOpen} onClose={() => setDebriefOpen(false)} />
      )}
    </main>
  );
}
