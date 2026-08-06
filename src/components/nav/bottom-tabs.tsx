"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, LayoutGrid, History, ListPlus, User } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// 5-hub mobile bottom navigation. Active state is purely URL-based.
const tabs = [
  { href: "/home", label: "home", icon: Home },
  { href: "/library", label: "media", icon: LayoutGrid },
  { href: "/lists", label: "lists", icon: ListPlus },
  { href: "/history", label: "history", icon: History },
  { href: "/me", label: "my", icon: User },
];

export function BottomTabs() {
  const pathname = usePathname();
  const t = useTranslations("nav");
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-background/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="grid grid-cols-5">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href ||
            pathname.startsWith(href + "/");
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
