"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import {
  Activity,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CloudUpload,
  Coins,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShoppingBag,
  Sliders,
  Smartphone,
  Sparkles,
  Ticket,
  Upload,
} from "lucide-react";
import { RadarChart } from "@/components/ui/radar-chart";
import { XPRing } from "@/components/ui/xp-ring";
import { useToastStore } from "@/components/ui/system-toast";
import { buildAiCoachBrief } from "@/lib/analytics-engine";
import { SHADOW_PASSIVES } from "@/lib/monarch-catalog";
import {
  computeMonarchStatBreakdown,
  computeMovementStepEquiv,
  computePlayerIdentity,
  computeStreakAndCombo,
  evaluateShadowExtractions,
  getAllocatedStatPointsTotal,
  getAvailableStatPoints,
  isBellionUnlocked,
  levelFromMonarchXp,
  normalizeSplitId,
  SHADOW_EXTRACTION_RULES,
  SYSTEM_STORE_ITEMS,
  SYSTEM_TITLES,
  useMonarchStore,
  type FatigueBand,
} from "@/lib/monarch-store";
import { STAT_COLORS, type PlayerStats } from "@/lib/stats";
import { useTodayKey } from "@/lib/use-today-key";
import { haptic, playQuestComplete, playShadowArise, playSystemPing } from "@/lib/sounds";
import {
  applyNativeOtaUpdate,
  checkNativeOtaUpdate,
  getRawNativeAppInfo,
  getRawNativeHealthConnectStatus,
  isNativeApk,
  parseNativeAppInfo,
  parseNativeHealthConnectStatus,
  requestNativeHealthConnectPermissions,
  syncNativeHealthConnect,
  type NativeHealthConnectPayload,
} from "@/lib/native-bridge";

type StatusTab = "status" | "armory" | "system";

const noopSubscribe = () => () => {};

function subscribeHash(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("hashchange", onStoreChange);
  return () => window.removeEventListener("hashchange", onStoreChange);
}

function getHashTabSnapshot(): StatusTab | null {
  if (typeof window === "undefined") return null;
  return window.location.hash === "#store" ? "armory" : null;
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

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 16);
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const S25_INTENTS = [
  { label: "5m No-Skip Floor", url: "/?quick=noskip" },
  { label: "Hebe's Salsa + Chicken", url: "/?quick=salsa-stack" },
  { label: "5 PM Whey+Skyr & Seal OMAD", url: "/?quick=seal-fast" },
  { label: "AB's Proteinmaxx Raid", url: "/?quick=abs-raid" },
  { label: "Open CG Combat HUD", url: "/?sheet=gate" },
];

type ShadowGrade = "Normal" | "Knight" | "Elite Knight" | "General" | "Marshal";

function computeShadowGrade(
  shadowId: string,
  level: number,
  totalWorkouts: number,
  bestStreak: number
): { grade: ShadowGrade; badgeClass: string } {
  const tierScore =
    level +
    Math.floor(totalWorkouts * 0.6) +
    Math.floor(bestStreak * 0.8) +
    (shadowId === "bellion" ? 30 : shadowId === "igris" || shadowId === "beru" ? 8 : 0);

  if (shadowId === "bellion" || tierScore >= 72) {
    return {
      grade: "Marshal",
      badgeClass: "bg-[#f59e0b]/18 border-[#f59e0b]/55 text-[#fcd34d]",
    };
  }
  if (tierScore >= 52) {
    return {
      grade: "General",
      badgeClass: "bg-[#a855f7]/20 border-[#a855f7]/55 text-[#d8b4fe]",
    };
  }
  if (tierScore >= 36) {
    return {
      grade: "Elite Knight",
      badgeClass: "bg-[#ef4444]/16 border-[#ef4444]/45 text-[#fca5a5]",
    };
  }
  if (tierScore >= 20) {
    return {
      grade: "Knight",
      badgeClass: "bg-[#06b6d4]/18 border-[#06b6d4]/45 text-[#67e8f9]",
    };
  }
  return {
    grade: "Normal",
    badgeClass: "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]",
  };
}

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
  STEADY: "text-[#67e8f9]",
  STRAINED: "text-[#fbbf24]",
  CRITICAL: "text-[#fca5a5]",
};

function DailyTargetsForm({
  initialKcal,
  initialProtein,
  initialSteps,
  initialPages,
  onSave,
}: {
  initialKcal: number;
  initialProtein: number;
  initialSteps: number;
  initialPages: number;
  onSave: (targets: {
    kcalTarget: number;
    proteinTargetG: number;
    stepTarget: number;
    readingMinPages: number;
  }) => void;
}) {
  const [targetKcal, setTargetKcal] = useState(String(initialKcal || 1800));
  const [targetProtein, setTargetProtein] = useState(String(initialProtein || 165));
  const [targetSteps, setTargetSteps] = useState(String(initialSteps || 12000));
  const [targetPages, setTargetPages] = useState(String(initialPages || 5));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave({
      kcalTarget: Number(targetKcal) || 1800,
      proteinTargetG: Number(targetProtein) || 165,
      stepTarget: Number(targetSteps) || 12000,
      readingMinPages: Number(targetPages) || 5,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-2 gap-2.5">
      <div>
        <label className="block text-[10px] text-[var(--text-muted)] mb-1">
          Calories (min 1450)
        </label>
        <input
          type="number"
          min={1450}
          max={3500}
          value={targetKcal}
          onChange={(e) => setTargetKcal(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
        />
      </div>
      <div>
        <label className="block text-[10px] text-[var(--text-muted)] mb-1">
          Protein floor (g)
        </label>
        <input
          type="number"
          min={100}
          max={260}
          value={targetProtein}
          onChange={(e) => setTargetProtein(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
        />
      </div>
      <div>
        <label className="block text-[10px] text-[var(--text-muted)] mb-1">
          Step goal
        </label>
        <input
          type="number"
          min={4000}
          max={30000}
          step={500}
          value={targetSteps}
          onChange={(e) => setTargetSteps(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
        />
      </div>
      <div>
        <label className="block text-[10px] text-[var(--text-muted)] mb-1">
          Reading min (pages)
        </label>
        <input
          type="number"
          min={1}
          max={100}
          value={targetPages}
          onChange={(e) => setTargetPages(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
        />
      </div>
      <button
        type="submit"
        className="col-span-2 h-9 rounded-xl bg-[var(--surface-2)] hover:bg-[var(--surface-3)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
      >
        Save daily targets
      </button>
    </form>
  );
}

export default function HunterStatusPage() {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);
  const todayKey = useTodayKey();

  const hashTab = useSyncExternalStore(subscribeHash, getHashTabSnapshot, () => null);
  const [selectedTab, setSelectedTab] = useState<StatusTab | null>(null);
  const activeTab: StatusTab = selectedTab ?? hashTab ?? "status";

  const [titlesOpen, setTitlesOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [hcSyncBusy, setHcSyncBusy] = useState(false);
  const [otaStatusNote, setOtaStatusNote] = useState<string | null>(null);
  const [selectedStat, setSelectedStat] = useState<keyof PlayerStats | null>("STR");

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
  const nativeInfo = useMemo(
    () => parseNativeAppInfo(rawNativeInfo),
    [rawNativeInfo]
  );
  const rawHcStatus = useSyncExternalStore(
    subscribeHealthConnect,
    () => getRawNativeHealthConnectStatus(),
    () => ""
  );
  const hcStatus = useMemo(
    () => parseNativeHealthConnectStatus(rawHcStatus),
    [rawHcStatus]
  );

  useEffect(() => {
    if (!nativeApk) return;
    const onOtaStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<{ status?: string; message?: string }>).detail;
      if (detail?.message) {
        setOtaStatusNote(detail.message);
      } else if (detail?.status) {
        setOtaStatusNote(detail.status);
      }
    };
    const onOtaReady = () => {
      setOtaStatusNote("Update downloaded and ready to apply.");
    };
    const onHcData = (ev: Event) => {
      const detail = (ev as CustomEvent<NativeHealthConnectPayload>).detail;
      setHcSyncBusy(false);
      if (detail && !detail.ok && detail.error) {
        addToast({
          title: "HEALTH CONNECT ERROR",
          message: detail.error,
          variant: "warning",
        });
      }
    };
    const onHcPermissions = () => {
      setHcSyncBusy(false);
    };
    window.addEventListener("monarch:ota-status", onOtaStatus);
    window.addEventListener("monarch:ota-ready", onOtaReady);
    window.addEventListener("monarch:hc-data", onHcData);
    window.addEventListener("monarch:hc-permissions", onHcPermissions);
    return () => {
      window.removeEventListener("monarch:ota-status", onOtaStatus);
      window.removeEventListener("monarch:ota-ready", onOtaReady);
      window.removeEventListener("monarch:hc-data", onHcData);
      window.removeEventListener("monarch:hc-permissions", onHcPermissions);
    };
  }, [nativeApk, addToast]);

  function handleSelectTab(tab: StatusTab) {
    haptic("tick");
    setSelectedTab(tab);
    if (typeof window !== "undefined" && tab !== "armory" && window.location.hash === "#store") {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }

  const sheetUrl = store.ledgerSheetId.trim()
    ? `https://docs.google.com/spreadsheets/d/${store.ledgerSheetId.trim()}/edit`
    : "";

  async function handleSyncNow() {
    setSyncing(true);
    const res = await store.syncWithLedger();
    setSyncing(false);
    addToast({
      title: res.ok ? "2-WAY LEDGER SYNCED" : "SYNC STATUS",
      message: res.message,
      variant: res.ok ? "success" : "warning",
    });
  }

  async function handleCloudBackup() {
    setCloudBusy(true);
    const res = await store.backupSnapshotToLedger();
    setCloudBusy(false);
    addToast({
      title: res.ok ? "CLOUD SNAPSHOT SAVED" : "BACKUP FAILED",
      message: res.message,
      variant: res.ok ? "success" : "warning",
    });
  }

  async function handleCloudRestore() {
    setCloudBusy(true);
    const res = await store.restoreSnapshotFromLedger();
    setCloudBusy(false);
    addToast({
      title: res.ok ? "CLOUD STATE RESTORED" : "RESTORE FAILED",
      message: res.message,
      variant: res.ok ? "success" : "warning",
    });
  }

  function handleSaveTargets(targets: {
    kcalTarget: number;
    proteinTargetG: number;
    stepTarget: number;
    readingMinPages: number;
  }) {
    store.setTargets(targets);
    addToast({
      title: "TARGETS UPDATED",
      message: `${Math.max(1450, targets.kcalTarget)} kcal · ${Math.max(100, targets.proteinTargetG)}g P`,
      variant: "success",
    });
  }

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
        lowMana: store.lowMana,
        totalPrs: store.totalPrs,
        goldSpent: store.goldSpent,
        benchBest: store.benchBest,
        exerciseLogs: store.exerciseLogs,
        bestActiveStreak: store.bestActiveStreak,
        equippedTitleId: store.equippedTitleId,
        unlockedThemeIds: store.unlockedThemeIds,
        activeThemeId: store.activeThemeId,
      }),
    [
      store.legacyXp,
      store.earnedXp,
      store.days,
      store.legacyWorkouts,
      store.extractedShadowIds,
      store.lowMana,
      store.totalPrs,
      store.goldSpent,
      store.benchBest,
      store.exerciseLogs,
      store.bestActiveStreak,
      store.equippedTitleId,
      store.unlockedThemeIds,
      store.activeThemeId,
    ]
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
    [
      store.days,
      store.statAllocations,
      store.legacyWorkouts,
      store.benchBest,
      store.exerciseLogs,
      store.totalPrs,
      store.weightEma,
      store.lateNightsSaved,
      store.kcalTarget,
      store.books,
      store.bestActiveStreak,
    ]
  );
  const stats = statBreakdown.totals;
  const availablePts = getAvailableStatPoints(store);
  const allocatedTotal = getAllocatedStatPointsTotal(store.statAllocations);
  const streak = computeStreakAndCombo(store.days);
  const bestStreak = Math.max(store.bestActiveStreak ?? 0, streak.activeStreak);
  const bellionActive = isBellionUnlocked(store);
  const shadowExtraction = evaluateShadowExtractions(store);
  const extractedShadowSet = new Set([
    ...(store.extractedShadowIds ?? ["igris"]),
    ...shadowExtraction.extractedIds,
  ]);
  const totalWorkoutsCompleted =
    (store.legacyWorkouts ?? 0) +
    Object.values(store.days ?? {}).reduce(
      (sum, d) =>
        sum +
        ((d.workouts?.length ?? 0) > 0
          ? d.workouts.length
          : d.survivalFloorCleared
            ? 1
            : 0),
      0
    );
  const cardioSportSessions = Object.values(store.days ?? {}).reduce((sum, d) => {
    const mvCount = (d.movements ?? []).filter(
      (m) => m.kind !== "steps_10k" && m.kind !== "steps_15k"
    ).length;
    const cardioWoCount = (d.workouts ?? []).filter(
      (w) => normalizeSplitId(w.split as unknown as string) === "cardio_pool"
    ).length;
    return sum + mvCount + cardioWoCount;
  }, 0);
  const cumulativeEffectiveSteps = Object.values(store.days ?? {}).reduce(
    (sum, d) => sum + computeMovementStepEquiv(d).effectiveSteps,
    0
  );
  const benchHeavyE1rm = Math.max(
    store.benchBest?.e1rm ?? 0,
    store.exerciseLogs?.cg_bench_heavy?.bestE1rm ?? 0
  );
  const shadowCards = [
    ...SHADOW_PASSIVES,
    ...SHADOW_EXTRACTION_RULES.filter(
      (rule) => !SHADOW_PASSIVES.some((sh) => sh.id === rule.id)
    ).map((rule) => ({
      id: rule.id,
      name: rule.name,
      role: rule.title,
      trigger: rule.reason,
    })),
  ];
  const extractedCount = shadowCards.filter((sh) => {
    const rule = SHADOW_EXTRACTION_RULES.find((r) => r.id === sh.id);
    return rule ? extractedShadowSet.has(sh.id) : true;
  }).length;

  const maxStat = Math.max(
    50,
    stats.STR,
    stats.AGI,
    stats.VIT,
    stats.INT,
    stats.DSC
  );

  const radarData = [
    { label: "STR", value: stats.STR, max: maxStat },
    { label: "AGI", value: stats.AGI, max: maxStat },
    { label: "VIT", value: stats.VIT, max: maxStat },
    { label: "INT", value: stats.INT, max: maxStat },
    { label: "DSC", value: stats.DSC, max: maxStat },
  ];

  const themeItems = SYSTEM_STORE_ITEMS.filter((it) => it.category === "theme");
  const passItems = SYSTEM_STORE_ITEMS.filter((it) => it.category === "pass");
  const purchases = useMemo(
    () => store.storePurchases ?? [],
    [store.storePurchases]
  );
  const passCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of purchases) {
      map[p.itemId] = (map[p.itemId] ?? 0) + 1;
    }
    return map;
  }, [purchases]);

  function handleDownloadBackup() {
    const raw = store.exportJson();
    const blob = new Blob([raw], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `monarch-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast({ title: "BACKUP DOWNLOADED", variant: "success" });
  }

  async function handleCopyBackup() {
    try {
      await navigator.clipboard.writeText(store.exportJson());
      addToast({ title: "JSON COPIED TO CLIPBOARD", variant: "info" });
    } catch {
      addToast({ title: "CLIPBOARD BLOCKED", variant: "danger" });
    }
  }

  async function handleCopyAiBrief() {
    try {
      const brief = buildAiCoachBrief(store, todayKey);
      await navigator.clipboard.writeText(brief);
      playSystemPing();
      addToast({ title: "14-DAY AI BRIEF COPIED", variant: "info" });
    } catch {
      addToast({ title: "CLIPBOARD BLOCKED", variant: "danger" });
    }
  }

  function handleImport() {
    const res = store.importJson(importText);
    if (res.ok) {
      setImportOpen(false);
      setImportText("");
      addToast({ title: "STATE RESTORED CLEANLY", variant: "success" });
    } else {
      addToast({
        title: "IMPORT FAILED",
        message: res.error,
        variant: "danger",
      });
    }
  }

  const activeBreakdown = selectedStat
    ? statBreakdown.breakdown[selectedStat]
    : null;

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-5 pt-3 pb-24 space-y-3">
      {/* CANON STATUS HEADER */}
      <header className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Image
            src="/icon-192.png"
            alt="Shadow Monarch Crest"
            width={28}
            height={28}
            className="w-7 h-7 rounded-lg border shrink-0"
            style={{
              borderColor: "rgba(var(--sys-rgb), 0.45)",
              boxShadow: "0 0 12px rgba(var(--sys-rgb), 0.22)",
            }}
            priority
          />
          <h1 className="font-[family-name:var(--font-rajdhani)] text-lg font-bold uppercase tracking-wider text-[var(--text-primary)] leading-tight truncate">
            PLAYER STATUS
          </h1>
        </div>
        <a
          href="#store"
          onClick={() => handleSelectTab("armory")}
          className="shrink-0 px-2.5 py-1 rounded-full bg-[#f59e0b]/15 border border-[#f59e0b]/45 font-mono tabular-nums text-[11px] font-bold text-[#fbbf24] inline-flex items-center gap-1 hover:bg-[#f59e0b]/25 transition-colors"
        >
          <Coins size={11} />
          <span>{identity.goldBalance.toLocaleString()} G</span>
        </a>
      </header>

      {/* 3-TAB SEGMENTED CONTROL (Status | Armory | System) */}
      <nav
        aria-label="Status window tabs"
        className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)]"
      >
        {(
          [
            { id: "status", label: "Status" },
            { id: "armory", label: "Armory" },
            { id: "system", label: "System" },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              aria-current={active ? "page" : undefined}
              className={`h-8 px-2 rounded-lg font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider transition-all min-w-0 truncate border ${
                active
                  ? ""
                  : "text-[var(--text-muted)] hover:text-[var(--text-secondary)] border-transparent"
              }`}
              style={
                active
                  ? {
                      backgroundColor: "rgba(var(--sys-rgb), 0.18)",
                      borderColor: "rgba(var(--sys-rgb), 0.52)",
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

      {/* TAB 1: STATUS */}
      {activeTab === "status" && (
        <div className="space-y-3">
          <section
            aria-label="Canon Status Window"
            className="rounded-2xl sys-panel p-3.5 space-y-3 min-w-0 max-w-full"
          >
            {/* Canon Jin-Woo Identity Grid */}
            <div className="grid grid-cols-2 gap-1.5 p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[11px]">
              <div className="min-w-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)] block">
                  NAME
                </span>
                <span className="font-[family-name:var(--font-rajdhani)] text-sm font-bold tracking-wider text-[var(--text-primary)] truncate block">
                  PIYUSH
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)] block">
                  LEVEL
                </span>
                {!store.hasHydrated ? (
                  <span
                    className="inline-block h-4 w-20 rounded bg-[var(--surface-2)] animate-pulse"
                    aria-label="Loading level"
                  />
                ) : (
                  <span
                    className="font-mono tabular-nums text-xs font-bold truncate block"
                    style={{ color: "var(--sys-accent)" }}
                  >
                    {lvl.level} ({lvl.rank.title})
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)] block">
                  JOB
                </span>
                <span className="font-semibold text-[var(--text-primary)] truncate block">
                  {identity.jobClass}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)] block">
                  TITLE
                </span>
                <span className="font-semibold text-[#c4b5fd] truncate block">
                  {identity.equippedTitle?.name ?? "None"}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)] block">
                  FATIGUE
                </span>
                <span
                  className={`font-mono tabular-nums font-bold truncate block ${FATIGUE_STYLES[identity.fatigueBand]}`}
                >
                  {identity.fatigueScore}/100 ({identity.fatigueBand})
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-[var(--text-muted)] block">
                  GOLD
                </span>
                <span className="font-mono tabular-nums font-bold text-[#fbbf24] truncate block">
                  {identity.goldBalance.toLocaleString()} G
                </span>
              </div>
              {identity.nextJobClass && identity.nextJobRequirement && (
                <div className="col-span-2 pt-1.5 mt-0.5 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] truncate">
                  Next Job:{" "}
                  <span className="text-[var(--text-secondary)] font-medium">
                    {identity.nextJobClass}
                  </span>{" "}
                  ({identity.nextJobRequirement})
                </div>
              )}
            </div>

            {/* XP Ring + 5-Stat Radar */}
            <div className="flex flex-row items-center justify-around gap-2 min-w-0">
              <XPRing
                level={lvl.level}
                xpProgress={lvl.xpIntoLevel / Math.max(lvl.currentLevelXp, 1)}
                rank={lvl.rank.title}
                size={104}
              />
              <RadarChart stats={radarData} size={172} />
            </div>

            {/* Combo / Streak / Best Trend Tiles */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 text-center font-mono tabular-nums text-[11px]">
              <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
                <div className="text-[9px] text-[var(--text-muted)] truncate">XP MULTIPLIER</div>
                <div
                  className="text-sm font-bold mt-0.5 truncate"
                  style={{ color: "var(--sys-accent)" }}
                >
                  {streak.comboMultiplier}x
                </div>
              </div>
              <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
                <div className="text-[9px] text-[var(--text-muted)] truncate">BEST STREAK</div>
                <div className="text-sm font-bold text-[#4ade80] mt-0.5 truncate">
                  {bestStreak}d
                </div>
              </div>
              <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0 overflow-hidden">
                <div className="text-[9px] text-[var(--text-muted)] truncate">BEST TREND</div>
                <div className="text-sm font-bold text-[#c4b5fd] mt-0.5 truncate">
                  {store.bestWeightEma} kg
                </div>
              </div>
            </div>

            {/* Interactive Multi-Source Stat Breakdown & Point Allocation */}
            <div className="space-y-2.5 min-w-0">
              <div className="px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <p className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] truncate">
                    STATUS POINT ALLOCATION
                  </p>
                  <p
                    className="font-mono tabular-nums text-xs font-bold mt-0.5 truncate"
                    style={{
                      color: availablePts > 0 ? "var(--sys-accent)" : "var(--text-secondary)",
                    }}
                  >
                    {availablePts > 0 ? `+${availablePts} PTS AVAILABLE` : "0 PTS AVAILABLE"}
                  </p>
                </div>
                {allocatedTotal > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      store.resetStatAllocations();
                      haptic("tick");
                      playSystemPing();
                    }}
                    className="shrink-0 h-7 px-2.5 rounded-lg bg-[var(--surface-2)] hover:bg-[var(--surface-3)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-white inline-flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw size={11} />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-5 gap-1 sm:gap-1.5 text-center">
                {(Object.keys(stats) as Array<keyof PlayerStats>).map((k) => {
                  const allocBonus = Math.max(0, Math.floor(store.statAllocations?.[k] ?? 0));
                  const entry = statBreakdown.breakdown[k];
                  const isSelected = selectedStat === k;
                  const topSource = entry.sources[0];
                  const compactSummary =
                    allocBonus > 0
                      ? `+${allocBonus} alloc`
                      : topSource
                        ? `${formatShortSourceLabel(topSource.label)}+${topSource.value}`
                        : "0 src";

                  return (
                    <div
                      key={k}
                      className={`py-1.5 px-1 sm:p-1.5 rounded-xl border flex flex-col items-center gap-1 min-w-0 overflow-hidden transition-all ${
                        isSelected
                          ? "bg-[var(--surface-2)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                      }`}
                      style={
                        isSelected
                          ? {
                              borderColor: "rgba(var(--sys-rgb), 0.65)",
                              boxShadow: "0 0 12px rgba(var(--sys-rgb), 0.16)",
                            }
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        onClick={() => {
                          haptic("tick");
                          setSelectedStat((prev) => (prev === k ? null : k));
                        }}
                        aria-expanded={isSelected}
                        aria-label={`Inspect ${k} multi-source breakdown`}
                        className="w-full flex flex-col items-center gap-0.5 min-w-0 overflow-hidden cursor-pointer"
                      >
                        <div className="flex items-center justify-center gap-0.5 w-full min-w-0">
                          <span
                            className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold"
                            style={{ color: STAT_COLORS[k] }}
                          >
                            {k}
                          </span>
                          {isSelected ? (
                            <ChevronUp size={9} className="text-[var(--text-secondary)] shrink-0" />
                          ) : (
                            <ChevronDown size={9} className="text-[var(--text-muted)] shrink-0" />
                          )}
                        </div>
                        <div className="font-mono tabular-nums text-xs font-bold leading-none text-[var(--text-primary)]">
                          {stats[k]}
                        </div>
                        <div className="font-mono tabular-nums text-[9px] sm:text-[10px] text-[var(--text-muted)] truncate w-full leading-tight mt-0.5">
                          {compactSummary}
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={availablePts <= 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          store.allocateStatPoint(k);
                          haptic("tick");
                          playSystemPing();
                        }}
                        aria-label={`Allocate point to ${k}`}
                        className="w-full min-w-0 h-6 rounded-lg border disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center transition-colors"
                        style={{
                          backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                          borderColor: "rgba(var(--sys-rgb), 0.42)",
                          color: "var(--sys-accent)",
                        }}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Expanded Multi-Source Breakdown Drawer */}
              {selectedStat && activeBreakdown && (
                <div
                  className="p-3 rounded-xl bg-[var(--surface-0)] border space-y-2"
                  style={{ borderColor: "rgba(var(--sys-rgb), 0.35)" }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono tabular-nums font-bold text-[var(--text-primary)]">
                      <span style={{ color: STAT_COLORS[selectedStat] }}>{selectedStat}</span>{" "}
                      {activeBreakdown.total}
                      {activeBreakdown.sources.length > 0 ? " =" : ""}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      Tap stat cards to compare sources
                    </span>
                  </div>
                  {activeBreakdown.sources.length > 0 ? (
                    <>
                      <p className="font-mono tabular-nums text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {activeBreakdown.sources
                          .map((s) => `${s.label} +${s.value}`)
                          .join(" · ")}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeBreakdown.sources.map((src) => (
                          <span
                            key={src.label}
                            className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] border border-[var(--border-subtle)] font-mono tabular-nums text-[10px] text-[var(--text-primary)]"
                          >
                            {src.label}:{" "}
                            <span style={{ color: "var(--sys-accent)" }}>+{src.value}</span>
                          </span>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      No stat sources logged yet for {selectedStat}. Complete workouts, cardio, OMAD seals, or allocate points.
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* COMPACT EQUIPPED TITLE BAR + COLLAPSIBLE TITLE DRAWER */}
          <section aria-label="Equipped Title" className="rounded-2xl sys-panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="sys-eyebrow inline-flex items-center gap-1">
                    <Award size={11} /> EQUIPPED TITLE
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)] font-mono text-[9px] text-[var(--text-secondary)]">
                    {identity.equippedTitle.bonusTag}
                  </span>
                </div>
                <p className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-sm text-[var(--text-primary)] truncate">
                  {identity.equippedTitle.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic("tick");
                  setTitlesOpen((v) => !v);
                }}
                aria-expanded={titlesOpen}
                className="shrink-0 h-8 px-2.5 rounded-xl border font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors"
                style={{
                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                  borderColor: "rgba(var(--sys-rgb), 0.42)",
                  color: "var(--sys-accent)",
                }}
              >
                <span>
                  Change Title ({identity.unlockedTitles.length}/{SYSTEM_TITLES.length})
                </span>
                {titlesOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            </div>

            {titlesOpen && (
              <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SYSTEM_TITLES.map((title) => {
                  const isUnlocked = identity.unlockedTitleIds.includes(title.id);
                  const isEquipped = identity.equippedTitle.id === title.id;
                  return (
                    <div
                      key={title.id}
                      className={`p-3 rounded-xl border text-xs flex flex-col justify-between gap-2 transition-colors min-w-0 ${
                        isEquipped
                          ? "bg-[var(--surface-2)]"
                          : isUnlocked
                            ? "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                            : "bg-[var(--surface-0)] border-[var(--border-subtle)] opacity-65"
                      }`}
                      style={
                        isEquipped
                          ? {
                              borderColor: "rgba(var(--sys-rgb), 0.65)",
                              boxShadow: "0 0 16px rgba(var(--sys-rgb), 0.14)",
                            }
                          : undefined
                      }
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-sm text-[var(--text-primary)] truncate">
                            {title.name}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)] font-mono text-[9px] text-[var(--text-secondary)]">
                            {title.bonusTag}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                          {title.description}
                        </p>
                      </div>

                      {isUnlocked ? (
                        <button
                          type="button"
                          disabled={isEquipped}
                          onClick={() => {
                            const res = store.equipTitle(title.id);
                            if (res.ok) {
                              haptic("tick");
                              playSystemPing();
                              addToast({
                                title: `TITLE EQUIPPED: ${title.name.toUpperCase()}`,
                                variant: "success",
                              });
                            }
                          }}
                          className={`h-7 px-2.5 rounded-lg font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1 transition-colors border ${
                            isEquipped
                              ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                              : "hover:opacity-90"
                          }`}
                          style={
                            !isEquipped
                              ? {
                                  backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                                  borderColor: "rgba(var(--sys-rgb), 0.42)",
                                  color: "var(--sys-accent)",
                                }
                              : undefined
                          }
                        >
                          {isEquipped ? (
                            <>
                              <Check size={11} />
                              <span>EQUIPPED ✓</span>
                            </>
                          ) : (
                            <span>EQUIP</span>
                          )}
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 text-[10px] font-mono text-[#fbbf24]">
                          <Lock size={10} className="shrink-0" />
                          <span className="truncate">{title.requirement}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: ARMORY (HUD Themes, Shadow Army Barracks, Gold Passes & Store #store) */}
      {activeTab === "armory" && (
        <div className="space-y-4">
          {/* SYSTEM GOLD STORE & HUD THEMES (#store) */}
          <section
            id="store"
            aria-label="System Gold Store"
            className="rounded-2xl sys-panel p-4 space-y-4 scroll-mt-4"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <span className="sys-eyebrow flex items-center gap-1.5">
                  <ShoppingBag size={12} /> [ ! SYSTEM STORE ]
                </span>
                <p className="font-mono tabular-nums text-[10px] text-[var(--text-muted)] mt-0.5 truncate">
                  Earned: {identity.totalGoldEarned.toLocaleString()} G · Spent:{" "}
                  {identity.goldSpent.toLocaleString()} G
                </p>
              </div>
              <div className="shrink-0 px-3 py-1.5 rounded-xl bg-[#f59e0b]/15 border border-[#f59e0b]/50 font-mono tabular-nums text-sm font-bold text-[#fbbf24] inline-flex items-center gap-1.5">
                <Coins size={14} />
                <span>{identity.goldBalance.toLocaleString()} G</span>
              </div>
            </div>

            {/* Holographic HUD Themes (2x2 compact grid) */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                <Palette size={12} style={{ color: "var(--sys-accent)" }} />
                <span>System HUD Themes ({themeItems.length})</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {themeItems.map((item) => {
                  const themeId = item.themeId!;
                  const isUnlocked = identity.unlockedThemeIds.includes(themeId);
                  const isActive = identity.activeThemeId === themeId;
                  const canAfford = identity.goldBalance >= item.costGold;

                  return (
                    <div
                      key={item.id}
                      className={`p-2.5 sm:p-3 rounded-xl border flex flex-col justify-between gap-2 min-w-0 ${
                        isActive
                          ? "bg-[var(--surface-2)]"
                          : "bg-[var(--surface-0)] border-[var(--border-subtle)]"
                      }`}
                      style={
                        isActive
                          ? {
                              borderColor: item.accentHex,
                              boxShadow: `0 0 18px ${item.accentHex}28`,
                            }
                          : undefined
                      }
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: item.accentHex,
                                boxShadow: `0 0 8px ${item.accentHex}`,
                              }}
                            />
                            <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-xs sm:text-sm text-[var(--text-primary)] truncate">
                              {item.name}
                            </span>
                          </div>
                          <span className="font-mono tabular-nums text-[9px] text-[var(--text-muted)] shrink-0">
                            {item.costGold === 0 ? "FREE" : `${item.costGold.toLocaleString()} G`}
                          </span>
                        </div>
                        <p className="text-[10.5px] sm:text-[11px] text-[var(--text-secondary)] leading-snug line-clamp-2">
                          {item.description}
                        </p>
                      </div>

                      {isActive ? (
                        <div className="h-8 rounded-lg bg-[#22c55e]/15 border border-[#22c55e]/45 text-[#4ade80] font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1">
                          <Check size={12} />
                          <span>EQUIPPED</span>
                        </div>
                      ) : isUnlocked ? (
                        <button
                          type="button"
                          onClick={() => {
                            const res = store.setSystemTheme(themeId);
                            if (res.ok) {
                              haptic("tick");
                              playSystemPing();
                              addToast({
                                title: `THEME APPLIED: ${item.name.toUpperCase()}`,
                                variant: "success",
                              });
                            }
                          }}
                          className="h-8 rounded-lg border font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider transition-colors"
                          style={{
                            backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                            borderColor: "rgba(var(--sys-rgb), 0.45)",
                            color: "var(--sys-accent)",
                          }}
                        >
                          EQUIP
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => {
                            const res = store.purchaseStoreItem(item.id);
                            if (res.ok) {
                              haptic("seal");
                              playQuestComplete();
                              addToast({
                                title: `UNLOCKED: ${item.name.toUpperCase()}`,
                                message: `${res.goldBalance.toLocaleString()} G remaining`,
                                variant: "success",
                              });
                            } else {
                              addToast({
                                title: "INSUFFICIENT GOLD",
                                message: res.reason,
                                variant: "warning",
                              });
                            }
                          }}
                          className={`h-8 rounded-lg border font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider transition-colors ${
                            canAfford
                              ? "bg-[#f59e0b]/20 border-[#f59e0b]/60 text-[#fcd34d] hover:bg-[#f59e0b]/30"
                              : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-60 cursor-not-allowed"
                          }`}
                        >
                          UNLOCK {item.costGold.toLocaleString()} G
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Real-Life Sovereign Passes */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                <Ticket size={12} className="text-[#fbbf24]" />
                <span>Sovereign Gold Passes ({passItems.length})</span>
              </div>
              <div className="space-y-2">
                {passItems.map((item) => {
                  const canAfford = identity.goldBalance >= item.costGold;
                  const ownedCount = passCounts[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 min-w-0"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-sm text-[var(--text-primary)] truncate">
                            {item.name}
                          </span>
                          {ownedCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/15 border border-[#22c55e]/40 font-mono tabular-nums text-[9px] text-[#4ade80]">
                              Redeemed x{ownedCount}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                          {item.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => {
                          const res = store.purchaseStoreItem(item.id);
                          if (res.ok) {
                            haptic("seal");
                            playQuestComplete();
                            const effectNote =
                              item.id === "pass_guilt_free_feast"
                                ? `Dinner Out Mode active today · ${res.goldBalance.toLocaleString()} G remaining`
                                : item.id === "pass_recovery_spa"
                                  ? `Rest Day activated today · ${res.goldBalance.toLocaleString()} G remaining`
                                  : `${res.goldBalance.toLocaleString()} G remaining`;
                            addToast({
                              title: `REDEEMED: ${item.name.toUpperCase()}`,
                              message: effectNote,
                              variant: "success",
                            });
                          } else {
                            addToast({
                              title: "INSUFFICIENT GOLD",
                              message: res.reason,
                              variant: "warning",
                            });
                          }
                        }}
                        className={`shrink-0 h-8 px-3 rounded-lg border font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-colors ${
                          canAfford
                            ? "bg-[#f59e0b]/20 border-[#f59e0b]/60 text-[#fcd34d] hover:bg-[#f59e0b]/30"
                            : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-muted)] opacity-60 cursor-not-allowed"
                        }`}
                      >
                        REDEEM {item.costGold.toLocaleString()} G
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Store Redemption History (collapsed by default) */}
            {purchases.length > 0 && (
              <details className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-3">
                <summary className="list-none cursor-pointer flex items-center justify-between text-[10px] font-[family-name:var(--font-rajdhani)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Shield size={10} /> Redemption Log
                  </span>
                  <span className="font-mono tabular-nums">{purchases.length} total</span>
                </summary>
                <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-1 max-h-36 overflow-y-auto">
                  {[...purchases]
                    .reverse()
                    .slice(0, 6)
                    .map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                      >
                        <span className="text-[var(--text-secondary)] truncate">
                          {entry.name}
                        </span>
                        <span className="text-[#fbbf24] shrink-0">
                          -{entry.costGold} G · {entry.purchasedAtIso.slice(0, 10)}
                        </span>
                      </div>
                    ))}
                </div>
              </details>
            )}
          </section>

          {/* SHADOW ARMY BARRACKS */}
          <section aria-label="Shadow Army Barracks" className="rounded-2xl sys-panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="sys-eyebrow flex items-center gap-1.5">
                <Crown size={12} /> SHADOW ARMY BARRACKS
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {shadowExtraction.newlyUnlocked.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const claimed = store.claimShadowExtractions();
                      if (claimed.length > 0) {
                        haptic("seal");
                        playShadowArise();
                        addToast({
                          title: `ARISE · ${claimed.map((c) => c.name.toUpperCase()).join(", ")}`,
                          variant: "success",
                        });
                      }
                    }}
                    className="h-6 px-2 rounded-full bg-[#8b5cf6]/25 border border-[#a855f7]/60 text-[#e9d5ff] font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider"
                  >
                    ARISE (+{shadowExtraction.newlyUnlocked.length})
                  </button>
                )}
                <span className="font-mono tabular-nums text-[10px] text-[var(--text-muted)]">
                  {extractedCount}/{shadowCards.length} ACTIVE
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {shadowCards.map((sh) => {
                const rule = SHADOW_EXTRACTION_RULES.find((r) => r.id === sh.id);
                const isExtracted = rule ? extractedShadowSet.has(sh.id) : true;
                const gradeInfo = computeShadowGrade(
                  sh.id,
                  lvl.level,
                  totalWorkoutsCompleted,
                  bestStreak
                );
                const runtimeNote =
                  sh.id === "igris"
                    ? streak.igrisShieldedThisWeek
                      ? "SHIELD USED"
                      : "SHIELD READY"
                    : sh.id === "bellion" && bellionActive
                      ? "2x CRIT ON"
                      : sh.id === "beru" && store.lowMana
                        ? "LOW MANA ON"
                        : sh.id === "tusk" && store.debloatMode
                          ? "DE-BLOAT ON"
                          : null;

                const milestoneHint =
                  sh.id === "iron"
                    ? `${totalWorkoutsCompleted}/10 workouts or ${store.weightEma}/110 kg EMA`
                    : sh.id === "greed"
                      ? `${store.lateNightsSaved ?? 0}/7 OMAD nights saved`
                      : sh.id === "kaisel"
                        ? `${cardioSportSessions}/8 cardio or ${Math.round(cumulativeEffectiveSteps / 1000)}k/80k steps`
                        : sh.id === "vulcan"
                          ? `${benchHeavyE1rm}/80 kg Bench e1RM`
                          : sh.id === "bellion"
                            ? `Lv.${lvl.level}/40 or ${store.weightEma}/<100 kg EMA`
                            : rule?.reason ?? "";

                return (
                  <div
                    key={sh.id}
                    className={`p-3 rounded-xl border text-xs transition-colors min-w-0 ${
                      isExtracted
                        ? "bg-[#8b5cf6]/10 border-[#22c55e]/45 shadow-[0_0_16px_rgba(139,92,246,0.14)]"
                        : "bg-[var(--surface-0)] border-[var(--border-subtle)] opacity-75"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="min-w-0">
                        <span className="font-[family-name:var(--font-rajdhani)] font-bold uppercase text-sm text-[#c4b5fd] truncate block">
                          {sh.name}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)] truncate block">
                          {sh.role}
                        </span>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`font-mono tabular-nums text-[9px] px-1.5 py-0.5 rounded border ${
                            isExtracted
                              ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80] font-semibold"
                              : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                          }`}
                        >
                          {isExtracted ? "EXTRACTED ✓" : "LOCKED"}
                        </span>
                        {isExtracted && (
                          <span
                            className={`font-[family-name:var(--font-rajdhani)] text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border ${gradeInfo.badgeClass}`}
                          >
                            {gradeInfo.grade}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1.5 leading-snug">
                      {sh.trigger}
                    </p>
                    {isExtracted ? (
                      runtimeNote && (
                        <p
                          className="font-mono text-[10px] mt-1"
                          style={{ color: "var(--sys-accent)" }}
                        >
                          Status: {runtimeNote}
                        </p>
                      )
                    ) : (
                      <p className="font-mono tabular-nums text-[10px] text-[#fbbf24] mt-1">
                        Goal: {milestoneHint}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: SYSTEM (Daily Targets, Health Connect / Cloud Backup / APK & OTA) */}
      {activeTab === "system" && (
        <div className="space-y-4">
          {/* 1. DAILY TARGETS */}
          <section className="rounded-2xl sys-panel p-5 space-y-3">
            <div className="flex items-center gap-1.5">
              <Sliders size={14} style={{ color: "var(--sys-accent)" }} />
              <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
                Daily Targets &amp; Floors
              </h2>
            </div>
            <DailyTargetsForm
              key={store.hasHydrated ? "hydrated" : "pre"}
              initialKcal={store.kcalTarget}
              initialProtein={store.proteinTargetG}
              initialSteps={store.stepTarget}
              initialPages={store.readingMinPages}
              onSave={handleSaveTargets}
            />
          </section>

          {nativeApk ? (
            <>
              {/* 2. HEALTH CONNECT (DIRECT ON-DEVICE) */}
              <section className="rounded-2xl sys-panel p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5 min-w-0 truncate"
                    style={{ color: "var(--sys-accent)" }}
                  >
                    <Activity size={14} className="shrink-0" />
                    <span className="truncate">HEALTH CONNECT (DIRECT ON-DEVICE)</span>
                  </h2>
                  <span
                    className={`font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-full border shrink-0 ${
                      hcStatus.allGranted
                        ? "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
                        : hcStatus.grantedCount > 0 || hcStatus.sdkStatus === "update_required"
                          ? "bg-[#f59e0b]/15 border-[#f59e0b]/45 text-[#fbbf24]"
                          : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {hcStatus.sdkStatus === "unavailable"
                      ? "UNAVAILABLE"
                      : hcStatus.sdkStatus === "update_required"
                        ? "UPDATE NEEDED"
                        : hcStatus.allGranted
                          ? `CONNECTED (${hcStatus.grantedCount}/${hcStatus.requiredCount})`
                          : hcStatus.grantedCount > 0
                            ? `PARTIAL (${hcStatus.grantedCount}/${hcStatus.requiredCount})`
                            : "NOT CONNECTED"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {["Steps", "Weight", "Body Fat", "Sleep", "Samsung Watch Sports"].map((ds) => (
                    <span
                      key={ds}
                      className="px-2 py-0.5 rounded-full bg-[var(--surface-0)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)]"
                    >
                      {ds}
                    </span>
                  ))}
                </div>

                <p className="font-mono text-[11px] text-[var(--text-secondary)] break-words">
                  {hcSyncBusy
                    ? "Syncing last 14 days from Health Connect..."
                    : store.lastHcSyncAt
                      ? `Last synced ${formatSyncTimestamp(store.lastHcSyncAt)}${
                          store.lastHcSyncSummary ? ` - ${store.lastHcSyncSummary}` : ""
                        }`
                      : "Direct on-device bridge ready for last 14 days."}
                </p>

                <button
                  type="button"
                  disabled={hcStatus.sdkStatus === "unavailable" || hcSyncBusy}
                  onClick={() => {
                    haptic("tick");
                    if (
                      hcStatus.sdkStatus === "update_required" ||
                      hcStatus.grantedCount === 0 ||
                      !hcStatus.allGranted
                    ) {
                      requestNativeHealthConnectPermissions();
                    } else {
                      setHcSyncBusy(true);
                      syncNativeHealthConnect(14);
                    }
                  }}
                  className="w-full h-10 rounded-xl font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{
                    backgroundColor:
                      hcStatus.allGranted && hcStatus.sdkStatus === "available"
                        ? "var(--sys-accent-2)"
                        : "rgba(var(--sys-rgb), 0.16)",
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: "rgba(var(--sys-rgb), 0.48)",
                    color:
                      hcStatus.allGranted && hcStatus.sdkStatus === "available"
                        ? "var(--sys-cta-fg, #ffffff)"
                        : "var(--sys-accent)",
                  }}
                >
                  <RefreshCw size={13} className={hcSyncBusy ? "animate-spin" : ""} />
                  <span>
                    {hcStatus.sdkStatus === "unavailable"
                      ? "Health Connect Unavailable"
                      : hcStatus.sdkStatus === "update_required"
                        ? "Update Health Connect"
                        : hcStatus.grantedCount === 0
                          ? "Connect Health Connect"
                          : !hcStatus.allGranted
                            ? `Grant Missing (${hcStatus.grantedCount}/${hcStatus.requiredCount})`
                            : hcSyncBusy
                              ? "Syncing Health Connect..."
                              : "Sync Health Connect Now"}
                  </span>
                </button>
              </section>

              {/* 3. ONLINE CLOUD BACKUP (GOOGLE DRIVE) */}
              <section className="rounded-2xl sys-panel p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[#f59e0b] truncate">
                    ONLINE CLOUD BACKUP (GOOGLE DRIVE)
                  </h2>
                  {sheetUrl && (
                    <a
                      href={sheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase shrink-0"
                      style={{
                        backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                        borderColor: "rgba(var(--sys-rgb), 0.42)",
                        color: "var(--sys-accent)",
                      }}
                    >
                      OPEN SHEET <ExternalLink size={11} />
                    </a>
                  )}
                </div>

                <div className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-1 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">Drive Snapshot Sync</span>
                    <span
                      className={`font-mono text-[10px] font-semibold ${
                        store.webhookUrl.trim() ? "text-[#4ade80]" : "text-[#fbbf24]"
                      }`}
                    >
                      {store.webhookUrl.trim() ? "ACTIVE" : "NOT CONFIGURED"}
                    </span>
                  </div>
                  <p className="font-mono text-[10px] text-[var(--text-muted)]">
                    {store.lastCloudBackupAt
                      ? `Last backup: ${formatSyncTimestamp(store.lastCloudBackupAt)}`
                      : "Silently backs up after workouts and Health Connect updates."}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCloudBackup}
                    disabled={cloudBusy}
                    className="h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    style={{
                      backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                      borderColor: "rgba(var(--sys-rgb), 0.35)",
                      color: "var(--sys-accent)",
                    }}
                  >
                    <CloudUpload size={14} />
                    <span>Back Up Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCloudRestore}
                    disabled={cloudBusy}
                    className="h-9 rounded-xl bg-[#8b5cf6]/15 border border-[#8b5cf6]/35 text-[#c4b5fd] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CloudDownload size={14} />
                    <span>Restore Backup</span>
                  </button>
                </div>

                <details className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-3">
                  <summary className="cursor-pointer font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                    Advanced Cloud Endpoint
                  </summary>
                  <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
                    <div>
                      <label className="block font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Sheet ID
                      </label>
                      <input
                        type="text"
                        placeholder="Google Sheet ID"
                        value={store.ledgerSheetId}
                        onChange={(e) => store.setLedgerSheetId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Apps Script Webhook URL
                      </label>
                      <input
                        type="url"
                        placeholder="https://script.google.com/macros/s/.../exec"
                        value={store.webhookUrl}
                        onChange={(e) => store.setWebhookUrl(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] font-mono text-xs"
                      />
                    </div>
                  </div>
                </details>
              </section>

              {/* 4. MONARCH APP & OTA UPDATES */}
              <section className="rounded-2xl sys-panel p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5"
                    style={{ color: "var(--sys-accent)" }}
                  >
                    <Smartphone size={14} /> MONARCH APP &amp; OTA UPDATES
                  </h2>
                  <span className="font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-full border bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]">
                    NATIVE APK
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">
                      APK Version
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)] mt-0.5 truncate">
                      v{nativeInfo?.versionName ?? "3.6.0"} ({nativeInfo?.versionCode ?? 30600})
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] min-w-0">
                    <div className="text-[10px] text-[var(--text-muted)] uppercase">
                      Active Bundle
                    </div>
                    <div
                      className="font-mono tabular-nums font-semibold mt-0.5 truncate"
                      style={{ color: "var(--sys-accent)" }}
                    >
                      {nativeInfo?.activeOtaVersion ?? "Embedded (v3.6.0)"}
                    </div>
                  </div>
                </div>

                {nativeInfo?.pendingOtaVersion && (
                  <div className="px-3 py-2 rounded-xl bg-[#22c55e]/12 border border-[#22c55e]/45 flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#4ade80] font-semibold">Pending OTA</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)] truncate">
                      {nativeInfo.pendingOtaVersion}
                    </span>
                  </div>
                )}

                {otaStatusNote && (
                  <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {otaStatusNote}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("tick");
                      setOtaStatusNote("Checking for OTA update...");
                      checkNativeOtaUpdate();
                    }}
                    className="h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    style={{
                      backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                      borderColor: "rgba(var(--sys-rgb), 0.42)",
                      color: "var(--sys-accent)",
                    }}
                  >
                    <RefreshCw size={13} />
                    <span>Check for Updates</span>
                  </button>
                  <button
                    type="button"
                    disabled={!nativeInfo?.pendingOtaVersion}
                    onClick={() => {
                      haptic("seal");
                      applyNativeOtaUpdate();
                    }}
                    className="h-9 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] disabled:bg-[var(--surface-2)] disabled:text-[var(--text-muted)] disabled:opacity-50 text-[#051b0e] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download size={13} />
                    <span>Install Ready Update</span>
                  </button>
                </div>
              </section>
            </>
          ) : (
            <>
              {/* WEB PWA & APK DOWNLOAD */}
              <section className="rounded-2xl sys-panel p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5"
                    style={{ color: "var(--sys-accent)" }}
                  >
                    <Smartphone size={14} /> ANDROID APK &amp; OTA UPDATES
                  </h2>
                  <span className="font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-full border bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    WEB PWA
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="px-3 py-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      Web PWA · OTA Bundle Ready (v3.6.0)
                    </span>
                  </div>
                  <a
                    href="https://github.com/sarafpiyush98/coach-app/releases"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    style={{
                      backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                      borderColor: "rgba(var(--sys-rgb), 0.42)",
                      color: "var(--sys-accent)",
                    }}
                  >
                    <Download size={13} />
                    <span>Download Android APK</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              </section>

              {/* 2-WAY GOOGLE SHEET SPINE + CLOUD BACKUP + AI BRIEF (WEB ONLY) */}
              <section className="rounded-2xl sys-panel p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[#f59e0b]">
                    MONARCH_LEDGER (2-WAY SYNC &amp; BACKUP)
                  </h2>
                  {sheetUrl && (
                    <a
                      href={sheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase shrink-0"
                      style={{
                        backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                        borderColor: "rgba(var(--sys-rgb), 0.42)",
                        color: "var(--sys-accent)",
                      }}
                    >
                      OPEN SHEET <ExternalLink size={11} />
                    </a>
                  )}
                </div>

                <div className="space-y-2">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Apps Script Web App URL
                      </label>
                      <span className="font-mono tabular-nums text-[9px] text-[var(--text-muted)]">
                        {store.pendingSyncDates.length > 0
                          ? `${store.pendingSyncDates.length} day(s) queued`
                          : store.lastSyncedAt
                            ? `Synced ${store.lastSyncedAt.slice(11, 16)}`
                            : "Offline-first ready"}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="url"
                        placeholder="https://script.google.com/macros/s/.../exec"
                        value={store.webhookUrl}
                        onChange={(e) => store.setWebhookUrl(e.target.value)}
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleSyncNow}
                        disabled={syncing}
                        className="px-3.5 shrink-0 rounded-xl bg-[#22c55e] hover:bg-[#16a34a] font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase text-[#051b0e] inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={syncing ? "animate-spin" : ""} /> Sync Now
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Sync Secret Token
                      </label>
                      <input
                        type="password"
                        placeholder="MONARCH_SYNC_SECRET"
                        value={store.syncToken ?? ""}
                        onChange={(e) => store.setSyncToken(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-[family-name:var(--font-rajdhani)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                        Sheet ID (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Google Sheet ID"
                        value={store.ledgerSheetId}
                        onChange={(e) => store.setLedgerSheetId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopyAiBrief}
                  className="w-full h-9 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  style={{
                    backgroundColor: "rgba(var(--sys-rgb), 0.14)",
                    borderColor: "rgba(var(--sys-rgb), 0.42)",
                    color: "var(--sys-accent)",
                  }}
                >
                  <Sparkles size={13} /> Copy 14-Day AI Coach Brief
                </button>

                {/* Full State Cloud Backup & Restore */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCloudBackup}
                    disabled={cloudBusy}
                    className="h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    style={{
                      backgroundColor: "rgba(var(--sys-rgb), 0.12)",
                      borderColor: "rgba(var(--sys-rgb), 0.35)",
                      color: "var(--sys-accent)",
                    }}
                  >
                    <CloudUpload size={14} />
                    <span>Backup to Cloud</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCloudRestore}
                    disabled={cloudBusy}
                    className="h-9 rounded-xl bg-[#8b5cf6]/15 border border-[#8b5cf6]/35 text-[#c4b5fd] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <CloudDownload size={14} />
                    <span>Restore Cloud Backup</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadBackup}
                    className="flex-1 min-w-0 h-9 px-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Download size={13} className="shrink-0" />
                    <span className="truncate">Export JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyBackup}
                    className="flex-1 min-w-0 h-9 px-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Copy size={13} className="shrink-0" />
                    <span className="truncate">Copy JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportOpen((v) => !v)}
                    className="px-3 h-9 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium flex items-center justify-center gap-1 shrink-0"
                  >
                    <Upload size={13} className="shrink-0" />
                    <span>Import JSON</span>
                  </button>
                </div>

                {importOpen && (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      placeholder="Paste exported Monarch JSON here..."
                      value={importText}
                      onChange={(e) => setImportText(e.target.value)}
                      className="w-full p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleImport}
                      className="w-full h-9 rounded-xl text-xs font-semibold border transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: "var(--sys-accent-2)",
                        borderColor: "rgba(var(--sys-rgb), 0.55)",
                        color: "var(--sys-cta-fg, #ffffff)",
                      }}
                    >
                      RESTORE STATE
                    </button>
                  </div>
                )}

                {/* Collapsible Setup Disclosures */}
                <div className="space-y-2 pt-1">
                  <details className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-3">
                    <summary className="cursor-pointer font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                      Apps Script Setup Guide
                    </summary>
                    <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] space-y-1 text-[var(--text-secondary)]">
                      <p>
                        <strong className="text-[var(--text-primary)]">1.</strong> Paste{" "}
                        <code style={{ color: "var(--sys-accent)" }}>MONARCH_APPS_SCRIPT.gs</code> (v8) into{" "}
                        <code style={{ color: "var(--sys-accent)" }}>MONARCH_LEDGER</code> -&gt; Deploy Web App.
                      </p>
                      <p>
                        <strong className="text-[var(--text-primary)]">2.</strong> Set Script Property{" "}
                        <code style={{ color: "var(--sys-accent)" }}>MONARCH_SYNC_SECRET</code> and enter the same token above (plus{" "}
                        <code style={{ color: "var(--sys-accent)" }}>?token=...</code> on HC Webhook).
                      </p>
                    </div>
                  </details>

                  <details className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-3">
                    <summary className="cursor-pointer font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.14em] text-[#4ade80]">
                      S25 Ultra Long-Press Shortcuts
                    </summary>
                    <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-2">
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Install as Chrome WebAPK -&gt; long-press icon or launch via Samsung Modes &amp; Routines:
                      </p>
                      <div className="space-y-1.5">
                        {S25_INTENTS.map((item) => (
                          <div
                            key={item.url}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[11px] min-w-0"
                          >
                            <span className="truncate">{item.label}</span>
                            <code
                              className="font-mono shrink-0"
                              style={{ color: "var(--sys-accent)" }}
                            >
                              {item.url}
                            </code>
                          </div>
                        ))}
                      </div>
                    </div>
                  </details>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
