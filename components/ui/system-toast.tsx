"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { AnimatePresence, motion } from "framer-motion";
import { sanitizeToAsciiSystemText } from "@/lib/lore-voice";
import { haptic } from "@/lib/sounds";
import { cn } from "@/lib/utils";

/* --- Toast Store --- */

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  title: string;
  message?: string;
  variant: "info" | "warning" | "danger" | "success" | "quest" | "system" | "xp";
  duration?: number;
  action?: ToastAction;
  createdAt?: number;
}

interface ToastState {
  toasts: Toast[];
  add: (toast: Omit<Toast, "id" | "createdAt">) => void;
  remove: (id: string) => void;
}

const DEDUPE_WINDOW_MS = 1000;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  add: (toast) => {
    const now = Date.now();
    const cleanTitle = sanitizeToAsciiSystemText(toast.title);
    const cleanMsg = toast.message ? sanitizeToAsciiSystemText(toast.message) : undefined;

    set((s) => {
      const existingIdx = s.toasts.findIndex(
        (t) =>
          t.title === cleanTitle &&
          now - (t.createdAt ?? 0) <= DEDUPE_WINDOW_MS
      );
      if (existingIdx !== -1) {
        const updated = [...s.toasts];
        updated[existingIdx] = {
          ...updated[existingIdx],
          ...toast,
          title: cleanTitle,
          message: cleanMsg,
          createdAt: now,
        };
        return { toasts: updated };
      }

      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${now}_${Math.random().toString(36).slice(2, 6)}`;

      return {
        toasts: [
          ...s.toasts.slice(-1),
          {
            ...toast,
            id,
            title: cleanTitle,
            message: cleanMsg,
            createdAt: now,
          },
        ],
      };
    });
  },
  remove: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/* --- Variant Styles (Theme-Token Compliant) --- */

const accentColor = {
  info: "bg-[var(--sys-accent)]",
  system: "bg-[var(--sys-accent)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--danger)]",
  success: "bg-[var(--success)]",
  quest: "bg-[var(--omad-accent,var(--purple))]",
  xp: "bg-[var(--warning)]",
} as const;

const borderTone = {
  info: "border-[var(--border-accent)]",
  system: "border-[var(--border-accent)]",
  warning: "border-[var(--warning)]/50",
  danger: "border-[var(--danger)]/50",
  success: "border-[var(--success)]/45",
  quest: "border-[var(--omad-accent,var(--purple))]/45",
  xp: "border-[var(--warning)]/45",
} as const;

const badgeTone = {
  info: "text-[var(--sys-accent-text,var(--sys-accent))]",
  system: "text-[var(--sys-accent-text,var(--sys-accent))]",
  warning: "text-[var(--warning)]",
  danger: "text-[var(--danger-text)]",
  success: "text-[var(--success)]",
  quest: "text-[var(--omad-accent,var(--purple))]",
  xp: "text-[var(--warning)]",
} as const;

const badgeGlyph = {
  info: "::",
  system: "::",
  success: "OK",
  quest: "+",
  xp: "+",
  warning: "[!]",
  danger: "[!]",
} as const;

/* --- Single Toast --- */

function ToastItem({ toast }: { toast: Toast }) {
  const remove = useToastStore((s) => s.remove);
  const duration = toast.duration ?? (toast.action ? 3200 : 2400);
  const isAlert = toast.variant === "warning" || toast.variant === "danger";

  useEffect(() => {
    const timer = window.setTimeout(() => remove(toast.id), duration);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.createdAt, duration, remove]);

  return (
    <motion.div
      layout
      role={isAlert ? "alert" : "status"}
      aria-live={isAlert ? "assertive" : "polite"}
      initial={{ y: -44, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -36, opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "relative flex items-stretch overflow-hidden rounded-xl shadow-2xl hud-corners sys-panel-modal border min-h-[44px]",
        borderTone[toast.variant]
      )}
    >
      <div className={cn("w-1 shrink-0", accentColor[toast.variant])} />

      <button
        type="button"
        onClick={() => remove(toast.id)}
        aria-label={`Dismiss notification: ${toast.title}`}
        className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-left focus:outline-none"
      >
        <p className="font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5 min-w-0">
          <span className={cn("text-xs font-mono shrink-0", badgeTone[toast.variant])}>
            {badgeGlyph[toast.variant]}
          </span>
          <span className="truncate">{toast.title}</span>
        </p>
        {toast.message && (
          <p className="mt-0.5 text-xs text-[var(--text-secondary)] leading-snug">
            {toast.message}
          </p>
        )}
      </button>

      {toast.action && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            haptic("tick");
            toast.action!.onClick();
            remove(toast.id);
          }}
          className="shrink-0 min-w-[44px] min-h-[44px] px-3 border-l border-[var(--border-subtle)] bg-[var(--surface-2)]/70 hover:bg-[var(--surface-3)]/70 font-[family-name:var(--font-rajdhani)] text-xs font-bold uppercase tracking-wider text-[var(--sys-accent-text,var(--sys-accent))] transition-colors"
        >
          {toast.action.label}
        </button>
      )}
    </motion.div>
  );
}

/* --- Toast Container (mount once in layout) --- */

export function SystemToastContainer() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div className="fixed inset-x-0 top-[max(12px,env(safe-area-inset-top))] z-[90] flex flex-col items-center gap-2 px-3.5 pointer-events-none">
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto w-full max-w-[384px]">
            <ToastItem toast={t} />
          </div>
        ))}
      </AnimatePresence>
    </div>
  );
}
