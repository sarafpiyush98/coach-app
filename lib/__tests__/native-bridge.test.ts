import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyNativeOtaUpdate,
  cancelNativeRestNotification,
  checkNativeOtaUpdate,
  getNativeAppInfo,
  getNativeHealthConnectStatus,
  isNativeApk,
  nativeHaptic,
  parseNativeAppInfo,
  parseNativeHealthConnectStatus,
  requestNativeHealthConnectPermissions,
  scheduleNativeRestNotification,
  setNativeKeepScreenOn,
  setNativeOpenModalCount,
  syncNativeHealthConnect,
  checkNativeOtaUpdateWithNotify,
  canScheduleNativeExactAlarms,
  openNativeExactAlarmSettings,
  notifyNativeAppBooted,
  reportNativeBootCrash,
  setNativeSystemThemeColor,
  getNativeBridgeErrors,
  resetNativeBridgeErrors,
  type MonarchNativeBridge,
} from "@/lib/native-bridge";

describe("native-bridge", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a safe no-op when window is undefined (SSR/Node)", () => {
    expect(isNativeApk()).toBe(false);
    expect(getNativeAppInfo()).toBeNull();
    expect(nativeHaptic("set")).toBe(false);
    expect(() => setNativeKeepScreenOn(true)).not.toThrow();
    expect(() => scheduleNativeRestNotification(90, "READY", "Next")).not.toThrow();
    expect(() => cancelNativeRestNotification()).not.toThrow();
    expect(() => checkNativeOtaUpdate()).not.toThrow();
    expect(() => applyNativeOtaUpdate()).not.toThrow();
    expect(() => setNativeOpenModalCount(2)).not.toThrow();
    expect(getNativeHealthConnectStatus()).toEqual({
      sdkStatus: "unavailable",
      available: false,
      allGranted: false,
      grantedCount: 0,
      requiredCount: 7,
    });
    expect(() => requestNativeHealthConnectPermissions()).not.toThrow();
    expect(() => syncNativeHealthConnect(14)).not.toThrow();
  });

  it("parses valid native app info JSON and falls back cleanly on malformed JSON", () => {
    expect(parseNativeAppInfo("")).toBeNull();
    expect(parseNativeAppInfo("{bad-json")).toBeNull();
    expect(parseNativeAppInfo("{}")).toEqual({
      versionName: "4.0.0",
      versionCode: 40000,
      activeOtaVersion: null,
      pendingOtaVersion: null,
    });
    expect(
      parseNativeAppInfo(
        JSON.stringify({
          versionName: "3.0.0",
          versionCode: 300,
          activeOtaVersion: "3.0.0-abc1234",
          pendingOtaVersion: null,
        })
      )
    ).toEqual({
      versionName: "3.0.0",
      versionCode: 300,
      activeOtaVersion: "3.0.0-abc1234",
      pendingOtaVersion: null,
    });
  });

  it("forwards bridge calls safely when window.MonarchNative is present", () => {
    const mockBridge: MonarchNativeBridge = {
      getAppInfo: vi.fn(() =>
        JSON.stringify({
          versionName: "3.6.0",
          versionCode: 30600,
          activeOtaVersion: "3.6.0-abc1234",
          pendingOtaVersion: "3.6.0-def5678",
        })
      ),
      haptic: vi.fn(),
      keepScreenOn: vi.fn(),
      scheduleRestNotification: vi.fn(),
      cancelRestNotification: vi.fn(),
      checkOtaUpdate: vi.fn(),
      applyOtaUpdate: vi.fn(),
      setOpenModalCount: vi.fn(),
      getHealthConnectStatus: vi.fn(() =>
        JSON.stringify({
          sdkStatus: "available",
          available: true,
          allGranted: false,
          grantedCount: 3,
          requiredCount: 7,
        })
      ),
      requestHealthConnectPermissions: vi.fn(),
      syncHealthConnect: vi.fn(),
      setAudioPrefs: vi.fn(),
      setSystemThemeColor: vi.fn(),
      canScheduleExactAlarms: vi.fn(() => true),
      openExactAlarmSettings: vi.fn(),
      notifyAppBooted: vi.fn(),
      reportBootCrash: vi.fn(),
      checkOtaUpdateWithNotify: vi.fn(),
    };
    vi.stubGlobal("window", { MonarchNative: mockBridge });
    resetNativeBridgeErrors();

    expect(isNativeApk()).toBe(true);
    expect(getNativeAppInfo()).toEqual({
      versionName: "3.6.0",
      versionCode: 30600,
      activeOtaVersion: "3.6.0-abc1234",
      pendingOtaVersion: "3.6.0-def5678",
    });
    expect(nativeHaptic("levelup")).toBe(true);
    expect(mockBridge.haptic).toHaveBeenCalledWith("levelup");

    setNativeKeepScreenOn(true);
    expect(mockBridge.keepScreenOn).toHaveBeenCalledWith(true);

    scheduleNativeRestNotification(0.2, "READY TO STRIKE", "Bench Press · Set 2");
    expect(mockBridge.scheduleRestNotification).toHaveBeenCalledWith(
      1,
      "READY TO STRIKE",
      "Bench Press · Set 2"
    );

    cancelNativeRestNotification();
    expect(mockBridge.cancelRestNotification).toHaveBeenCalledTimes(1);

    checkNativeOtaUpdate();
    expect(mockBridge.checkOtaUpdate).toHaveBeenCalledTimes(1);

    applyNativeOtaUpdate();
    expect(mockBridge.applyOtaUpdate).toHaveBeenCalledTimes(1);

    setNativeOpenModalCount(-3);
    setNativeOpenModalCount(2.4);
    expect(mockBridge.setOpenModalCount).toHaveBeenNthCalledWith(1, 0);
    expect(mockBridge.setOpenModalCount).toHaveBeenNthCalledWith(2, 2);

    expect(getNativeHealthConnectStatus()).toEqual({
      sdkStatus: "available",
      available: true,
      allGranted: false,
      grantedCount: 3,
      requiredCount: 7,
    });
    expect(parseNativeHealthConnectStatus("{bad")).toEqual({
      sdkStatus: "unavailable",
      available: false,
      allGranted: false,
      grantedCount: 0,
      requiredCount: 7,
    });
    expect(getNativeBridgeErrors()).toHaveLength(1);
    resetNativeBridgeErrors();

    requestNativeHealthConnectPermissions();
    expect(mockBridge.requestHealthConnectPermissions).toHaveBeenCalledTimes(1);

    syncNativeHealthConnect();
    syncNativeHealthConnect(99);
    expect(mockBridge.syncHealthConnect).toHaveBeenNthCalledWith(1, 14);
    expect(mockBridge.syncHealthConnect).toHaveBeenNthCalledWith(2, 30);

    setNativeSystemThemeColor("#05070b");
    expect(mockBridge.setSystemThemeColor).toHaveBeenCalledWith("#05070b");
    expect(canScheduleNativeExactAlarms()).toBe(true);
    openNativeExactAlarmSettings();
    notifyNativeAppBooted();
    reportNativeBootCrash("test error");
    checkNativeOtaUpdateWithNotify();
    expect(mockBridge.notifyAppBooted).toHaveBeenCalledTimes(1);
    expect(mockBridge.reportBootCrash).toHaveBeenCalledWith("test error");
    expect(mockBridge.checkOtaUpdateWithNotify).toHaveBeenCalledTimes(1);
    expect(getNativeBridgeErrors()).toEqual([]);
  });

  it("reports apk_update_required when pre-3.6 APK shell runs OTA bundle", () => {
    const olderApkBridge: MonarchNativeBridge = {
      getAppInfo: vi.fn(() =>
        JSON.stringify({ versionName: "3.5.2", versionCode: 30502 })
      ),
      haptic: vi.fn(),
      keepScreenOn: vi.fn(),
      scheduleRestNotification: vi.fn(),
      cancelRestNotification: vi.fn(),
      checkOtaUpdate: vi.fn(),
      applyOtaUpdate: vi.fn(),
    };
    vi.stubGlobal("window", { MonarchNative: olderApkBridge });

    expect(getNativeHealthConnectStatus()).toEqual({
      sdkStatus: "apk_update_required",
      available: false,
      allGranted: false,
      grantedCount: 0,
      requiredCount: 7,
    });
  });
});
