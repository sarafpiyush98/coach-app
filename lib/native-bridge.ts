export interface NativeAppInfo {
  versionName: string;
  versionCode: number;
  activeOtaVersion: string | null;
  pendingOtaVersion: string | null;
}

export interface MonarchNativeBridge {
  getAppInfo(): string;
  haptic(kind: string): void;
  keepScreenOn(enabled: boolean): void;
  scheduleRestNotification(delaySec: number, title: string, body: string): void;
  cancelRestNotification(): void;
  checkOtaUpdate(): void;
  applyOtaUpdate(): void;
  setOpenModalCount?(count: number): void;
}

declare global {
  interface Window {
    MonarchNative?: Partial<MonarchNativeBridge>;
  }
}

export function isNativeApk(): boolean {
  return typeof window !== "undefined" && Boolean(window.MonarchNative);
}

export function getRawNativeAppInfo(): string {
  if (typeof window === "undefined" || !window.MonarchNative?.getAppInfo) {
    return "";
  }
  try {
    const raw = window.MonarchNative.getAppInfo();
    return typeof raw === "string" ? raw : "";
  } catch {
    return "";
  }
}

export function parseNativeAppInfo(raw: string): NativeAppInfo | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<NativeAppInfo>;
    return {
      versionName:
        typeof parsed.versionName === "string" && parsed.versionName.trim()
          ? parsed.versionName.trim()
          : "3.5.1",
      versionCode:
        typeof parsed.versionCode === "number" && Number.isFinite(parsed.versionCode)
          ? parsed.versionCode
          : 30501,
      activeOtaVersion:
        typeof parsed.activeOtaVersion === "string" && parsed.activeOtaVersion.trim()
          ? parsed.activeOtaVersion.trim()
          : null,
      pendingOtaVersion:
        typeof parsed.pendingOtaVersion === "string" && parsed.pendingOtaVersion.trim()
          ? parsed.pendingOtaVersion.trim()
          : null,
    };
  } catch {
    return null;
  }
}

export function getNativeAppInfo(): NativeAppInfo | null {
  return parseNativeAppInfo(getRawNativeAppInfo());
}

export function nativeHaptic(kind: string): boolean {
  if (typeof window === "undefined" || !window.MonarchNative?.haptic) {
    return false;
  }
  try {
    window.MonarchNative.haptic(kind);
    return true;
  } catch {
    return false;
  }
}

export function setNativeKeepScreenOn(enabled: boolean): void {
  if (typeof window === "undefined" || !window.MonarchNative?.keepScreenOn) {
    return;
  }
  try {
    window.MonarchNative.keepScreenOn(Boolean(enabled));
  } catch {
    // native bridge optional
  }
}

export function scheduleNativeRestNotification(
  delaySec: number,
  title: string,
  body: string
): void {
  if (
    typeof window === "undefined" ||
    !window.MonarchNative?.scheduleRestNotification
  ) {
    return;
  }
  try {
    const safeDelay = Math.max(1, Math.round(delaySec));
    window.MonarchNative.scheduleRestNotification(safeDelay, title, body);
  } catch {
    // native bridge optional
  }
}

export function cancelNativeRestNotification(): void {
  if (
    typeof window === "undefined" ||
    !window.MonarchNative?.cancelRestNotification
  ) {
    return;
  }
  try {
    window.MonarchNative.cancelRestNotification();
  } catch {
    // native bridge optional
  }
}

export function checkNativeOtaUpdate(): void {
  if (typeof window === "undefined" || !window.MonarchNative?.checkOtaUpdate) {
    return;
  }
  try {
    window.MonarchNative.checkOtaUpdate();
  } catch {
    // native bridge optional
  }
}

export function applyNativeOtaUpdate(): void {
  if (typeof window === "undefined" || !window.MonarchNative?.applyOtaUpdate) {
    return;
  }
  try {
    window.MonarchNative.applyOtaUpdate();
  } catch {
    // native bridge optional
  }
}

export function setNativeOpenModalCount(count: number): void {
  if (typeof window === "undefined" || !window.MonarchNative?.setOpenModalCount) {
    return;
  }
  try {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
    window.MonarchNative.setOpenModalCount(safeCount);
  } catch {
    // native bridge optional
  }
}
