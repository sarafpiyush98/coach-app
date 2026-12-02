"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useToastStore } from "@/components/ui/system-toast";
import {
  checkNativeOtaUpdate,
  getNativeAppInfo,
  isNativeApk,
} from "@/lib/native-bridge";

interface OtaStatusEventDetail {
  status?: string;
  message?: string;
  notify?: boolean;
}

const emptySubscribe = () => () => {};

function getNeedsTopShieldClient(): boolean {
  if (!isNativeApk()) return false;
  const info = getNativeAppInfo();
  return (info?.versionCode ?? 0) < 30501;
}

export function NativeRuntimeBridge() {
  const addToast = useToastStore((s) => s.add);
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

  if (!needsTopShield) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[65] pointer-events-none bg-[var(--surface-0)]"
      style={{ height: "var(--native-safe-top, 0px)" }}
    />
  );
}
