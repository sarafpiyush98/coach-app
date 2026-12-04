"use client";

import { useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useMonarchStore } from "@/lib/monarch-store";
import { haptic, isMuted } from "@/lib/sounds";

function subscribeMute(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("monarch-mute-change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("monarch-mute-change", callback);
    window.removeEventListener("storage", callback);
  };
}

export function MuteToggle() {
  const mute = useSyncExternalStore(subscribeMute, isMuted, () => false);

  return (
    <button
      type="button"
      onClick={() => {
        const nextMuted = !mute;
        useMonarchStore.getState().setAudioPrefs({ audioMuted: nextMuted });
        haptic("tick");
      }}
      className="flex min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] transition-opacity hover:opacity-85 active:scale-95"
      aria-label={mute ? "Unmute system audio" : "Mute system audio"}
      aria-pressed={mute}
    >
      {mute ? (
        <VolumeX size={16} className="text-[var(--text-muted)]" />
      ) : (
        <Volume2 size={16} className="text-[var(--text-secondary)]" />
      )}
    </button>
  );
}
