"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

/* ── Toast Store ────────────────────────────────────── */

interface Toast {
  id: string;
  title: string;
  message?: string;
  variant: "info" | "warning" | "danger" | "success" | "quest";
  duration?: number;
}

interface ToastState {
  toasts: Toast[];
  add: (toast: Omit<Toast, "id">) => void;
  remove: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  add: (toast) => {
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { ...toast, id }] }));
  },
  remove: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/* ── Variant Styles ─────────────────────────────────── */

const accentColor = {
  info: "bg-[var(--sys-accent)]",
  warning: "bg-[#f59e0b]",
  danger: "bg-[#ef4444]",
  success: "bg-[#22c55e]",
  quest: "bg-[#8b5cf6]",
} as const;

const borderTone = {
  info: "border-[var(--border-accent)]",
  warning: "border-[#f59e0b]/45",
  danger: "border-[#ef4444]/45",
  success: "border-[#22c55e]/45",
  quest: "border-[#8b5cf6]/45",
} as const;

const badgeTone = {
  info: "text-[var(--sys-accent)]",
  warning: "text-[#fcd34d]",
  danger: "text-[#fca5a5]",
  success: "text-[#4ade80]",
  quest: "text-[#c4b5fd]",
} as const;

/* ── Single Toast ───────────────────────────────────── */

function ToastItem({ toast }: { toast: Toast }) {
  const remove = useToastStore((s) => s.remove);
  const duration = toast.duration ?? 2800;

  useEffect(() => {
    const timer = setTimeout(() => remove(toast.id), duration);
    return () => clearTimeout(timer);
  }, [toast.id, duration, remove]);

  return (
    <motion.div
      layout
      initial={{ y: -56, opacity: 0, scale: 0.96 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -48, opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "relative flex overflow-hidden rounded-xl shadow-2xl hud-corners",
        "bg-[#0e1322]/95 backdrop-blur-[16px] border",
        borderTone[toast.variant]
      )}
    >
      <div className={cn("w-1 shrink-0", accentColor[toast.variant])} />

      <div className="px-4 py-2.5 min-w-0">
        <p className="font-[family-name:var(--font-rajdhani)] text-sm font-bold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5">
          <span className={cn("text-xs", badgeTone[toast.variant])}>[!]</span>
          <span className="truncate">{toast.title}</span>
        </p>
        {toast.message && (
          <p className="mt-0.5 text-xs text-[var(--text-secondary)] leading-snug">
            {toast.message}
          </p>
        )}
      </div>
    </motion.div>
  );
}

/* ── Toast Container (mount once in layout) ─────────── */

export function SystemToastContainer() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div className="fixed inset-x-0 top-0 z-[90] flex flex-col items-center gap-2 p-4 pointer-events-none">
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto w-full max-w-sm">
            <ToastItem toast={t} />
          </div>
        ))}
      </AnimatePresence>
    </div>
  );
}
