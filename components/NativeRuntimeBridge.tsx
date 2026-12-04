"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useToastStore } from "@/components/ui/system-toast";
import { getTodayKey, useMonarchStore } from "@/lib/monarch-store";
import type { SystemThemeId } from "@/lib/boss-engine";
import {
  applyNativeOtaUpdate,
  checkNativeOtaUpdate,
  getNativeAppInfo,
  getNativeHealthConnectStatus,
  isNativeApk,
  notifyNativeAppBooted,
  reportNativeBootCrash,
  setNativeAudioPrefs,
  setNativeSystemThemeColor,
  syncNativeHealthConnect,
  type NativeHealthConnectPayload,
  type NativeHealthConnectStatus,
} from "@/lib/native-bridge";
import { getAudioPrefs } from "@/lib/sounds";
import { getLastStorageError, clearStorageError } from "@/lib/store/idb-storage";
import { selectDatesToPush } from "@/lib/store/ledger-sync";

interface OtaStatusEventDetail {
  status?: string;
  message?: string;
  notify?: boolean;
}

interface OtaReadyEventDetail {
  version?: string;
}

interface OtaRollbackEventDetail {
  restoredVersion?: string | null;
  reason?: string;
}

const HC_AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const LEDGER_AUTO_SYNC_COOLDOWN_MS = 2 * 60 * 1000;
const CLOUD_AUTO_BACKUP_INTERVAL_MS = 30 * 60 * 1000;
const CLOUD_AUTO_BACKUP_COOLDOWN_MS = 5 * 60 * 1000;

const THEME_SURFACE0_HEX: Record<SystemThemeId, string> = {
  monarch_cyan: "#04070F",
  blood_igris: "#0a0408",
  shadow_violet: "#070411",
  white_flame: "#090805",
};

let lastAutoHcSyncMs = 0;
let lastAutoLedgerSyncMs = 0;
let lastAutoBackupAttemptMs = 0;

const emptySubscribe = () => () => {};

function getNeedsTopShieldClient(): boolean {
  if (!isNativeApk()) return false;
  const info = getNativeAppInfo();
  return (info?.versionCode ?? 0) < 30501;
}

export function NativeRuntimeBridge() {
  const addToast = useToastStore((s) => s.add);
  const hasHydrated = useMonarchStore((s) => s.hasHydrated);
  const activeThemeId = useMonarchStore((s) => s.activeThemeId ?? "monarch_cyan");
  const activeSession = useMonarchStore((s) => s.activeSession);

  const needsTopShield = useSyncExternalStore(
    emptySubscribe,
    getNeedsTopShieldClient,
    () => false
  );

  const [readyOtaVersion, setReadyOtaVersion] = useState<string | null>(null);
  const [otaDismissed, setOtaDismissed] = useState(false);
  const [isRestBlockingOta, setIsRestBlockingOta] = useState(false);
  const [rollbackNotice, setRollbackNotice] = useState<OtaRollbackEventDetail | null>(null);

  const bootConfirmedRef = useRef(false);
  const swimAlertedDateRef = useRef<string | null>(null);
  const storageWarnedRef = useRef(false);
  const coordinatorInFlightRef = useRef(false);
  const pendingCycleRef = useRef(false);
  const pendingHcResolveRef = useRef<(() => void) | null>(null);

  // Sync top status bar shield CSS var on older embedded APKs
  useEffect(() => {
    if (!needsTopShield) {
      document.documentElement.style.removeProperty("--native-safe-top");
      return;
    }
    document.documentElement.style.setProperty(
      "--native-safe-top",
      "max(env(safe-area-inset-top, 0px), 32px)"
    );
    return () => {
      document.documentElement.style.removeProperty("--native-safe-top");
    };
  }, [needsTopShield]);

  // Global uncaught error hooks to guard against broken OTA bundles
  useEffect(() => {
    if (!isNativeApk()) return;

    const handleGlobalError = (ev: ErrorEvent) => {
      const msg = ev.message || ev.error?.message || "Uncaught JS error";
      const isFatalBoot =
        !bootConfirmedRef.current ||
        /ChunkLoadError|Loading chunk|SyntaxError|ReferenceError/i.test(msg);
      if (isFatalBoot) {
        reportNativeBootCrash(msg.slice(0, 180));
      }
    };

    const handleRejection = (ev: PromiseRejectionEvent) => {
      const raw = ev.reason instanceof Error ? ev.reason.message : String(ev.reason ?? "");
      if (
        !bootConfirmedRef.current ||
        /ChunkLoadError|Loading chunk|SyntaxError/i.test(raw)
      ) {
        reportNativeBootCrash((raw || "Unhandled rejection").slice(0, 180));
      }
    };

    window.addEventListener("error", handleGlobalError);
    window.addEventListener("unhandledrejection", handleRejection);
    return () => {
      window.removeEventListener("error", handleGlobalError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);

  // Notify native watchdog on mount + hydration, sync native audio & theme color prefs, surface storage errors
  useEffect(() => {
    if (!hasHydrated) return;

    const storageErr = getLastStorageError();
    if (storageErr && !storageWarnedRef.current) {
      storageWarnedRef.current = true;
      addToast({
        title: "STORAGE QUOTA WARNING",
        message: storageErr,
        variant: "warning",
        duration: 5000,
      });
      clearStorageError();
    }

    if (!isNativeApk()) return;

    if (!bootConfirmedRef.current) {
      bootConfirmedRef.current = true;
      window.requestAnimationFrame(() => {
        notifyNativeAppBooted();
      });
    }

    const { muted, hapticMode } = getAudioPrefs();
    setNativeAudioPrefs(muted, hapticMode);

    const handleMuteChange = () => {
      const prefs = getAudioPrefs();
      setNativeAudioPrefs(prefs.muted, prefs.hapticMode);
    };
    window.addEventListener("monarch-mute-change", handleMuteChange);
    return () => {
      window.removeEventListener("monarch-mute-change", handleMuteChange);
    };
  }, [addToast, hasHydrated]);

  // Keep native system status/navigation bars matched to the active HUD theme
  useEffect(() => {
    if (!hasHydrated || !isNativeApk()) return;
    const raf = window.requestAnimationFrame(() => {
      const computedHex = getComputedStyle(document.documentElement)
        .getPropertyValue("--surface-0")
        .trim();
      const targetHex = /^#[0-9a-fA-F]{6}$/.test(computedHex)
        ? computedHex
        : (THEME_SURFACE0_HEX[activeThemeId] ?? "#04070F");
      setNativeSystemThemeColor(targetHex);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeThemeId, hasHydrated]);

  // Track active workout rest timer so OTA reload prompt never interrupts an active set/rest interval
  useEffect(() => {
    const restSec = activeSession?.activeRestTargetSec ?? null;
    const lastSetMs = activeSession?.lastSetAtMs ?? null;
    if (!activeSession || !restSec || !lastSetMs) {
      const clearTimer = window.setTimeout(() => setIsRestBlockingOta(false), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const expiresAtMs = lastSetMs + (restSec + 12) * 1000;
    const remainingMs = expiresAtMs - Date.now();
    if (remainingMs <= 0) {
      const clearTimer = window.setTimeout(() => setIsRestBlockingOta(false), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const startTimer = window.setTimeout(() => setIsRestBlockingOta(true), 0);
    const endTimer = window.setTimeout(() => setIsRestBlockingOta(false), remainingMs);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
    };
  }, [activeSession]);

  // OTA lifecycle listeners (ready, status, rollback + hardware back close for rollback modal)
  useEffect(() => {
    if (!isNativeApk()) return;

    const handleOtaReady = (ev: Event) => {
      const detail = (ev as CustomEvent<OtaReadyEventDetail>).detail;
      const version = detail?.version?.trim() || "latest";
      setReadyOtaVersion(version);
      setOtaDismissed(false);
    };

    const handleOtaStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<OtaStatusEventDetail>).detail;
      if (!detail?.notify || !detail.message) return;
      addToast({
        title:
          detail.status === "error"
            ? "OTA CHECK FAILED"
            : "OTA SYSTEM STATUS",
        message: detail.message,
        variant: detail.status === "error" ? "warning" : "info",
        duration: 3600,
      });
    };

    const handleOtaRollback = (ev: Event) => {
      const detail = (ev as CustomEvent<OtaRollbackEventDetail>).detail ?? {};
      setRollbackNotice({
        restoredVersion: detail.restoredVersion ?? null,
        reason: detail.reason || "Bundle integrity watchdog triggered recovery.",
      });
    };

    window.addEventListener("monarch:ota-ready", handleOtaReady);
    window.addEventListener("monarch:ota-status", handleOtaStatus);
    window.addEventListener("monarch:ota-rollback", handleOtaRollback);

    const checkTimer = window.setTimeout(() => {
      checkNativeOtaUpdate();
    }, 1500);

    return () => {
      window.clearTimeout(checkTimer);
      window.removeEventListener("monarch:ota-ready", handleOtaReady);
      window.removeEventListener("monarch:ota-status", handleOtaStatus);
      window.removeEventListener("monarch:ota-rollback", handleOtaRollback);
    };
  }, [addToast]);

  // Health Connect data + permissions handlers
  useEffect(() => {
    if (!isNativeApk() || !hasHydrated) return;

    let retryTimer: number | null = null;

    const processHcData = (detail: NativeHealthConnectPayload | undefined, attempt = 0) => {
      if (!detail) return;
      const store = useMonarchStore.getState();
      if (!store.hasHydrated && attempt < 10) {
        retryTimer = window.setTimeout(() => processHcData(detail, attempt + 1), 150);
        return;
      }
      const res = store.applyHealthConnectSync(detail);
      if (pendingHcResolveRef.current) {
        const resolve = pendingHcResolveRef.current;
        pendingHcResolveRef.current = null;
        resolve();
      }
      if (res.ok && res.sportsAdded > 0) {
        addToast({
          title: "WATCH WORKOUT SYNCED",
          message: res.message,
          variant: "success",
          duration: 3200,
        });
      }

      // Today-only Swim-Before-Lift alert
      if (res.ok) {
        const todayKey = getTodayKey();
        const latestState = useMonarchStore.getState();
        const todayRec = latestState.days[todayKey];
        const hasTodaySwimPayload = detail.days?.some(
          (d) => d.date === todayKey && (d.swimSportMin ?? 0) > 0
        );
        const hasTodaySwim = todayRec?.movements?.some((m) => m.kind === "cg_swim");
        const hasStrengthToday = (todayRec?.workouts?.length ?? 0) > 0;
        if (
          hasTodaySwimPayload &&
          hasTodaySwim &&
          !hasStrengthToday &&
          swimAlertedDateRef.current !== todayKey
        ) {
          swimAlertedDateRef.current = todayKey;
          addToast({
            title: "SWIM DETECTED TODAY",
            message: "Morning swim logged - Today's Gate shifts to 15m -> Gear-1.",
            variant: "info",
            duration: 3800,
          });
        }
      }
    };

    const handleHcData = (ev: Event) => {
      const detail = (ev as CustomEvent<NativeHealthConnectPayload>).detail;
      processHcData(detail);
    };

    const handleHcPermissions = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<NativeHealthConnectStatus>>).detail;
      if (detail && typeof detail.grantedCount === "number" && detail.grantedCount > 0) {
        lastAutoHcSyncMs = Date.now();
        addToast({
          title: detail.allGranted
            ? "HEALTH CONNECT CONNECTED"
            : "HEALTH CONNECT UPDATED",
          message: `${detail.grantedCount}/${detail.requiredCount ?? 7} datasets granted. Syncing 14 days...`,
          variant: "success",
          duration: 2800,
        });
      }
    };

    window.addEventListener("monarch:hc-data", handleHcData);
    window.addEventListener("monarch:hc-permissions", handleHcPermissions);

    return () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      window.removeEventListener("monarch:hc-data", handleHcData);
      window.removeEventListener("monarch:hc-permissions", handleHcPermissions);
    };
  }, [addToast, hasHydrated]);

  // Sequential, coalesced, visible-only SyncCoordinator: HC -> Dirty Ledger -> >=30m Backup
  useEffect(() => {
    if (!hasHydrated) return;

    const runSyncCycle = async (forceLedger = false) => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      if (coordinatorInFlightRef.current) {
        pendingCycleRef.current = true;
        return;
      }

      coordinatorInFlightRef.current = true;
      try {
        const now = Date.now();

        // Step 1: Health Connect (native APK only, 5m cooldown)
        if (
          isNativeApk() &&
          now - lastAutoHcSyncMs >= HC_AUTO_SYNC_COOLDOWN_MS &&
          getNativeHealthConnectStatus().grantedCount > 0
        ) {
          lastAutoHcSyncMs = now;
          await new Promise<void>((resolve) => {
            const finish = () => {
              window.clearTimeout(fallbackTimer);
              resolve();
            };
            const fallbackTimer = window.setTimeout(() => {
              if (pendingHcResolveRef.current === finish) {
                pendingHcResolveRef.current = null;
              }
              resolve();
            }, 1800);
            pendingHcResolveRef.current = finish;
            syncNativeHealthConnect(14);
          });
        }

        if (document.visibilityState !== "visible") return;
        if (typeof navigator !== "undefined" && !navigator.onLine) return;

        // Step 2: Dirty-date Ledger Sync
        const state = useMonarchStore.getState();
        if (!state.webhookUrl.trim()) return;

        const todayKey = getTodayKey();
        const pendingDates = selectDatesToPush(state, todayKey);
        const hasDirtyRevisions = pendingDates.some(
          (dt) =>
            (state.days[dt]?.dayRevision ?? 0) > (state.pushedRevisionByDate?.[dt] ?? 0)
        );
        if (
          forceLedger ||
          hasDirtyRevisions ||
          Date.now() - lastAutoLedgerSyncMs >= LEDGER_AUTO_SYNC_COOLDOWN_MS
        ) {
          lastAutoLedgerSyncMs = Date.now();
          await state.syncWithLedger().catch(() => {});
        }

        if (document.visibilityState !== "visible") return;
        if (typeof navigator !== "undefined" && !navigator.onLine) return;

        // Step 3: >= 30m Throttled Cloud Backup (strictly while visible)
        const nowBackup = Date.now();
        if (nowBackup - lastAutoBackupAttemptMs < CLOUD_AUTO_BACKUP_COOLDOWN_MS) return;

        const latest = useMonarchStore.getState();
        const dayList = Object.values(latest.days ?? {});
        const totalWorkouts = dayList.reduce((sum, d) => sum + (d?.workouts?.length ?? 0), 0);
        const daysWithRealLogs = dayList.filter(
          (d) =>
            (d?.workouts?.length ?? 0) > 0 ||
            (d?.foods?.length ?? 0) > 0 ||
            (d?.movements?.length ?? 0) > 0 ||
            (typeof d?.scaleWeightKg === "number" && d.scaleWeightKg >= 40)
        ).length;
        if (totalWorkouts === 0 && daysWithRealLogs < 2) return;

        const lastBackupMs = latest.lastCloudBackupAt ? Date.parse(latest.lastCloudBackupAt) : 0;
        if (
          Number.isFinite(lastBackupMs) &&
          lastBackupMs > 0 &&
          nowBackup - lastBackupMs < CLOUD_AUTO_BACKUP_INTERVAL_MS
        ) {
          return;
        }

        lastAutoBackupAttemptMs = nowBackup;
        await latest.backupSnapshotToLedger().catch(() => {});
      } finally {
        coordinatorInFlightRef.current = false;
        if (pendingCycleRef.current) {
          pendingCycleRef.current = false;
          if (document.visibilityState === "visible") {
            void runSyncCycle(false);
          }
        }
      }
    };

    const handleVisibleTrigger = () => {
      if (document.visibilityState === "visible") {
        void runSyncCycle(false);
      }
    };

    const handleOnline = () => {
      if (document.visibilityState === "visible") {
        void runSyncCycle(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibleTrigger);
    window.addEventListener("monarch:resume", handleVisibleTrigger);
    window.addEventListener("online", handleOnline);

    const startupTimer = window.setTimeout(() => {
      void runSyncCycle(true);
    }, 650);

    return () => {
      window.clearTimeout(startupTimer);
      document.removeEventListener("visibilitychange", handleVisibleTrigger);
      window.removeEventListener("monarch:resume", handleVisibleTrigger);
      window.removeEventListener("online", handleOnline);
    };
  }, [hasHydrated]);

  const showOtaBanner = Boolean(
    readyOtaVersion && !otaDismissed && !isRestBlockingOta && isNativeApk()
  );

  return (
    <>
      {needsTopShield && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-[65] pointer-events-none bg-[var(--surface-0)]"
          style={{ height: "var(--native-safe-top, 0px)" }}
        />
      )}

      {showOtaBanner && readyOtaVersion && (
        <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] left-3 right-3 z-[80] max-w-md mx-auto">
          <div className="sys-panel-modal rounded-xl p-3 border border-[var(--border-accent)] shadow-lg flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="sys-eyebrow text-[10px] text-[var(--sys-accent-text,var(--sys-accent))]">
                OTA BUNDLE READY
              </div>
              <div className="text-[11px] font-mono text-[var(--text-primary)] truncate">
                Version {readyOtaVersion} staged cleanly.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOtaDismissed(true)}
                className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[11px] font-mono font-bold text-[var(--text-secondary)]"
              >
                LATER
              </button>
              <button
                type="button"
                onClick={() => applyNativeOtaUpdate()}
                className="min-h-[44px] px-3 rounded-lg border border-[var(--border-accent)] bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] text-[11px] font-mono font-extrabold tracking-wider"
              >
                APPLY &amp; RELOAD
              </button>
            </div>
          </div>
        </div>
      )}

      {rollbackNotice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="System Integrity Restored"
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        >
          <div className="sys-panel-modal w-full max-w-sm rounded-2xl p-4 border border-[var(--warning)] space-y-3">
            <div className="sys-eyebrow text-[11px] text-[var(--warning)]">
              [ ! SYSTEM INTEGRITY RESTORED ]
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
              Monarch rolled back an unstable OTA bundle cleanly so your training data stays safe.
            </p>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5 text-[11px] font-mono space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">ACTIVE BUNDLE</span>
                <span className="text-[var(--text-primary)] font-semibold">
                  {rollbackNotice.restoredVersion ?? "Embedded APK"}
                </span>
              </div>
              <div className="text-[10px] text-[var(--text-muted)] break-words">
                Reason: {rollbackNotice.reason}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRollbackNotice(null)}
              className="w-full min-h-[44px] rounded-xl border border-[var(--border-accent)] bg-[var(--sys-accent)] text-[var(--sys-cta-fg,#030712)] font-mono text-[12px] font-extrabold tracking-wider"
            >
              ACKNOWLEDGE
            </button>
          </div>
        </div>
      )}
    </>
  );
}
