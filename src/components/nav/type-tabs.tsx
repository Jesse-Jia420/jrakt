import Link from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { MediaKind } from "@/lib/media";

export type TypeTabsActive = MediaKind | "all";

export interface TypeTabsProps {
  /** Path that sub-tabs link to, e.g. "/library", "/lists", "/history". */
  basePath: string;
  /** Currently-active type ("all" or one of the 6 media kinds). */
  active: TypeTabsActive;
  /** Optional extra className applied to the scrolling row. */
  className?: string;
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
export function TypeTabs({ basePath, active, className, onChange }: TypeTabsProps) {
  const t = useTranslations("library.typeTabs");
  const tCommon = useTranslations("common");

  const items: { key: TypeTabsActive; label: string }[] = [
    { key: "all", label: t("all") },
    ...ORDER.map((k) => ({ key: k, label: tCommon(`kind.${k}`) })),
  ];

  return (
    <nav
      aria-label={t("all")}
      className={cn(
        "-mx-1 flex gap-1 overflow-x-auto scrollbar-thin px-1 py-1",
        className
      )}
    >
      {items.map(({ key, label }) => {
        const href = key === "all" ? basePath : `${basePath}?type=${key}`;
        const isActive = active === key;
        const tabClass = cn(
          "whitespace-nowrap rounded-full px-3 py-1 text-xs uppercase tracking-wide transition-colors",
          isActive
            ? "bg-primary text-primary-foreground shadow-sm"
            : "border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
        );
        if (onChange) {
          return (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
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
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
