"use client";

import { useEffect } from "react";
import { MotionConfig } from "framer-motion";
import type { SystemThemeId } from "@/lib/boss-engine";
import { useMonarchStore } from "@/lib/monarch-store";
import { setNativeSystemThemeColor } from "@/lib/native-bridge";

const THEME_SURFACE_0: Record<SystemThemeId, string> = {
  monarch_cyan: "#04070f",
  blood_igris: "#0a0408",
  shadow_violet: "#070411",
  white_flame: "#090805",
};

/** Syncs the persisted System HUD theme onto <html data-monarch-theme="..."> & FOWT cache. */
export function ThemeController() {
  const activeThemeId = useMonarchStore((s) => s.activeThemeId ?? "monarch_cyan");
  const hasHydrated = useMonarchStore((s) => s.hasHydrated);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const resolvedTheme: SystemThemeId =
      activeThemeId in THEME_SURFACE_0 ? activeThemeId : "monarch_cyan";
    const surface0Hex = THEME_SURFACE_0[resolvedTheme];

    document.documentElement.dataset.monarchTheme = resolvedTheme;

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", surface0Hex);
    }

    if (hasHydrated) {
      try {
        localStorage.setItem("monarch-theme-cache", resolvedTheme);
      } catch {
        // storage quota / privacy mode optional
      }
      setNativeSystemThemeColor(surface0Hex);
    }
  }, [activeThemeId, hasHydrated]);

  return null;
}

/** Client boundary for global Framer Motion reduced-motion respect. */
export function MonarchMotionShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
