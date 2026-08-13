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

/**
 * Icon chips next to serif text-2xl titles (~32px line box).
 * Match title color on hover (not muted → primary jump).
 */
const CHEVRON_CHIP =
  "inline-flex h-[1.35em] w-[1.35em] flex-none items-center justify-center rounded-full text-foreground/55 ring-1 ring-inset ring-border/80 transition-colors hover:bg-foreground/5 hover:text-foreground";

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
      <header className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={resolvedHref}
            aria-disabled={isPlaceholder}
            onClick={(e) => {
              if (isPlaceholder) e.preventDefault();
            }}
            className={cn(
              "group/title inline-flex max-w-full items-center gap-2 font-serif text-2xl leading-none text-foreground transition-colors",
              isPlaceholder ? "cursor-default" : "hover:text-primary"
            )}
            title={isPlaceholder ? undefined : `Open ${title}`}
          >
            <span className="truncate">{title}</span>
            {!isPlaceholder && (
              <span
                className={cn(
                  CHEVRON_CHIP,
                  "group-hover/title:text-primary group-hover/title:ring-primary/40"
                )}
                aria-hidden
              >
                <ChevronRight className="h-[0.7em] w-[0.7em]" />
              </span>
            )}
          </Link>
          {subtitle && (
            <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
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
              "h-[0.7em] w-[0.7em] transition-transform duration-200",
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
