"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useToastStore } from "@/components/ui/system-toast";
import { useMonarchStore } from "@/lib/monarch-store";
import {
  checkNativeOtaUpdate,
  getNativeAppInfo,
  getNativeHealthConnectStatus,
  isNativeApk,
  syncNativeHealthConnect,
  type NativeHealthConnectPayload,
  type NativeHealthConnectStatus,
} from "@/lib/native-bridge";

interface OtaStatusEventDetail {
  status?: string;
  message?: string;
  notify?: boolean;
}

const HC_AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const LEDGER_AUTO_SYNC_COOLDOWN_MS = 2 * 60 * 1000;
const CLOUD_AUTO_BACKUP_INTERVAL_MS = 30 * 60 * 1000;
const CLOUD_AUTO_BACKUP_COOLDOWN_MS = 5 * 60 * 1000;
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
  const needsTopShield = useSyncExternalStore(
    emptySubscribe,
    getNeedsTopShieldClient,
    () => false
  );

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

  useEffect(() => {
    if (!isNativeApk()) return;

    const handleOtaReady = () => {
      addToast({
        title: "SYSTEM UPDATE READY",
        message:
          "Fresh Monarch bundle downloaded. Tap Apply in Status or restart app.",
        variant: "info",
        duration: 5000,
      });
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

    window.addEventListener("monarch:ota-ready", handleOtaReady);
    window.addEventListener("monarch:ota-status", handleOtaStatus);

    const checkTimer = window.setTimeout(() => {
      checkNativeOtaUpdate();
    }, 1500);

    return () => {
      window.clearTimeout(checkTimer);
      window.removeEventListener("monarch:ota-ready", handleOtaReady);
      window.removeEventListener("monarch:ota-status", handleOtaStatus);
    };
  }, [addToast]);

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
      if (res.ok && res.sportsAdded > 0) {
        addToast({
          title: "WATCH WORKOUT SYNCED",
          message: res.message,
          variant: "success",
          duration: 3200,
        });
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
          message: `${detail.grantedCount}/${detail.requiredCount ?? 5} datasets granted. Syncing 14 days...`,
          variant: "success",
          duration: 2800,
        });
      }
    };

    const maybeAutoSyncHc = () => {
      const now = Date.now();
      if (now - lastAutoHcSyncMs < HC_AUTO_SYNC_COOLDOWN_MS) return;
      if (getNativeHealthConnectStatus().grantedCount <= 0) return;
      lastAutoHcSyncMs = now;
      syncNativeHealthConnect(14);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        maybeAutoSyncHc();
      }
    };

    window.addEventListener("monarch:hc-data", handleHcData);
    window.addEventListener("monarch:hc-permissions", handleHcPermissions);
    document.addEventListener("visibilitychange", handleVisibility);

    const startupTimer = window.setTimeout(() => {
      maybeAutoSyncHc();
    }, 350);

    return () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      window.clearTimeout(startupTimer);
      window.removeEventListener("monarch:hc-data", handleHcData);
      window.removeEventListener("monarch:hc-permissions", handleHcPermissions);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [addToast, hasHydrated]);

  useEffect(() => {
    if (!isNativeApk() || !hasHydrated) return;

    const maybeAutoSyncAndBackup = async (
      backupMinIntervalMs: number,
      forceLedgerSync = false
    ) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const now = Date.now();
      const state = useMonarchStore.getState();
      if (!state.webhookUrl.trim()) return;

      if (forceLedgerSync || now - lastAutoLedgerSyncMs >= LEDGER_AUTO_SYNC_COOLDOWN_MS) {
        lastAutoLedgerSyncMs = now;
        await state.syncWithLedger().catch(() => {});
      }

      if (now - lastAutoBackupAttemptMs < CLOUD_AUTO_BACKUP_COOLDOWN_MS) return;
      const latest = useMonarchStore.getState();
      const dayList = Object.values(latest.days ?? {});
      const totalWorkouts = dayList.reduce(
        (sum, d) => sum + (d?.workouts?.length ?? 0),
        0
      );
      const daysWithRealLogs = dayList.filter(
        (d) =>
          (d?.workouts?.length ?? 0) > 0 ||
          (d?.foods?.length ?? 0) > 0 ||
          (d?.movements?.length ?? 0) > 0 ||
          (typeof d?.scaleWeightKg === "number" && d.scaleWeightKg >= 40)
      ).length;
      if (totalWorkouts === 0 && daysWithRealLogs < 2) {
        return;
      }
      const lastBackupMs = latest.lastCloudBackupAt
        ? Date.parse(latest.lastCloudBackupAt)
        : 0;
      if (
        Number.isFinite(lastBackupMs) &&
        lastBackupMs > 0 &&
        now - lastBackupMs < backupMinIntervalMs
      ) {
        return;
      }
      lastAutoBackupAttemptMs = now;
      await latest.backupSnapshotToLedger().catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void maybeAutoSyncAndBackup(CLOUD_AUTO_BACKUP_INTERVAL_MS);
      } else if (document.visibilityState === "hidden") {
        void maybeAutoSyncAndBackup(CLOUD_AUTO_BACKUP_COOLDOWN_MS);
      }
    };

    const handleOnline = () => {
      void maybeAutoSyncAndBackup(CLOUD_AUTO_BACKUP_COOLDOWN_MS);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);

    const startupTimer = window.setTimeout(() => {
      void maybeAutoSyncAndBackup(CLOUD_AUTO_BACKUP_INTERVAL_MS, true);
    }, 2500);

    return () => {
      window.clearTimeout(startupTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
    };
  }, [hasHydrated]);

  if (!needsTopShield) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[65] pointer-events-none bg-[var(--surface-0)]"
      style={{ height: "var(--native-safe-top, 0px)" }}
    />
  );
}
