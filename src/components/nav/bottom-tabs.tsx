"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Film, Tv, ListChecks, History, ListPlus, BookText } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// The bottom bar is capped at 6 tabs for thumb reach. The five "type"
// tabs are the most-used entry points; anime/manga live in the desktop
// top nav. Poster wall stays on the desktop top nav + direct URLs —
// it's a desktop-friendly feature.
const tabs = [
  { href: "/movies", label: "movies", icon: Film },
  { href: "/shows", label: "tv", icon: Tv },
  { href: "/books", label: "books", icon: BookText },
  { href: "/watchlist", label: "watchlist", icon: ListChecks },
  { href: "/lists", label: "lists", icon: ListPlus },
  { href: "/history", label: "history", icon: History },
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