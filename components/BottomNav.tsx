"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { ScrollText, Shield, Skull, Swords } from "lucide-react";
import { getAvailableStatPoints, useMonarchStore } from "@/lib/monarch-store";
import { haptic } from "@/lib/sounds";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: Swords },
  { href: "/log", label: "Log", icon: ScrollText },
  { href: "/raids", label: "Raids", icon: Skull },
  { href: "/status", label: "Status", icon: Shield },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  const availablePts = useMonarchStore((s) =>
    s.hasHydrated ? getAvailableStatPoints(s) : 0
  );

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--surface-0)]/95 backdrop-blur-md overflow-x-hidden">
      <div className="flex items-center h-16 w-full max-w-lg mx-auto">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const isActive =
            href === "/" ? pathname === "/" : pathname?.startsWith(href);
          const showStatDot = href === "/status" && availablePts > 0;

          return (
            <Link
              key={href}
              href={href}
              onClick={() => haptic("tick")}
              className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-1 px-1 py-2 transition-colors duration-150 ${
                isActive
                  ? ""
                  : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
              }`}
              style={isActive ? { color: "var(--sys-accent)" } : undefined}
            >
              {isActive && (
                <motion.span
                  layoutId="monarch-nav-beam"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute top-0 inset-x-3 h-[2px] rounded-full"
                  style={{
                    backgroundColor: "var(--sys-accent)",
                    boxShadow: "0 0 10px rgba(var(--sys-rgb), 0.85)",
                  }}
                />
              )}
              <span className="relative inline-flex">
                <Icon size={19} strokeWidth={isActive ? 2.2 : 1.75} />
                {showStatDot && (
                  <span
                    aria-label={`${availablePts} unspent stat points`}
                    title={`${availablePts} unspent stat points`}
                    className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-mono font-bold leading-none flex items-center justify-center"
                    style={{
                      backgroundColor: "var(--sys-accent)",
                      color: "var(--sys-cta-fg, #04070f)",
                      boxShadow: "0 0 8px rgba(var(--sys-rgb), 0.75)",
                    }}
                  >
                    {availablePts > 9 ? "9+" : availablePts}
                  </span>
                )}
              </span>
              <span className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider truncate max-w-full">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
