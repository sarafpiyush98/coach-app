export interface NativeAppInfo {
  versionName: string;
  versionCode: number;
  activeOtaVersion: string | null;
  pendingOtaVersion: string | null;
}

export type NativeHealthConnectSdkStatus =
  | "available"
  | "update_required"
  | "apk_update_required"
  | "unavailable";

export interface NativeHealthConnectStatus {
  sdkStatus: NativeHealthConnectSdkStatus;
  available: boolean;
  allGranted: boolean;
  grantedCount: number;
  requiredCount: number;
}

export type NativeHealthConnectSportKind =
  | "badminton_1h"
  | "badminton_2h"
  | "cg_swim"
  | "zone2_jog"
  | "sunrise_trek"
  | "brisk_walk";

export interface NativeHealthConnectSport {
  id: string;
  kind: NativeHealthConnectSportKind;
  label: string;
  durationMin: number;
  startIso: string;
}

export interface NativeHealthConnectDay {
  date: string;
  steps: number | null;
  weightKg: number | null;
  bodyFatPct: number | null;
  sleepHours: number | null;
  swimSportMin: number;
  sports: NativeHealthConnectSport[];
}

export interface NativeHealthConnectPayload {
  ok: boolean;
  error?: string;
  sdkStatus?: NativeHealthConnectSdkStatus;
  syncedAt?: string;
  days?: NativeHealthConnectDay[];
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
  getHealthConnectStatus?(): string;
  requestHealthConnectPermissions?(): void;
  syncHealthConnect?(daysBack: number): void;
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
          : "3.6.2",
      versionCode:
        typeof parsed.versionCode === "number" && Number.isFinite(parsed.versionCode)
          ? parsed.versionCode
          : 30602,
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

const DEFAULT_HEALTH_CONNECT_STATUS: NativeHealthConnectStatus = {
  sdkStatus: "unavailable",
  available: false,
  allGranted: false,
  grantedCount: 0,
  requiredCount: 5,
};

const APK_UPDATE_REQUIRED_STATUS: NativeHealthConnectStatus = {
  sdkStatus: "apk_update_required",
  available: false,
  allGranted: false,
  grantedCount: 0,
  requiredCount: 5,
};

export function getRawNativeHealthConnectStatus(): string {
  if (typeof window === "undefined" || !window.MonarchNative) {
    return "";
  }
  if (typeof window.MonarchNative.getHealthConnectStatus !== "function") {
    return JSON.stringify(APK_UPDATE_REQUIRED_STATUS);
  }
  try {
    const raw = window.MonarchNative.getHealthConnectStatus();
    return typeof raw === "string" ? raw : "";
  } catch {
    return "";
  }
}

export function parseNativeHealthConnectStatus(
  raw: string
): NativeHealthConnectStatus {
  if (!raw) return DEFAULT_HEALTH_CONNECT_STATUS;
  try {
    const parsed = JSON.parse(raw) as Partial<NativeHealthConnectStatus>;
    const sdkStatus: NativeHealthConnectSdkStatus =
      parsed.sdkStatus === "available" ||
      parsed.sdkStatus === "update_required" ||
      parsed.sdkStatus === "apk_update_required" ||
      parsed.sdkStatus === "unavailable"
        ? parsed.sdkStatus
        : "unavailable";
    const requiredCount =
      typeof parsed.requiredCount === "number" &&
      Number.isFinite(parsed.requiredCount) &&
      parsed.requiredCount > 0
        ? Math.round(parsed.requiredCount)
        : 5;
    const grantedCount =
      typeof parsed.grantedCount === "number" &&
      Number.isFinite(parsed.grantedCount)
        ? Math.max(0, Math.min(requiredCount, Math.round(parsed.grantedCount)))
        : 0;
    const available =
      typeof parsed.available === "boolean"
        ? parsed.available
        : sdkStatus === "available";
    const allGranted =
      typeof parsed.allGranted === "boolean"
        ? parsed.allGranted
        : available && grantedCount >= requiredCount;
    return {
      sdkStatus,
      available,
      allGranted,
      grantedCount,
      requiredCount,
    };
  } catch {
    return DEFAULT_HEALTH_CONNECT_STATUS;
  }
}

export function getNativeHealthConnectStatus(): NativeHealthConnectStatus {
  return parseNativeHealthConnectStatus(getRawNativeHealthConnectStatus());
}

export function requestNativeHealthConnectPermissions(): void {
  if (
    typeof window === "undefined" ||
    !window.MonarchNative?.requestHealthConnectPermissions
  ) {
    return;
  }
  try {
    window.MonarchNative.requestHealthConnectPermissions();
  } catch {
    // native bridge optional
  }
}

export function syncNativeHealthConnect(daysBack = 14): void {
  if (
    typeof window === "undefined" ||
    !window.MonarchNative?.syncHealthConnect
  ) {
    return;
  }
  try {
    const safeDays = Number.isFinite(daysBack)
      ? Math.max(1, Math.min(30, Math.round(daysBack)))
      : 14;
    window.MonarchNative.syncHealthConnect(safeDays);
  } catch {
    // native bridge optional
  }
}
