"use client";

import * as React from "react";
import {
  Search,
  X,
  Home,
  User,
  Sparkles,
  Star,
  type LucideIcon,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { searchModeStore } from "@/lib/stores/search-mode";

/**
 * Bottom-anchored search launcher.
 *
 * Two visual states:
 *   1. **Idle** — a floating pill just above the bottom tabs (mobile) or
 *      bottom-right (desktop). Clicking it activates the search mode.
 *   2. **Active** — the bar slides down into the bottom footer. The
 *      bottom tabs fade out and the search bar takes over the strip,
 *      showing the previously-active tab button on the left flank and a
 *      close (X) button on the right flank. Tapping the X deactivates
 *      the mode.
 *
 * The "active" state is owned by `searchModeStore` so the bottom-tabs
 * component can subscribe to the same flag and hide its content.
 *
 * Hidden on `/search` itself so the dedicated page owns the focus surface.
 * Shown on `/me` (the personal hub) — the search bar is a global
 * affordance, not a page-specific one.
 */
export function GlobalSearchBar() {
  const t = useTranslations("search");
  const tCommon = useTranslations("common");
  const pathname = usePathname();
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [q, setQ] = React.useState("");
  const isActive = useIsSearchActive();
  const hasBackButton = useHasBackButton();

  // Pick the tab that should stay visible on the left flank of the
  // bottom tabs when the search bar is active. We anchor the highlighted
  // left-button to the most specific top-level pathname.
  const previousTabHref = React.useMemo(() => topLevelHref(pathname), [pathname]);
  React.useEffect(() => {
    searchModeStore.setPreviousTab(previousTabHref);
  }, [previousTabHref]);

  // IMPORTANT: every hook must be called above the early return below.
  // The search bar is hidden on /search itself, but its hook count must
  // remain identical across renders — otherwise navigating here from a
  // click on /home or /me will trip React #300.
  const activate = React.useCallback(() => {
    // Optimistically flip the dock-mode flag so the bottom tabs fade out
    // while the navigation kicks in.
    searchModeStore.activate(previousTabHref);
    // Always take the user to the dedicated /search page when they tap
    // the search bar. The dedicated page owns its own auto-focusing
    // search input, so we don't have to keep this one focused after
    // unmounting.
    const isSearchPage = pathname === "/search" || pathname?.startsWith("/search/");
    if (!isSearchPage) {
      router.push("/search");
    }
  }, [pathname, previousTabHref, router]);

  const deactivate = React.useCallback(() => {
    searchModeStore.deactivate();
    inputRef.current?.blur();
  }, []);

  const open = React.useCallback((search: string) => {
    const trimmed = search.trim();
    router.push(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
    // Bar is consumed by /search; deactivate so the bottom tabs reset.
    searchModeStore.deactivate();
    inputRef.current?.blur();
  }, [router]);

  const onSearchPage = pathname === "/search" || pathname?.startsWith("/search/");
  if (onSearchPage) return null;

  return (
    <div
      data-search-bar
      data-active={isActive ? "true" : "false"}
      data-prev-tab={previousTabHref}
      data-has-back={hasBackButton ? "true" : "false"}
      className={cn(
        "fixed left-0 right-0 z-50 transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0.0,1.0)]",
        // Mobile idle: float above the bottom tabs. When the global back
        // button is rendered (secondary page), reserve a left gutter so
        // they sit side-by-side without overlapping.
        !isActive &&
          cn(
            "bottom-[calc(env(safe-area-inset-bottom)+72px)] pr-2 md:hidden",
            hasBackButton ? "pl-[3.75rem]" : "pl-2"
          ),
        // Mobile active: dock into the bottom footer, with the same
        // conditional left gutter for the global back button.
        isActive &&
          cn(
            "bottom-[env(safe-area-inset-bottom)] pr-2 md:bottom-4 md:pl-0 md:pr-2",
            hasBackButton ? "pl-[3.75rem]" : "pl-2"
          ),
        // Desktop: floating bottom-right when idle, centered wider pill when active.
        !isActive && "md:left-auto md:right-4 md:bottom-4 md:w-[28rem] md:px-0",
        isActive && "md:left-1/2 md:right-auto md:w-[36rem] md:-translate-x-1/2"
      )}
      style={{ transformOrigin: "bottom center" }}
    >
      <div
        className={cn(
          "border border-border/60 bg-card/80 backdrop-blur-xl shadow-lg",
          "transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0.0,1.0)]",
          isActive
            ? "rounded-2xl border-border bg-card/95 ring-1 ring-primary/10"
            : "rounded-2xl"
        )}
      >
        <div className="flex h-11 items-center gap-2 px-3 md:h-12">
          {isActive ? (
            <ActiveTabFlank href={previousTabHref} />
          ) : (
            <Search className="h-4 w-4 flex-none text-muted-foreground" />
          )}
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={activate}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                open(q);
              } else if (e.key === "Escape") {
                deactivate();
              }
            }}
            onClick={() => {
              if (!isActive) activate();
            }}
            placeholder={t("placeholder")}
            aria-label={t("placeholder")}
            className="min-w-0 flex-1 cursor-pointer bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
          />
          {isActive ? (
            <button
              type="button"
              onClick={deactivate}
              aria-label={tCommon("close")}
              className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Left flank of the search bar when active — an icon button that
 * navigates back to whatever tab the user was on before activating
 * search. Clicking it deactivates search mode and routes to the
 * captured `previousTabHref`.
 */
function ActiveTabFlank({ href }: { href: string }) {
  const t = useTranslations("nav");
  const deactivate = useSearchDeactivate();
  const { Icon, label } = React.useMemo(() => tabFor(href), [href]);
  return (
    <button
      type="button"
      onClick={() => {
        deactivate();
        // Defer navigation one tick so the dock collapses first —
        // otherwise the snap-out animation races the route change.
        setTimeout(() => {
          window.location.assign(href);
        }, 120);
      }}
      aria-label={t("backTo", { tab: t(label) })}
      title={t(label)}
      className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-primary transition-colors hover:bg-muted"
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

function tabFor(href: string): { Icon: LucideIcon; label: string } {
  switch (href) {
    case "/library":
      return { Icon: Sparkles, label: "discover" };
    case "/lists":
      return { Icon: Star, label: "favorites" };
    case "/me":
      return { Icon: User, label: "my" };
    case "/home":
    default:
      return { Icon: Home, label: "home" };
  }
}

/**
 * Maps the current pathname to one of the top-level hub tabs so the
 * bottom-tabs "memory" stays consistent with the active link. /history
 * is intentionally NOT in the list — it's accessible via Home →
 * Watch history, not as a top-level tab.
 */
function topLevelHref(pathname: string | null): string {
  if (!pathname) return "/home";
  const hubs = ["/home", "/library", "/lists", "/me"];
  for (const h of hubs) {
    if (pathname === h || pathname.startsWith(h + "/")) return h;
  }
  return "/home";
}

/**
 * `useSyncExternalStore` hook around the search-mode store.
 * Returns the boolean active flag; updates trigger re-renders in both
 * the floating bar and the bottom-tabs component.
 */
function useIsSearchActive(): boolean {
  return React.useSyncExternalStore(
    searchModeStore.subscribe,
    () => searchModeStore.getSnapshot().isActive,
    () => searchModeStore.getServerSnapshot().isActive
  );
}

/**
 * Returns whether the global back button is currently visible. The
 * search bar uses this to reserve a left gutter so the dock row
 * doesn't overlap when navigating on a secondary page.
 */
function useHasBackButton(): boolean {
  return React.useSyncExternalStore(
    searchModeStore.subscribe,
    () => searchModeStore.getSnapshot().hasBackButton,
    () => searchModeStore.getServerSnapshot().hasBackButton
  );
}

/**
 * Returns the deactivate() function from the store without subscribing
 * the calling component to re-renders. Useful for one-shot event
 * handlers that don't need to react to subsequent state changes.
 */
function useSearchDeactivate(): () => void {
  return React.useCallback(() => {
    searchModeStore.deactivate();
  }, []);
}
