"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Shield, Sliders, Sparkles, User } from "lucide-react";
import { ArmoryTab } from "@/components/status/ArmoryTab";
import { StatusTab } from "@/components/status/StatusTab";
import { SystemTab } from "@/components/status/SystemTab";
import { useToastStore } from "@/components/ui/system-toast";
import {
  computeAuthoritativeReadinessAndFatigue,
  computeDungeonRaidState,
  computePlayerIdentity,
} from "@/lib/boss-engine";
import {
  computeBestHistoricalStreaks,
  computeMonarchStatBreakdown,
  computeMovementStepEquiv,
  computeStreakAndCombo,
  evaluateShadowExtractions,
  getAllocatedStatPointsTotal,
  getAvailableStatPoints,
  levelFromMonarchXp,
  normalizeSplitId,
  useMonarchStore,
} from "@/lib/monarch-store";
import {
  getRawNativeAppInfo,
  getRawNativeHealthConnectStatus,
  isNativeApk,
  parseNativeAppInfo,
  parseNativeHealthConnectStatus,
  type NativeHealthConnectPayload,
} from "@/lib/native-bridge";
import { haptic } from "@/lib/sounds";
import { useTodayKey } from "@/lib/use-today-key";

type TabId = "status" | "armory" | "system";

const noopSubscribe = () => () => {};

function subscribeHash(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("hashchange", onStoreChange);
  return () => window.removeEventListener("hashchange", onStoreChange);
}

function getHashTabSnapshot(): TabId | null {
  if (typeof window === "undefined") return null;
  if (window.location.hash === "#store") return "armory";
  if (window.location.search.includes("tab=system")) return "system";
  return null;
}

function subscribeNativeOta(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("monarch:ota-ready", onStoreChange);
  window.addEventListener("monarch:ota-status", onStoreChange);
  return () => {
    window.removeEventListener("monarch:ota-ready", onStoreChange);
    window.removeEventListener("monarch:ota-status", onStoreChange);
  };
}

function subscribeHealthConnect(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const onVis = () => {
    if (document.visibilityState === "visible") onStoreChange();
  };
  window.addEventListener("monarch:hc-permissions", onStoreChange);
  window.addEventListener("monarch:hc-data", onStoreChange);
  document.addEventListener("visibilitychange", onVis);
  return () => {
    window.removeEventListener("monarch:hc-permissions", onStoreChange);
    window.removeEventListener("monarch:hc-data", onStoreChange);
    document.removeEventListener("visibilitychange", onVis);
  };
}

export default function HunterStatusPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  const urlTab = useSyncExternalStore(subscribeHash, getHashTabSnapshot, () => null);
  const [selectedTab, setSelectedTab] = useState<TabId | null>(null);
  const activeTab: TabId = selectedTab ?? urlTab ?? "status";

  const [hcSyncBusy, setHcSyncBusy] = useState(false);
  const [otaStatusNote, setOtaStatusNote] = useState<string | null>(null);

  const nativeApk = useSyncExternalStore(
    noopSubscribe,
    () => isNativeApk(),
    () => false
  );
  const rawNativeInfo = useSyncExternalStore(
    subscribeNativeOta,
    () => getRawNativeAppInfo(),
    () => ""
  );
  const nativeInfo = useMemo(() => parseNativeAppInfo(rawNativeInfo), [rawNativeInfo]);

  const rawHcStatus = useSyncExternalStore(
    subscribeHealthConnect,
    () => getRawNativeHealthConnectStatus(),
    () => ""
  );
  const hcStatus = useMemo(
    () => parseNativeHealthConnectStatus(rawHcStatus),
    [rawHcStatus]
  );

  const storeHasHydrated = store.hasHydrated;
  const hasUnseenUnlock = store.hasUnseenStatusUnlock;
  const markStatusViewed = store.markStatusViewed;

  // Mark status screen viewed on mount when hydrated
  useEffect(() => {
    if (!storeHasHydrated || !hasUnseenUnlock) return;
    markStatusViewed();
  }, [storeHasHydrated, hasUnseenUnlock, markStatusViewed]);

  useEffect(() => {
    if (!nativeApk) return;
    const onOtaStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<{ status?: string; message?: string }>).detail;
      if (detail?.message) setOtaStatusNote(detail.message);
    };
    const onOtaReady = (ev: Event) => {
      const detail = (ev as CustomEvent<{ version?: string }>).detail;
      if (detail?.version) setOtaStatusNote(`Update ${detail.version} ready to apply.`);
    };
    const onHcData = (ev: Event) => {
      const detail = (ev as CustomEvent<NativeHealthConnectPayload>).detail;
      setHcSyncBusy(false);
      if (detail && !detail.ok && detail.error) {
        addToast({
          title: "HEALTH CONNECT NOTICE",
          message: detail.error,
          variant: "warning",
        });
      }
    };
    window.addEventListener("monarch:ota-status", onOtaStatus);
    window.addEventListener("monarch:ota-ready", onOtaReady);
    window.addEventListener("monarch:hc-data", onHcData);
    return () => {
      window.removeEventListener("monarch:ota-status", onOtaStatus);
      window.removeEventListener("monarch:ota-ready", onOtaReady);
      window.removeEventListener("monarch:hc-data", onHcData);
    };
  }, [addToast, nativeApk]);

  const totalXp = store.legacyXp + store.earnedXp;
  const lvl = levelFromMonarchXp(totalXp);

  const identity = useMemo(
    () =>
      computePlayerIdentity({
        legacyXp: store.legacyXp,
        earnedXp: store.earnedXp,
        days: store.days,
        legacyWorkouts: store.legacyWorkouts,
        extractedShadowIds: store.extractedShadowIds,
        shadowGrades: store.shadowGrades,
        lowMana: store.lowMana,
        totalPrs: store.totalPrs,
        goldSpent: store.goldSpent,
        goldDebt: store.goldDebt,
        benchBest: store.benchBest,
        exerciseLogs: store.exerciseLogs,
        bestActiveStreak: store.bestActiveStreak,
        equippedTitleId: store.equippedTitleId,
        unlockedThemeIds: store.unlockedThemeIds,
        activeThemeId: store.activeThemeId,
        kcalTarget: store.kcalTarget,
        proteinTargetG: store.proteinTargetG,
        weightEma: store.weightEma,
        breathGuard: store.breathGuard,
        redGateByWeek: store.redGateByWeek,
        activeRedGateKeyChallenge: store.activeRedGateKeyChallenge,
        slainBossIds: store.slainBossIds,
        readingMinPages: store.readingMinPages,
      }),
    [store]
  );

  const raidState = useMemo(
    () => computeDungeonRaidState(store.days, todayKey, store),
    [store, todayKey]
  );
  const demonCastleFloor = raidState.demonCastleFloor;

  const readiness = useMemo(
    () => computeAuthoritativeReadinessAndFatigue(store),
    [store]
  );

  const statBreakdown = useMemo(
    () =>
      computeMonarchStatBreakdown({
        days: store.days,
        statAllocations: store.statAllocations,
        legacyWorkouts: store.legacyWorkouts,
        benchBest: store.benchBest,
        exerciseLogs: store.exerciseLogs,
        totalPrs: store.totalPrs,
        weightEma: store.weightEma,
        lateNightsSaved: store.lateNightsSaved,
        kcalTarget: store.kcalTarget,
        books: store.books,
        bestActiveStreak: store.bestActiveStreak,
      }),
    [store]
  );

  const availablePts = getAvailableStatPoints(store);
  const allocatedTotal = getAllocatedStatPointsTotal(store.statAllocations);
  const streak = computeStreakAndCombo(store.days);
  const bestHist = computeBestHistoricalStreaks(store.days);
  const bestStreak = Math.max(
    store.bestActiveStreak ?? 0,
    streak.activeStreak,
    bestHist.bestActiveStreak
  );
  const shadowExtraction = evaluateShadowExtractions(store);
  const extractedShadowSet = new Set([
    ...(store.extractedShadowIds ?? ["igris"]),
    ...shadowExtraction.extractedIds,
  ]);
  const bellionActive = extractedShadowSet.has("bellion");

  const totalWorkoutsCompleted =
    (store.legacyWorkouts ?? 0) +
    Object.values(store.days ?? {}).reduce(
      (sum, d) => sum + (d?.workouts?.length ?? 0),
      0
    );
  const cardioSportSessions = Object.values(store.days ?? {}).reduce((sum, d) => {
    const sportMovements = (d?.movements ?? []).filter(
      (m) => m.kind !== "steps_10k" && m.kind !== "steps_15k"
    );
    return sum + sportMovements.length;
  }, 0);
  const cumulativeEffectiveSteps = Object.values(store.days ?? {}).reduce((sum, d) => {
    if (!d) return sum;
    return sum + Math.max(d.samsungSteps ?? 0, computeMovementStepEquiv(d).effectiveSteps);
  }, 0);
  const benchBestLogs = Object.values(store.days ?? {}).flatMap((d) =>
    (d?.workouts ?? [])
      .filter((w) => normalizeSplitId(w.split) === "upper_a")
      .map((w) => w.e1rm ?? 0)
  );
  const benchHeavyE1rm = Math.max(
    store.benchBest?.e1rm ?? 0,
    ...benchBestLogs
  );

  return (
    <main className="min-h-dvh pb-[calc(80px+env(safe-area-inset-bottom))] px-3 sm:px-4 pt-3 max-w-xl mx-auto space-y-3 overflow-x-hidden">
      {/* Compact 2-Row Header (zero overlapping pill/Gold bloat) */}
      <header className="space-y-1 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <User size={18} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} className="shrink-0" />
            <h1 className="font-[family-name:var(--font-rajdhani)] text-xl font-bold uppercase tracking-wider text-[var(--text-primary)] truncate">
              HUNTER STATUS
            </h1>
          </div>
          <span
            className="font-mono tabular-nums text-[10px] font-bold px-2 py-1 rounded-lg border shrink-0 whitespace-nowrap"
            style={{
              backgroundColor: "rgba(var(--sys-rgb), 0.14)",
              borderColor: "rgba(var(--sys-rgb), 0.45)",
              color: "var(--sys-accent-text, var(--sys-accent))",
            }}
          >
            {lvl.rank.title.toUpperCase()} HUNTER · F{demonCastleFloor}
          </span>
        </div>
        <p className="text-[11px] font-mono text-[var(--text-muted)] truncate">
          {identity.jobClass} · {extractedShadowSet.size}/6 Shadows · Floor {demonCastleFloor} ({identity.floorRankBadge.label} Gate)
        </p>
      </header>

      {/* 3 Equal-Width >=44px Tabs (No 9+ alert spam badge) */}
      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Status sections">
        {(
          [
            { id: "status" as TabId, label: "STATUS", icon: Sparkles },
            { id: "armory" as TabId, label: "ARMORY", icon: Shield },
            { id: "system" as TabId, label: "SYSTEM", icon: Sliders },
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                haptic("tick");
                setSelectedTab(tab.id);
              }}
              className={`min-h-[44px] px-2 rounded-xl border text-xs font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors ${
                active
                  ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
                  : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
              }`}
            >
              <Icon size={13} className="shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === "status" && (
        <StatusTab
          levelInfo={lvl}
          identity={identity}
          demonCastleFloor={demonCastleFloor}
          readiness={readiness}
          statBreakdown={statBreakdown}
          availablePts={availablePts}
          allocatedTotal={allocatedTotal}
          comboMultiplier={streak.comboMultiplier}
          bestStreak={bestStreak}
        />
      )}

      {activeTab === "armory" && (
        <ArmoryTab
          identity={identity}
          demonCastleFloor={demonCastleFloor}
          extractedShadowSet={extractedShadowSet}
          shadowExtraction={shadowExtraction}
          streakShieldUsed={streak.igrisShieldedThisWeek}
          bellionActive={bellionActive}
          totalWorkoutsCompleted={totalWorkoutsCompleted}
          cardioSportSessions={cardioSportSessions}
          cumulativeEffectiveSteps={cumulativeEffectiveSteps}
          benchHeavyE1rm={benchHeavyE1rm}
          level={lvl.level}
        />
      )}

      {activeTab === "system" && (
        <SystemTab
          todayKey={todayKey}
          nativeApk={nativeApk}
          nativeInfo={nativeInfo}
          hcStatus={hcStatus}
          otaStatusNote={otaStatusNote}
          setOtaStatusNote={setOtaStatusNote}
          hcSyncBusy={hcSyncBusy}
          setHcSyncBusy={setHcSyncBusy}
        />
      )}
    </main>
  );
}
