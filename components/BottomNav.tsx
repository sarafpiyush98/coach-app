"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { ScrollText, Shield, Skull, Swords } from "lucide-react";
import { haptic } from "@/lib/sounds";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: Swords },
  { href: "/log", label: "Log", icon: ScrollText },
  { href: "/raids", label: "Raids", icon: Skull },
  { href: "/status", label: "Status", icon: Shield },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--surface-0)]/95 backdrop-blur-md">
      <div className="flex justify-around items-center h-16 max-w-lg mx-auto">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const isActive =
            href === "/" ? pathname === "/" : pathname?.startsWith(href);

          return (
            <Link
              key={href}
              href={href}
              onClick={() => haptic("tick")}
              className={`relative flex flex-col items-center gap-1 px-4 sm:px-6 py-2 transition-colors duration-150 ${
                isActive
                  ? "text-[#93c5fd]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="monarch-nav-beam"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-[#3b6cf6] shadow-[0_0_10px_rgba(59,108,246,0.9)]"
                />
              )}
              <Icon size={19} strokeWidth={isActive ? 2.2 : 1.75} />
              <span className="font-[family-name:var(--font-rajdhani)] text-[11px] font-bold uppercase tracking-wider">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
