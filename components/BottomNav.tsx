"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { ScrollText, Shield, Skull, Swords } from "lucide-react";
import { useMonarchStore } from "@/lib/monarch-store";
import { haptic } from "@/lib/sounds";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: Swords },
  { href: "/log", label: "Log", icon: ScrollText },
  { href: "/raids", label: "Raids", icon: Skull },
  { href: "/status", label: "Status", icon: Shield },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const hasUnseenUnlock = useMonarchStore((s) =>
    s.hasHydrated ? Boolean(s.hasUnseenStatusUnlock) : false
  );
  const ariseCount = useMonarchStore((s) =>
    s.hasHydrated ? (s.ariseQueue?.length ?? 0) : 0
  );
  const markStatusViewed = useMonarchStore((s) => s.markStatusViewed);

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-subtle)] backdrop-blur-md overflow-x-hidden pb-[env(safe-area-inset-bottom)]"
      style={{ backgroundColor: "rgba(var(--sys-surface-0-rgb), 0.98)" }}
    >
      <div className="flex items-center min-h-[64px] w-full max-w-lg mx-auto">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const isActive =
            href === "/" ? pathname === "/" : Boolean(pathname?.startsWith(href));
          const showStatusBadge =
            href === "/status" && !isActive && (ariseCount > 0 || hasUnseenUnlock);
          const badgeLabel = ariseCount > 0 ? String(ariseCount) : "!";

          return (
            <Link
              key={href}
              href={href}
              onClick={() => {
                haptic("tick");
                if (href === "/status" && hasUnseenUnlock) {
                  markStatusViewed();
                }
              }}
              className={`relative flex-1 min-w-0 min-h-[44px] h-16 flex flex-col items-center justify-center gap-1 px-1 py-2 transition-colors duration-150 ${
                isActive
                  ? ""
                  : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
              }`}
              style={
                isActive
                  ? { color: "var(--sys-accent-text, var(--sys-accent))" }
                  : undefined
              }
            >
              {isActive &&
                (reducedMotion ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-3 h-[2px] rounded-full pointer-events-none"
                    style={{
                      backgroundColor: "var(--sys-accent)",
                    }}
                  />
                ) : (
                  <motion.span
                    layoutId="monarch-nav-beam"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute top-0 inset-x-3 h-[2px] rounded-full pointer-events-none"
                    style={{
                      backgroundColor: "var(--sys-accent)",
                      boxShadow: "0 0 10px rgba(var(--sys-rgb), 0.85)",
                    }}
                  />
                ))}
              <span className="relative inline-flex pointer-events-none">
                <Icon size={19} strokeWidth={isActive ? 2.2 : 1.75} />
                {showStatusBadge && (
                  <span
                    aria-label={
                      ariseCount > 0
                        ? `${ariseCount} pending shadow extraction`
                        : "New status or rank unlock"
                    }
                    className="pointer-events-none absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-mono font-bold leading-none flex items-center justify-center"
                    style={{
                      backgroundColor: "var(--sys-badge-bg)",
                      color: "var(--sys-cta-fg)",
                      boxShadow: "0 0 8px rgba(var(--sys-rgb), 0.65)",
                    }}
                  >
                    {badgeLabel}
                  </span>
                )}
              </span>
              <span className="pointer-events-none font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider truncate max-w-full">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
