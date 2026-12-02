"use client";

import { useEffect } from "react";
import { useMonarchStore } from "@/lib/monarch-store";

/** Syncs the persisted System HUD theme onto <html data-monarch-theme="..."> */
export function ThemeController() {
  const activeThemeId = useMonarchStore((s) => s.activeThemeId ?? "monarch_cyan");

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.monarchTheme = activeThemeId;
  }, [activeThemeId]);

  return null;
}
