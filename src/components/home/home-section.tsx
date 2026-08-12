"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Collapsible section wrapper used by the Home hub.
 *
 * Two design rules from the T2 ask:
 *   1. The section title itself is a link. For sections that have a
 *      canonical "view all" page (History, Anticipated, Completion,
 *      Top 100, Stats) the link goes there; for the others (Continue,
 *      Recommended) the title still renders as a link, but it points
 *      at a placeholder ("#") — the click does nothing useful but
 *      the affordance stays consistent.
 *   2. The right-hand button used to say "View all →"; it now toggles
 *      the section's collapsed/expanded state via a ChevronDown icon
 *      that flips 180° when collapsed.
 *
 * Collapsing uses `max-height` + `overflow-hidden` so the cards slide
 * up cleanly without breaking layout in adjacent sections. Default
 * state is expanded. We don't transition the card hover/transform
 * animations themselves — those are preserved.
 */
export interface HomeSectionProps {
  title: string;
  /**
   * Where the title link navigates. When null / "#" the title is
   * still styled as a link but does not navigate (used for sections
   * without a canonical "view all" page like Continue / Recommended).
   */
  href?: string | null;
  /** Optional subtitle rendered under the title (e.g. "X items"). */
  subtitle?: string;
  /** Aria label for the collapse toggle. Defaults to "Collapse"/"Expand". */
  collapseLabel?: string;
  /** Force-expand on first render. Defaults to true. */
  defaultExpanded?: boolean;
  /** Extra className on the section root. */
  className?: string;
  children: React.ReactNode;
}

export function HomeSection({
  title,
  href,
  subtitle,
  collapseLabel,
  defaultExpanded = true,
  className,
  children,
}: HomeSectionProps) {
  const [expanded, setExpanded] = React.useState(defaultExpanded);
  const resolvedHref = href ?? "#";
  const isPlaceholder = !href || href === "#";

  return (
    <section className={cn("min-w-0", className)}>
      <header className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={resolvedHref}
            aria-disabled={isPlaceholder}
            onClick={(e) => {
              if (isPlaceholder) e.preventDefault();
            }}
            className={cn(
              "font-serif text-2xl transition-colors",
              isPlaceholder
                ? "cursor-default text-foreground"
                : "text-foreground hover:text-primary"
            )}
            title={isPlaceholder ? undefined : `Open ${title}`}
          >
            {title}
          </Link>
          {subtitle && (
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={
            collapseLabel ?? (expanded ? `Collapse ${title}` : `Expand ${title}`)
          }
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-full text-muted-foreground ring-1 ring-inset ring-border transition hover:bg-card hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronDown
            className={cn(
              "h-4 w-4 transition-transform duration-200",
              !expanded && "rotate-180"
            )}
          />
        </button>
      </header>
      <div
        className={cn(
          "grid transition-all duration-200 ease-out",
          expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
        // The hidden grid row + overflow-hidden pair is the standard
          // CSS-only collapsible trick — works without measuring DOM
          // heights, so the children render normally when expanded and
          // are clipped to 0px when collapsed. The opacity fade softens
          // the snap on collapse.
        style={{ overflow: "hidden" }}
        aria-hidden={!expanded}
      >
        <div className="min-h-0">{children}</div>
      </div>
    </section>
  );
}