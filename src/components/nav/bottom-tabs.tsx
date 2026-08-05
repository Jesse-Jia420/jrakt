"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Film, ListChecks, History, BarChart3, ImageIcon, ListPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

const tabs = [
  { href: "/movies", label: "movies", icon: Film },
  { href: "/watchlist", label: "watchlist", icon: ListChecks },
  { href: "/lists", label: "lists", icon: ListPlus },
  { href: "/history", label: "history", icon: History },
  { href: "/stats", label: "stats", icon: BarChart3 },
  { href: "/poster-wall", label: "posterWall", icon: ImageIcon },
];

export function BottomTabs() {
  const pathname = usePathname();
  const t = useTranslations("nav");
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-background/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="grid grid-cols-6">
        {tabs.map(({ href, label, icon: Icon }) => {
          // The bottom bar is capped at 6 columns, so we treat Discover as
          // part of the Movies tab visually — same content domain.
          const active =
            pathname === href ||
            pathname.startsWith(href + "/") ||
            (href === "/movies" && pathname.startsWith("/discover"));
          return (
            <li key={href}>
              <Link
                href={href}
                className={cn(
                  "flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium uppercase tracking-wide transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{t(label)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}