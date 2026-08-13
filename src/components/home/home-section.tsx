"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Collapsible section wrapper used by the Home hub.
 *
 * Title links to a "view all" page when `href` is set. Clickable titles
 * show a right chevron in the same circular chip style as the collapse
 * toggle (direction differs only). Collapse uses grid-rows so expanded
 * horizontal scroll rows are not clipped.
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

const CHEVRON_CHIP =
  "inline-flex h-8 w-8 flex-none items-center justify-center rounded-full text-muted-foreground ring-1 ring-inset ring-border transition hover:bg-card hover:text-foreground";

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
              "inline-flex max-w-full items-center gap-2 font-serif text-2xl transition-colors",
              isPlaceholder
                ? "cursor-default text-foreground"
                : "text-foreground hover:text-primary"
            )}
            title={isPlaceholder ? undefined : `Open ${title}`}
          >
            <span className="truncate">{title}</span>
            {!isPlaceholder && (
              <span className={CHEVRON_CHIP} aria-hidden>
                <ChevronRight className="h-4 w-4" />
              </span>
            )}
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
          className={cn(
            CHEVRON_CHIP,
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          )}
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
          // min-w-0 w-full: the default grid column is max-content, which
          // lets horizontal poster rows grow to their content width and
          // kills overflow-x-auto (nothing overflows → can't scroll).
          "grid min-w-0 w-full transition-all duration-200 ease-out",
          expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
          // Only clip when collapsed. When expanded, keep overflow visible
          // on the Y axis but still constrain width via min-w-0.
          !expanded && "overflow-hidden"
        )}
        aria-hidden={!expanded}
      >
        <div className="min-h-0 min-w-0 w-full">{children}</div>
      </div>
    </section>
  );
}
