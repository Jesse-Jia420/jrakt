"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { searchModeStore } from "@/lib/stores/search-mode";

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
 * of the global search bar (outside of it).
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

  // Publish visibility so the global search bar can reserve a left
  // gutter when we're present (and reclaim it when we're not).
  React.useEffect(() => {
    searchModeStore.setHasBackButton(visible);
    return () => searchModeStore.setHasBackButton(false);
  }, [visible]);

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
        // Anchor to bottom-left; sits in the SAME row as the search bar
        // (idle: floating pill above bottom tabs; active: docked into the
        // footer). The GlobalSearchBar shrinks and shifts right to leave
        // a gutter for this button.
        "fixed left-2 z-40 flex h-11 w-11 items-center justify-center",
        "rounded-2xl border border-border/60 bg-card/80 text-foreground",
        "shadow-md backdrop-blur transition-all",
        "hover:bg-card active:scale-95",
        "md:left-4 md:h-12 md:w-12",
        // Match the search bar's vertical position so the two look like
        // one docked row (search pill sits ~72px above safe-area).
        "bottom-[calc(env(safe-area-inset-bottom)+72px)] md:bottom-4"
      )}
    >
      <ArrowLeft className="h-5 w-5" />
    </button>
  );
}