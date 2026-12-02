"use client";

import { useEffect } from "react";
import { useToastStore } from "@/components/ui/system-toast";
import { checkNativeOtaUpdate, isNativeApk } from "@/lib/native-bridge";

interface OtaStatusEventDetail {
  status?: string;
  message?: string;
  notify?: boolean;
}

export function NativeRuntimeBridge() {
  const addToast = useToastStore((s) => s.add);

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

  return null;
}
