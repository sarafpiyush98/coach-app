"use client";

import { useState, type FormEvent } from "react";
import {
  Activity,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sliders,
  Smartphone,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useToastStore } from "@/components/ui/system-toast";
import { buildAiCoachBrief } from "@/lib/analytics-engine";
import { resetMonarchPersistence, useMonarchStore } from "@/lib/monarch-store";
import {
  applyNativeOtaUpdate,
  canScheduleNativeExactAlarms,
  checkNativeOtaUpdateWithNotify,
  openNativeExactAlarmSettings,
  requestNativeHealthConnectPermissions,
  syncNativeHealthConnect,
  type NativeAppInfo,
  type NativeHealthConnectStatus,
} from "@/lib/native-bridge";
import {
  haptic,
  playSystemPing,
  setAudioMuted,
  setHapticMode,
  setMasterVolume,
} from "@/lib/sounds";
import {
  clearStorageError,
  flushPendingStorageWrites,
  getLastStorageError,
  getStorageUsageBytes,
} from "@/lib/store/idb-storage";
import type { HapticMode } from "@/lib/store/types";
import {
  MIN_TARGET_KCAL,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
} from "@/lib/weight-engine";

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
  { label: "5m Gear-1 Floor", url: "/?quick=noskip" },
  { label: "Hebe's Salsa + Chicken", url: "/?quick=salsa-stack" },
  { label: "5 PM Whey+Skyr & Seal OMAD", url: "/?quick=seal-fast" },
  { label: "AB's Proteinmaxx Raid", url: "/?quick=abs-raid" },
  { label: "Open CG Combat HUD", url: "/?sheet=gate" },
];

interface SystemTabProps {
  todayKey: string;
  nativeApk: boolean;
  nativeInfo: NativeAppInfo | null;
  hcStatus: NativeHealthConnectStatus;
  otaStatusNote: string | null;
  setOtaStatusNote: (msg: string | null) => void;
  hcSyncBusy: boolean;
  setHcSyncBusy: (busy: boolean) => void;
}

export function SystemTab({
  todayKey,
  nativeApk,
  nativeInfo,
  hcStatus,
  otaStatusNote,
  setOtaStatusNote,
  hcSyncBusy,
  setHcSyncBusy,
}: SystemTabProps) {
  const store = useMonarchStore();
  const addToast = useToastStore((s) => s.add);

  // Target inputs
  const [targetKcal, setTargetKcal] = useState(() => String(store.kcalTarget));
  const [targetProtein, setTargetProtein] = useState(() => String(store.proteinTargetG));
  const [targetSteps, setTargetSteps] = useState(() => String(store.stepTarget));
  const [targetPages, setTargetPages] = useState(() => String(store.readingMinPages));

  // Sync & Backup busy / confirm states
  const [syncing, setSyncing] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [confirmCloudRestore, setConfirmCloudRestore] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [confirmImport, setConfirmImport] = useState(false);
  const [confirmResetApp, setConfirmResetApp] = useState(false);

  // 3-Way Scale Honesty inputs
  const todayDay = store.days[todayKey];
  const [scaleKgInput, setScaleKgInput] = useState(() =>
    todayDay?.scaleWeightKg ? String(todayDay.scaleWeightKg) : ""
  );
  const [scaleBfInput, setScaleBfInput] = useState(() =>
    todayDay?.bodyFatPct ? String(todayDay.bodyFatPct) : ""
  );
  const [scaleWaterInput, setScaleWaterInput] = useState(() =>
    todayDay?.bodyWaterPct ? String(todayDay.bodyWaterPct) : ""
  );
  const [impedanceInput, setImpedanceInput] = useState(() =>
    todayDay?.impedanceOhm ? String(todayDay.impedanceOhm) : ""
  );
  const [confirmClearScale, setConfirmClearScale] = useState(false);

  // Clipboard-blocked fallback modal
  const [clipboardModal, setClipboardModal] = useState<{
    title: string;
    content: string;
  } | null>(null);

  const storageBytes = getStorageUsageBytes();
  const lastStorageError = store.lastStorageError || getLastStorageError();
  const exactAlarmsOk = nativeApk ? canScheduleNativeExactAlarms() : true;
  const audioMuted = Boolean(store.audioMuted);
  const hapticMode: HapticMode = store.hapticMode ?? "full";
  const masterVol = store.masterVolume ?? 0.85;

  function handleSaveTargets(e: FormEvent) {
    e.preventDefault();
    const kcal = Math.max(MIN_TARGET_KCAL, Number(targetKcal) || 1800);
    const protein = Math.max(120, Number(targetProtein) || 165);
    const steps = Math.max(4000, Number(targetSteps) || 12000);
    const pages = Math.max(1, Number(targetPages) || 5);
    store.setTargets({
      kcalTarget: kcal,
      proteinTargetG: protein,
      stepTarget: steps,
      readingMinPages: pages,
    });
    setTargetKcal(String(kcal));
    setTargetProtein(String(protein));
    haptic("set");
    playSystemPing();
    addToast({
      title: "TARGETS SAVED",
      message: `${kcal} kcal · ${protein}g P · ${steps.toLocaleString()} steps`,
      variant: "success",
      duration: 2400,
    });
  }

  async function copyWithFallback(text: string, modalTitle: string, successTitle: string) {
    try {
      await navigator.clipboard.writeText(text);
      haptic("tick");
      playSystemPing();
      addToast({
        title: successTitle,
        message: "Copied to clipboard.",
        variant: "success",
        duration: 2200,
      });
    } catch {
      setClipboardModal({ title: modalTitle, content: text });
    }
  }

  async function handleSyncLedger() {
    setSyncing(true);
    try {
      const res = await store.syncWithLedger();
      addToast({
        title: res.ok ? "LEDGER SYNCED" : "LEDGER SYNC ISSUE",
        message: res.message,
        variant: res.ok ? "success" : "warning",
        duration: 3000,
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleCloudBackup() {
    setCloudBusy(true);
    try {
      const res = await store.backupSnapshotToLedger();
      addToast({
        title: res.ok ? "CLOUD SNAPSHOT SAVED" : "BACKUP FAILED",
        message: res.message,
        variant: res.ok ? "success" : "warning",
        duration: 3000,
      });
    } finally {
      setCloudBusy(false);
    }
  }

  async function handleCloudRestore() {
    if (!confirmCloudRestore) {
      setConfirmCloudRestore(true);
      haptic("tick");
      return;
    }
    setConfirmCloudRestore(false);
    setCloudBusy(true);
    try {
      const res = await store.restoreSnapshotFromLedger();
      addToast({
        title: res.ok ? "CLOUD SNAPSHOT RESTORED" : "RESTORE FAILED",
        message: res.message,
        variant: res.ok ? "success" : "warning",
        duration: 3200,
      });
    } finally {
      setCloudBusy(false);
    }
  }

  function handleDownloadBackup() {
    const raw = store.exportJson();
    const blob = new Blob([raw], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `monarch-backup-${todayKey}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast({ title: "JSON EXPORTED", message: `monarch-backup-${todayKey}.json`, variant: "info" });
  }

  function handleImport() {
    if (!importText.trim()) return;
    if (!confirmImport) {
      setConfirmImport(true);
      haptic("tick");
      return;
    }
    setConfirmImport(false);
    const res = store.importJson(importText);
    if (res.ok) {
      setImportText("");
      setImportOpen(false);
      haptic("quest");
      addToast({ title: "STATE RESTORED", message: "Monarch snapshot imported.", variant: "success" });
    } else {
      haptic("fail");
      addToast({ title: "IMPORT FAILED", message: res.error ?? "Invalid JSON.", variant: "danger" });
    }
  }

  function handleScaleLog(mode: "standard" | "override") {
    const kg = Number(scaleKgInput);
    if (!Number.isFinite(kg) || kg < WEIGHT_MIN_KG || kg > WEIGHT_MAX_KG) {
      addToast({
        title: "INVALID WEIGHT",
        message: `Enter a weight between ${WEIGHT_MIN_KG} and ${WEIGHT_MAX_KG} kg.`,
        variant: "warning",
      });
      return;
    }
    const bf = scaleBfInput.trim() ? Number(scaleBfInput) : null;
    const bw = scaleWaterInput.trim() ? Number(scaleWaterInput) : null;
    const ohm = impedanceInput.trim() ? Number(impedanceInput) : null;
    const res = store.logScaleWeight(
      kg,
      bf && Number.isFinite(bf) ? bf : null,
      bw && Number.isFinite(bw) ? bw : null,
      todayKey,
      {
        manualOverride: mode === "override" ? kg : false,
        impedanceOhm: ohm && Number.isFinite(ohm) ? ohm : null,
      }
    );
    haptic("set");
    playSystemPing();
    addToast({
      title: mode === "override" ? "MANUAL SCALE OVERRIDE" : "SCALE WEIGH-IN LOGGED",
      message: `${res.raw.toFixed(1)} kg -> EMA ${res.ema.toFixed(1)} kg`,
      variant: "success",
      duration: 2400,
    });
  }

  async function handleResetAllData() {
    if (!confirmResetApp) {
      setConfirmResetApp(true);
      haptic("fail");
      return;
    }
    try {
      if (typeof window !== "undefined") {
        await resetMonarchPersistence();
        window.location.reload();
      }
    } catch {
      setConfirmResetApp(false);
    }
  }

  return (
    <div className="space-y-3 min-w-0">
      {/* 1. DAILY TARGETS & FLOORS */}
      <section className="rounded-2xl sys-panel p-4 space-y-3 min-w-0">
        <div className="flex items-center gap-1.5">
          <Sliders size={14} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} />
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)]">
            DAILY TARGETS &amp; FLOORS
          </h2>
        </div>

        <form onSubmit={handleSaveTargets} className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-mono text-[var(--text-muted)] mb-1">
              Calories (min {MIN_TARGET_KCAL})
            </label>
            <input
              type="number"
              min={MIN_TARGET_KCAL}
              max={3500}
              value={targetKcal}
              onChange={(e) => setTargetKcal(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-[var(--text-muted)] mb-1">
              Protein floor (g, min 120)
            </label>
            <input
              type="number"
              min={120}
              max={260}
              value={targetProtein}
              onChange={(e) => setTargetProtein(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-[var(--text-muted)] mb-1">
              Step goal
            </label>
            <input
              type="number"
              min={4000}
              max={30000}
              step={500}
              value={targetSteps}
              onChange={(e) => setTargetSteps(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-mono text-[var(--text-muted)] mb-1">
              Reading min (pages)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={targetPages}
              onChange={(e) => setTargetPages(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono tabular-nums text-xs"
            />
          </div>
          <button
            type="submit"
            className="col-span-2 min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-xs font-mono font-bold text-[var(--text-primary)]"
          >
            Save Daily Targets
          </button>
        </form>
      </section>

      {/* 2. SPLIT AUDIO & HAPTICS + BREATH GUARD */}
      <section className="rounded-2xl sys-panel p-4 space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)] flex items-center gap-1.5">
            {audioMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            <span>AUDIO &amp; HAPTIC MATRIX</span>
          </h2>
          <button
            type="button"
            onClick={() => {
              const nextMuted = !audioMuted;
              store.setAudioPrefs({ audioMuted: nextMuted });
              setAudioMuted(nextMuted);
              if (!nextMuted) playSystemPing();
            }}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-mono font-bold ${
              audioMuted
                ? "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                : "bg-[#22c55e]/15 border-[#22c55e]/45 text-[#4ade80]"
            }`}
          >
            {audioMuted ? "AUDIO MUTED" : "AUDIO ACTIVE"}
          </button>
        </div>

        <div className="min-h-[44px] flex items-center gap-3 px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
          <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0">
            VOL {Math.round(masterVol * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(masterVol * 100)}
            onChange={(e) => {
              const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
              setMasterVolume(v);
              store.setAudioPrefs({ masterVolume: v });
            }}
            aria-label="Master sound volume"
            className="w-full min-h-[44px] h-11 cursor-pointer accent-[var(--sys-accent)]"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(["full", "subtle", "off"] as HapticMode[]).map((mode) => {
            const active = hapticMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setHapticMode(mode);
                  store.setAudioPrefs({ hapticMode: mode });
                  if (mode !== "off") haptic("tick");
                }}
                className={`min-h-[44px] rounded-xl border text-xs font-mono font-bold uppercase ${
                  active
                    ? "bg-[var(--surface-2)] border-[var(--border-accent)] text-[var(--sys-accent-text,var(--sys-accent))]"
                    : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>

        {/* Breath Guard */}
        <div className="p-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <div className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase text-[var(--text-primary)] flex items-center gap-1.5">
              <ShieldAlert size={13} className="text-[#fbbf24] shrink-0" />
              <span>BREATH GUARD (FORACORT)</span>
            </div>
            <p className="text-[10px] font-mono text-[var(--text-muted)] leading-snug mt-0.5">
              {store.breathGuard?.active
                ? `Active (${store.breathGuard.calmDays ?? 0} calm d) - caps high-fatigue sets`
                : "Standby - arm manually during chest tightness or wheeze"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              store.toggleBreathGuard();
              haptic("set");
            }}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-mono font-bold shrink-0 ${
              store.breathGuard?.active
                ? "bg-[#f59e0b]/20 border-[#f59e0b]/55 text-[#fbbf24]"
                : "bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
            }`}
          >
            {store.breathGuard?.active ? "DISARM" : "ARM GUARD"}
          </button>
        </div>
      </section>

      {/* 3. 3-WAY SCALE HONESTY & BIOIMPEDANCE */}
      <section className="rounded-2xl sys-panel p-4 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[var(--text-secondary)] flex items-center gap-1.5">
            <Scale size={14} style={{ color: "var(--sys-accent-text, var(--sys-accent))" }} />
            <span>3-WAY SCALE HONESTY</span>
          </h2>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            Trend {store.weightEma.toFixed(1)} kg
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
          <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">RAW SCALE</div>
            <div className="font-bold text-[var(--text-primary)] mt-0.5">
              {todayDay?.scaleWeightKg ? `${todayDay.scaleWeightKg.toFixed(1)} kg` : "--"}
            </div>
          </div>
          <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">OVERRIDE</div>
            <div className="font-bold text-[#fbbf24] mt-0.5">
              {todayDay?.manualWeightOverride ? `${todayDay.manualWeightOverride.toFixed(1)} kg` : "None"}
            </div>
          </div>
          <div className="p-2 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)]">
            <div className="text-[var(--text-muted)]">IMPEDANCE</div>
            <div className="font-bold text-[var(--sys-accent-text,var(--sys-accent))] mt-0.5">
              {todayDay?.impedanceOhm ? `${todayDay.impedanceOhm} ohm` : "--"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <input
            type="number"
            step="0.1"
            min={WEIGHT_MIN_KG}
            max={WEIGHT_MAX_KG}
            placeholder="Weight kg"
            value={scaleKgInput}
            onChange={(e) => setScaleKgInput(e.target.value)}
            className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
          <input
            type="number"
            step="0.1"
            min={4}
            max={55}
            placeholder="BF % (opt)"
            value={scaleBfInput}
            onChange={(e) => setScaleBfInput(e.target.value)}
            className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
          <input
            type="number"
            step="0.1"
            min={30}
            max={80}
            placeholder="Water % (opt)"
            value={scaleWaterInput}
            onChange={(e) => setScaleWaterInput(e.target.value)}
            className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
          <input
            type="number"
            min={200}
            max={900}
            placeholder="Ohm (opt)"
            value={impedanceInput}
            onChange={(e) => setImpedanceInput(e.target.value)}
            className="min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleScaleLog("standard")}
            className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-[11px] font-mono font-bold text-[var(--text-primary)]"
          >
            Log Scale
          </button>
          <button
            type="button"
            onClick={() => handleScaleLog("override")}
            className="min-h-[44px] rounded-xl border border-[#f59e0b]/45 bg-[#f59e0b]/12 text-[#fbbf24] text-[11px] font-mono font-bold"
          >
            Manual Lock
          </button>
          <button
            type="button"
            onClick={() => {
              if (!todayDay?.scaleWeightKg) return;
              if (!confirmClearScale) {
                setConfirmClearScale(true);
                haptic("tick");
                return;
              }
              setConfirmClearScale(false);
              store.removeScaleWeight(todayKey);
              setScaleKgInput("");
              haptic("set");
            }}
            disabled={!todayDay?.scaleWeightKg}
            className={`min-h-[44px] rounded-xl border text-[11px] font-mono font-bold disabled:opacity-40 ${
              confirmClearScale
                ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                : "bg-[var(--surface-0)] border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
          >
            {confirmClearScale ? "Confirm?" : "Clear Today"}
          </button>
        </div>
      </section>

      {/* 4. MONARCH_LEDGER (Full APK + Web Parity) */}
      <section className="rounded-2xl sys-panel p-4 space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h2 className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] text-[#fbbf24] truncate">
            MONARCH_LEDGER (2-WAY SYNC &amp; BACKUP)
          </h2>
          {store.lastSyncedAt && (
            <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
              {formatSyncTimestamp(store.lastSyncedAt)}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <input
            type="url"
            placeholder="Apps Script Web App URL (https://script.google.com/...)"
            value={store.webhookUrl}
            onChange={(e) => store.setWebhookUrl(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Google Sheet ID"
              value={store.ledgerSheetId}
              onChange={(e) => store.setLedgerSheetId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
            />
            <input
              type="password"
              placeholder="MONARCH_SYNC_SECRET"
              value={store.syncToken}
              onChange={(e) => store.setSyncToken(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-xs"
            />
          </div>
        </div>

        {store.lastSyncError && (
          <p className="text-[11px] font-mono text-[var(--danger-text,#fca5a5)] break-words">
            Sync error: {store.lastSyncError}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncLedger}
            className="min-h-[44px] rounded-xl border border-[var(--border-accent)] text-xs font-mono font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            style={{
              background: "var(--sys-cta-bg, var(--sys-accent-2))",
              color: "var(--sys-cta-fg, #ffffff)",
            }}
          >
            <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
            <span>{syncing ? "Syncing..." : "Sync Sheet"}</span>
          </button>

          <button
            type="button"
            disabled={cloudBusy}
            onClick={handleCloudBackup}
            className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] text-xs font-mono font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <CloudUpload size={13} />
            <span>Backup Cloud</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={cloudBusy}
            onClick={handleCloudRestore}
            className={`min-h-[44px] rounded-xl border text-xs font-mono font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${
              confirmCloudRestore
                ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                : "bg-[#8b5cf6]/15 border-[#8b5cf6]/40 text-[var(--omad-accent,#c4b5fd)]"
            }`}
          >
            <CloudDownload size={13} />
            <span>{confirmCloudRestore ? "Confirm Restore?" : "Restore Cloud"}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              copyWithFallback(
                buildAiCoachBrief(store, todayKey),
                "AI Coach Brief v2 (Manual Copy)",
                "COACH BRIEF V2 COPIED"
              )
            }
            className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-xs font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))] inline-flex items-center justify-center gap-1.5"
          >
            <Copy size={13} />
            <span>Coach Brief v2</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="min-h-[44px] px-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-mono font-semibold inline-flex items-center justify-center gap-1"
          >
            <Download size={12} />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={() =>
              copyWithFallback(store.exportJson(), "Export JSON (Manual Copy)", "JSON COPIED")
            }
            className="min-h-[44px] px-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-mono font-semibold inline-flex items-center justify-center gap-1"
          >
            <Copy size={12} />
            <span>Copy JSON</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportOpen((v) => !v);
              setConfirmImport(false);
            }}
            className="min-h-[44px] px-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[11px] font-mono font-semibold inline-flex items-center justify-center gap-1"
          >
            <Upload size={12} />
            <span>Import</span>
          </button>
        </div>

        {importOpen && (
          <div className="space-y-2 pt-1">
            <textarea
              rows={3}
              placeholder="Paste exported Monarch JSON here..."
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setConfirmImport(false);
              }}
              className="w-full p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={handleImport}
              className={`w-full min-h-[44px] rounded-xl text-xs font-mono font-bold border ${
                confirmImport
                  ? "bg-[#ef4444]/18 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                  : "border-[var(--border-accent)]"
              }`}
              style={
                !confirmImport
                  ? {
                      background: "var(--sys-cta-bg, var(--sys-accent-2))",
                      color: "var(--sys-cta-fg, #ffffff)",
                    }
                  : undefined
              }
            >
              {confirmImport ? "Confirm Overwrite State?" : "Restore From JSON"}
            </button>
          </div>
        )}
      </section>

      {/* 5. HEALTH CONNECT + EXACT ALARMS + OTA & STORAGE DIAGNOSTICS */}
      <section className="rounded-2xl sys-panel p-4 space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h2
            className="font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5 truncate"
            style={{ color: "var(--sys-accent-text, var(--sys-accent))" }}
          >
            <Activity size={14} className="shrink-0" />
            <span>HEALTH CONNECT &amp; NATIVE RUNTIME</span>
          </h2>
          <span className="font-mono tabular-nums text-[10px] px-2 py-0.5 rounded-full border bg-[var(--surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)] shrink-0">
            {nativeApk
              ? `${hcStatus.grantedCount}/${hcStatus.requiredCount || 7} PERMS`
              : "WEB PWA"}
          </span>
        </div>

        {nativeApk ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-secondary)]">
              <span className="truncate">
                {hcSyncBusy
                  ? "Syncing 14 days from Health Connect..."
                  : store.lastHcSyncAt
                    ? `Synced ${formatSyncTimestamp(store.lastHcSyncAt)}`
                    : "Steps, Weight, BF%, Sleep Union, RHR, Cardio HR"}
              </span>
              <button
                type="button"
                disabled={hcSyncBusy}
                onClick={() => {
                  haptic("tick");
                  if (!hcStatus.allGranted) {
                    requestNativeHealthConnectPermissions();
                  } else {
                    setHcSyncBusy(true);
                    syncNativeHealthConnect(14);
                  }
                }}
                className="min-h-[44px] px-3 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-xs font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))] shrink-0"
              >
                {!hcStatus.allGranted ? "Grant HC" : hcSyncBusy ? "Syncing..." : "Sync HC"}
              </button>
            </div>

            {!exactAlarmsOk && (
              <button
                type="button"
                onClick={() => openNativeExactAlarmSettings()}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#f59e0b]/45 bg-[#f59e0b]/12 text-[#fbbf24] text-xs font-mono font-bold"
              >
                Allow Exact Rest Timer Alarms
              </button>
            )}

            <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2 text-[11px] font-mono">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">APK Shell</span>
                <span className="text-[var(--text-primary)]">
                  v{nativeInfo?.versionName ?? "4.0.0"} ({nativeInfo?.versionCode ?? 40000})
                </span>
              </div>
              {nativeInfo?.activeOtaVersion && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-muted)]">Active OTA</span>
                  <span className="text-[#4ade80] truncate">{nativeInfo.activeOtaVersion}</span>
                </div>
              )}
              {otaStatusNote && (
                <div className="text-[10px] text-[var(--text-secondary)]">{otaStatusNote}</div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    haptic("tick");
                    setOtaStatusNote("Checking Vercel OTA manifest...");
                    checkNativeOtaUpdateWithNotify(true);
                  }}
                  className="min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-xs font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))]"
                >
                  Check OTA
                </button>
                <button
                  type="button"
                  disabled={!nativeInfo?.pendingOtaVersion}
                  onClick={() => {
                    haptic("seal");
                    applyNativeOtaUpdate();
                  }}
                  className="min-h-[44px] rounded-xl bg-[#22c55e] text-[#051b0e] disabled:bg-[var(--surface-2)] disabled:text-[var(--text-muted)] disabled:opacity-50 text-xs font-mono font-extrabold"
                >
                  Apply OTA
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] font-mono text-[var(--text-secondary)]">
              Running Web PWA (v4.0.0). Direct Health Connect (7 permissions) &amp; OTA updates activate inside the Android APK.
            </p>
            <a
              href="https://github.com/sarafpiyush98/coach-app/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--surface-2)] text-xs font-mono font-bold text-[var(--sys-accent-text,var(--sys-accent))] inline-flex items-center justify-center gap-1.5"
            >
              <Smartphone size={13} />
              <span>Android APK Releases</span>
              <ExternalLink size={11} />
            </a>
          </div>
        )}

        {/* Storage Diagnostics & Safety Wipe */}
        <div className="p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] space-y-2 text-[11px] font-mono">
          <div className="flex justify-between gap-2 text-[var(--text-muted)]">
            <span>Storage Footprint</span>
            <span className="text-[var(--text-primary)]">
              {(storageBytes.localStorageBytes / 1024).toFixed(1)} KB local · {storageBytes.pendingBytes} B queue
            </span>
          </div>
          {lastStorageError && (
            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--danger-text,#fca5a5)]">
              <span className="truncate">{lastStorageError}</span>
              <button
                type="button"
                onClick={() => {
                  clearStorageError();
                  store.clearStorageError();
                }}
                className="min-h-[44px] px-2.5 rounded-lg border border-[var(--border-subtle)] shrink-0"
              >
                Clear
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                flushPendingStorageWrites();
                haptic("tick");
                addToast({ title: "DISK FLUSHED", message: "IndexedDB & local mirror synced.", variant: "info" });
              }}
              className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-2)] text-xs font-mono font-semibold text-[var(--text-secondary)]"
            >
              Flush Writes
            </button>
            <button
              type="button"
              onClick={handleResetAllData}
              className={`min-h-[44px] rounded-xl border text-xs font-mono font-bold inline-flex items-center justify-center gap-1.5 ${
                confirmResetApp
                  ? "bg-[#ef4444]/20 border-[#ef4444]/55 text-[var(--danger-text,#fca5a5)]"
                  : "bg-[var(--surface-1)] border-[var(--border-subtle)] text-[var(--danger-text,#fca5a5)]"
              }`}
            >
              <Trash2 size={12} />
              <span>{confirmResetApp ? "Confirm Wipe?" : "Reset Local"}</span>
            </button>
          </div>
        </div>

        {/* Setup & Shortcuts */}
        <details className="rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-2.5">
          <summary className="min-h-[44px] flex items-center cursor-pointer font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
            Apps Script v4.0 Setup &amp; S25 Intents
          </summary>
          <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] font-mono space-y-2 text-[var(--text-secondary)]">
            <p>
              Paste <code>MONARCH_APPS_SCRIPT.gs</code> into <code>MONARCH_LEDGER</code> -&gt; Set Script Property <code>MONARCH_SYNC_SECRET</code>.
            </p>
            <div className="space-y-1">
              {S25_INTENTS.map((item) => (
                <div
                  key={item.url}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)]"
                >
                  <span className="truncate">{item.label}</span>
                  <code className="shrink-0 text-[var(--sys-accent-text,var(--sys-accent))]">
                    {item.url}
                  </code>
                </div>
              ))}
            </div>
          </div>
        </details>
      </section>

      {/* Clipboard-blocked fallback modal */}
      {clipboardModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        >
          <div className="sys-panel-modal w-full max-w-md rounded-2xl p-4 border border-[var(--border-accent)] space-y-3">
            <div className="sys-eyebrow text-xs text-[var(--sys-accent-text,var(--sys-accent))]">
              {clipboardModal.title}
            </div>
            <textarea
              readOnly
              rows={8}
              value={clipboardModal.content}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full p-2.5 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={() => setClipboardModal(null)}
              className="w-full min-h-[44px] rounded-xl bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-xs font-extrabold"
            >
              CLOSE
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
