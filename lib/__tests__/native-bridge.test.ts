import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyNativeOtaUpdate,
  cancelNativeRestNotification,
  checkNativeOtaUpdate,
  getNativeAppInfo,
  isNativeApk,
  nativeHaptic,
  parseNativeAppInfo,
  scheduleNativeRestNotification,
  setNativeKeepScreenOn,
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
  });

  it("parses valid native app info JSON and falls back cleanly on malformed JSON", () => {
    expect(parseNativeAppInfo("")).toBeNull();
    expect(parseNativeAppInfo("{bad-json")).toBeNull();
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
          versionName: "3.0.0",
          versionCode: 300,
          activeOtaVersion: "3.0.0-abc1234",
          pendingOtaVersion: "3.0.0-def5678",
        })
      ),
      haptic: vi.fn(),
      keepScreenOn: vi.fn(),
      scheduleRestNotification: vi.fn(),
      cancelRestNotification: vi.fn(),
      checkOtaUpdate: vi.fn(),
      applyOtaUpdate: vi.fn(),
    };
    vi.stubGlobal("window", { MonarchNative: mockBridge });

    expect(isNativeApk()).toBe(true);
    expect(getNativeAppInfo()).toEqual({
      versionName: "3.0.0",
      versionCode: 300,
      activeOtaVersion: "3.0.0-abc1234",
      pendingOtaVersion: "3.0.0-def5678",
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
  });
});
