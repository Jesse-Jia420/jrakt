"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { MediaKind } from "@/lib/media";
import { persistActiveTypeClient } from "@/lib/active-type-client";

export type TypeTabsActive = MediaKind | "all";

export interface TypeTabsProps {
  /** Path that sub-tabs link to, e.g. "/library", "/lists", "/history". */
  basePath: string;
  /** Currently-active type ("all" or one of the 6 media kinds). */
  active: TypeTabsActive;
  /** Optional extra className applied to the scrolling row. */
  className?: string;
  /**
   * Extra query params to carry over when switching types — e.g.
   * `{ filter: "complete" }` on `/completion` so the completion-status
   * filter survives the type switch. Values are appended after `type=`.
   * Empty/undefined values are dropped.
   */
  extraParams?: Record<string, string | undefined>;
  /**
   * Optional client-side change handler. When set, the tabs become
   * buttons (not anchors) so the parent can intercept the click — useful
   * for pages that want to drive state without a full navigation
   * round-trip (e.g. `/search`). When omitted, the tabs render as
   * `<Link>` elements pointing at `?type=<key>`, the original behavior.
   */
  onChange?: (next: TypeTabsActive) => void;
}

const ORDER: ReadonlyArray<MediaKind> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

/**
 * Horizontal, pill-style sub-tab strip used on hub pages.
 *
 * Renders "All" + one tab per `MediaKind`. Each tab is a server-renderable
 * anchor (`<Link>`); no client state. The base component is fully client-side
 * because it reads translations through `useTranslations`, but the rendered
 * <Link> elements are standard Next links so they behave like any server
 * navigation.
 */
export function TypeTabs({ basePath, active, className, extraParams, onChange }: TypeTabsProps) {
  const t = useTranslations("library.typeTabs");
  const tCommon = useTranslations("common");

  const items: { key: TypeTabsActive; label: string }[] = [
    { key: "all", label: t("all") },
    ...ORDER.map((k) => ({ key: k, label: tCommon(`kind.${k}`) })),
  ];

  const buildHref = (key: TypeTabsActive): string => {
    const params = new URLSearchParams();
    if (key !== "all") params.set("type", key);
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        if (v) params.set(k, v);
      }
    }
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  return (
    <nav
      aria-label={t("all")}
      className={cn(
        // Compact strip flush under the header. Hide the native scrollbar —
        // overflow still scrolls via touch/trackpad; a always-on thin bar
        // added ~8px of dead height under the pills.
        "flex min-w-0 gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {items.map(({ key, label }) => {
        const href = buildHref(key);
        const isActive = active === key;
        const tabClass = cn(
          "whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs uppercase tracking-wide transition-colors",
          isActive
            ? "bg-primary text-primary-foreground shadow-sm"
            : "border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
        );
        if (onChange) {
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                persistActiveTypeClient(key);
                onChange(key);
              }}
              aria-pressed={isActive}
              className={tabClass}
            >
              {label}
            </button>
          );
        }
        return (
          <Link
            key={key}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={tabClass}
            onClick={() => persistActiveTypeClient(key)}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Sticky strip used on hub pages (Home, Library, Lists, History,
 * Completion, Search). Keeps TypeTabs flush under the h-14 app header
 * with the same chrome everywhere — do not reimplement this wrapper
 * inline on individual pages.
 *
 * Implementation notes (the bar had a 1-px vertical jitter on scroll):
 *
 *   - `backdrop-blur` was the primary culprit. backdrop-filter forces a
 *     new compositor layer per scroll tick in some browsers (Safari /
 *     older Chrome), and that re-rasterization produces sub-pixel
 *     rounding errors that look like vertical shake. We drop it; the
 *     opaque `bg-background` + `border-b` reads as "card-like" anyway.
 *   - `bg-background/95` had an alpha channel that, combined with the
 *     parent's `overflow-x-clip`, was being rounded differently per
 *     frame. Solid `bg-background` removes the variable.
 *   - `transform: translateZ(0)` (rendered as the Tailwind `transform-gpu`
 *     utility) promotes the sticky element to its own compositor layer
 *     so the browser doesn't repaint it on every scroll frame.
 *   - `willChange: transform` is the explicit hint to keep that layer
 *     alive while the user is on a hub page. It's cheap; the bar is
 *     the only thing in the page that animates.
 */
export function TypeTabsBar(props: TypeTabsProps) {
  return (
    <div
      className="sticky top-14 z-30 -mx-4 border-b border-border/60 bg-background px-4 py-1.5 will-change-transform transform-gpu"
      style={{ transform: "translateZ(0)" }}
    >
      <TypeTabs {...props} />
    </div>
  );
}
