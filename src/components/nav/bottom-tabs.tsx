"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Home, Sparkles, Star, User } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { searchModeStore } from "@/lib/stores/search-mode";

// 4-hub mobile bottom navigation. The watching-history hub is no longer
// exposed here — it lives one tap inside the Home hub ("Home → Watch
// history"). Active state is purely URL-based.
const tabs = [
  { href: "/home", label: "home", icon: Home },
  { href: "/library", label: "discover", icon: Sparkles },
  { href: "/lists", label: "favorites", icon: Star },
  { href: "/me", label: "my", icon: User },
];

/**
 * Mobile bottom nav. When the global search bar is in its active state,
 * the entire tab strip fades out and yields the bottom footer to the
 * search bar (which renders the active tab as a left flank).
 */
export function BottomTabs() {
  const pathname = usePathname();
  const t = useTranslations("nav");
  const isSearchActive = useIsSearchActive();

  return (
    <nav
      data-bottom-tabs
      data-search-active={isSearchActive ? "true" : "false"}
      aria-hidden={isSearchActive}
      className={cn(
        "fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-background/95 backdrop-blur md:hidden",
        "transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0.0,1.0)]",
        isSearchActive
          ? "pointer-events-none -translate-y-3 opacity-0"
          : "translate-y-0 opacity-100"
      )}
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="grid grid-cols-4">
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

function useIsSearchActive(): boolean {
  return useSyncExternalStore(
    searchModeStore.subscribe,
    () => searchModeStore.getSnapshot().isActive,
    () => searchModeStore.getServerSnapshot().isActive
  );
}
