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
  dataOrigin?: string;
  isSamsungOrigin?: boolean;
}

export interface NativeHealthConnectDay {
  date: string;
  steps: number | null;
  weightKg: number | null;
  bodyFatPct: number | null;
  sleepHours: number | null;
  sleepUnionHours?: number | null;
  napMinutes?: number;
  restingHrBpm?: number | null;
  avgCardioHrBpm?: number | null;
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
  setAudioPrefs?(audioMuted: boolean, hapticMode: string): void;
  setSystemThemeColor?(surface0Hex: string): void;
  canScheduleExactAlarms?(): boolean;
  openExactAlarmSettings?(): void;
  notifyAppBooted?(): void;
  reportBootCrash?(reason: string): void;
  checkOtaUpdateWithNotify?(manual: boolean): void;
}

declare global {
  interface Window {
    MonarchNative?: Partial<MonarchNativeBridge>;
  }
}

export interface NativeBridgeErrorRecord {
  method: string;
  message: string;
  atIso: string;
}

const bridgeErrors: NativeBridgeErrorRecord[] = [];

function recordBridgeError(method: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err ?? "Native error");
  bridgeErrors.push({ method, message, atIso: new Date().toISOString() });
  if (bridgeErrors.length > 25) {
    bridgeErrors.shift();
  }
}

export function getNativeBridgeErrors(): NativeBridgeErrorRecord[] {
  return [...bridgeErrors];
}

export function resetNativeBridgeErrors(): void {
  bridgeErrors.length = 0;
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
  } catch (err) {
    recordBridgeError("getAppInfo", err);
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
          : "4.0.0",
      versionCode:
        typeof parsed.versionCode === "number" && Number.isFinite(parsed.versionCode)
          ? parsed.versionCode
          : 40000,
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
  requiredCount: 7,
};

const APK_UPDATE_REQUIRED_STATUS: NativeHealthConnectStatus = {
  sdkStatus: "apk_update_required",
  available: false,
  allGranted: false,
  grantedCount: 0,
  requiredCount: 7,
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
  } catch (err) {
    recordBridgeError("getHealthConnectStatus", err);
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
        : 7;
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
  } catch (err) {
    recordBridgeError("parseNativeHealthConnectStatus", err);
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
  } catch (err) {
    recordBridgeError("requestHealthConnectPermissions", err);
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
  } catch (err) {
    recordBridgeError("syncHealthConnect", err);
  }
}

export function setNativeAudioPrefs(audioMuted: boolean, hapticMode: string): void {
  if (typeof window === "undefined" || !window.MonarchNative?.setAudioPrefs) {
    return;
  }
  try {
    window.MonarchNative.setAudioPrefs(Boolean(audioMuted), hapticMode);
  } catch (err) {
    recordBridgeError("setAudioPrefs", err);
  }
}

export function setNativeSystemThemeColor(surface0Hex: string): void {
  if (typeof window === "undefined" || !window.MonarchNative?.setSystemThemeColor) {
    return;
  }
  try {
    if (typeof surface0Hex === "string" && surface0Hex.trim()) {
      window.MonarchNative.setSystemThemeColor(surface0Hex.trim());
    }
  } catch (err) {
    recordBridgeError("setSystemThemeColor", err);
  }
}

export function canScheduleNativeExactAlarms(): boolean {
  if (typeof window === "undefined" || !window.MonarchNative?.canScheduleExactAlarms) {
    return true;
  }
  try {
    return Boolean(window.MonarchNative.canScheduleExactAlarms());
  } catch (err) {
    recordBridgeError("canScheduleExactAlarms", err);
    return false;
  }
}

export function openNativeExactAlarmSettings(): void {
  if (typeof window === "undefined" || !window.MonarchNative?.openExactAlarmSettings) {
    return;
  }
  try {
    window.MonarchNative.openExactAlarmSettings();
  } catch (err) {
    recordBridgeError("openExactAlarmSettings", err);
  }
}

export function notifyNativeAppBooted(): void {
  if (typeof window === "undefined" || !window.MonarchNative?.notifyAppBooted) {
    return;
  }
  try {
    window.MonarchNative.notifyAppBooted();
  } catch (err) {
    recordBridgeError("notifyAppBooted", err);
  }
}

export function reportNativeBootCrash(reason: string): void {
  if (typeof window === "undefined" || !window.MonarchNative?.reportBootCrash) {
    return;
  }
  try {
    window.MonarchNative.reportBootCrash(String(reason || "Unknown boot crash"));
  } catch (err) {
    recordBridgeError("reportBootCrash", err);
  }
}

export function checkNativeOtaUpdateWithNotify(manual = true): void {
  if (typeof window === "undefined" || !window.MonarchNative) {
    return;
  }
  try {
    if (typeof window.MonarchNative.checkOtaUpdateWithNotify === "function") {
      window.MonarchNative.checkOtaUpdateWithNotify(Boolean(manual));
      return;
    }
    if (typeof window.MonarchNative.checkOtaUpdate === "function") {
      window.MonarchNative.checkOtaUpdate();
    }
  } catch (err) {
    recordBridgeError("checkOtaUpdateWithNotify", err);
  }
}
