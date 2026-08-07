"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * Top-level hub routes. Everything else is considered a "secondary" page
 * where a back button is appropriate. The /search page is also a tool
 * surface rather than a hub, but it owns its own focus UI, so the back
 * button is suppressed there.
 */
const TOP_LEVEL_HUBS = new Set(["/home", "/library", "/lists", "/me"]);

function isSecondaryPage(pathname: string | null): boolean {
  if (!pathname) return false;
  if (pathname === "/search" || pathname.startsWith("/search/")) return false;
  // If the pathname is exactly one of the hubs, it's NOT secondary.
  if (TOP_LEVEL_HUBS.has(pathname)) return false;
  // Anything else with a slash (i.e. a drilldown / settings / etc.) IS
  // secondary. This includes /movies/[id], /lists/[id], /people/[s]/[id],
  // /settings/jellyfin, /completion, etc.
  return pathname.includes("/");
}

/**
 * Unified back button for every secondary page. Mounted once in the
 * global layout so individual detail pages don't need to render their
 * own. Pinned to the bottom-left of the screen so it sits to the LEFT
 * of the global search bar (outside of it) when the search bar is in
 * its dock mode.
 *
 * Falls back to /home when there's no history to pop — most users
 * arrive at detail pages from one of the hub tabs, and `/home` is the
 * safest return target.
 */
export function GlobalBackButton() {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("common");
  const visible = isSecondaryPage(pathname);
  const onClick = React.useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/home");
    }
  }, [router]);

  if (!visible) return null;

  return (
    <button
      type="button"
      data-global-back
      onClick={onClick}
      aria-label={t("back")}
      title={t("back")}
      className={cn(
        // Anchor to bottom-left; the GlobalSearchBar shifts its
        // dock-mode width to accommodate this element on mobile.
        "fixed left-2 z-40 flex h-11 w-11 items-center justify-center",
        "rounded-full border border-border/60 bg-card/90 text-foreground",
        "shadow-md backdrop-blur transition-all",
        "hover:bg-card active:scale-95",
        "md:left-4 md:h-12 md:w-12",
        // Hide on /search (which owns its own focus UI).
        "bottom-[calc(env(safe-area-inset-bottom)+80px)] md:bottom-4"
      )}
    >
      <ArrowLeft className="h-5 w-5" />
    </button>
  );
}