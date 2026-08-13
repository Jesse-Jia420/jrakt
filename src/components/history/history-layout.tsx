"use client";

import { useCallback, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Hash } from "lucide-react";
import { FeedRow } from "@/components/feed/feed-row";
import { Button } from "@/components/ui/button";
import { dateLocale, type Locale } from "@/i18n/config";
import { localDateKey, parseLocalDateKey } from "@/lib/utils";
import type { FeedItem } from "@/lib/feed";
import {
  type HistoryMonthGroup,
  type HistoryYearGroup,
} from "./history-groups";

export interface HistoryLayoutProps {
  groups: HistoryYearGroup[];
  locale: Locale;
  /** i18n strings, pre-resolved by the server component (so the client bundle stays thin). */
  labels: HistoryLabels;
  /** Row → ratings map, pre-resolved by the server component. */
  ratingsByMediaItem: Record<
    string,
    {
      tmdbRating: number | null;
      imdbRating: string | null;
      rottenTomatoes: string | null;
      personalScore?: number | null;
    }
  >;
  /**
   * Slot for per-row delete actions. We pass the rendered React nodes
   * (already shaped by the server component) so the client island doesn't
   * need to import the server actions.
   */
  actionsByItemId: Record<string, React.ReactNode>;
  /** Pre-resolved feed-kind strings: kind → "Watched S2E5" etc. */
  kindLabels: Record<string, string>;
  /** Pre-resolved common-kind strings: "movie" → "Movie" / "电影". */
  typeLabels: Record<string, string>;
  /** Server-side "empty" string for the no-history view. */
  emptyText: string;
}

/**
 * i18n strings for the sidebar. Format patterns use `{year}` / `{month}`
 * placeholders — kept as plain strings (not functions) so the server
 * component can pass them across the RSC → client boundary without
 * triggering a 500 (functions are not serializable props).
 */
export interface HistoryLabels {
  sidebarTitle: string;
  /** e.g. "Collapse {year}" */
  collapseYear: string;
  /** e.g. "Expand {year}" */
  expandYear: string;
  /** e.g. "Collapse {year}/{month}" — month is 1–12 */
  collapseMonth: string;
  /** e.g. "Expand {year}/{month}" — month is 1–12 */
  expandMonth: string;
  jumpTo: string;
}

function applyLabel(
  template: string,
  vars: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`
  );
}

const SCROLL_OFFSET_PX = 80;

function scrollToAnchor(anchor: string) {
  if (typeof window === "undefined") return;
  const el = document.getElementById(anchor);
  if (!el) return;
  const top =
    el.getBoundingClientRect().top + window.scrollY - SCROLL_OFFSET_PX;
  window.scrollTo({ top, behavior: "smooth" });
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function HistoryLayout({
  groups,
  locale,
  labels,
  ratingsByMediaItem,
  actionsByItemId,
  kindLabels,
  typeLabels,
  emptyText,
}: HistoryLayoutProps) {
  const tKind = useCallback(
    (key: string) => kindLabels[key] ?? key,
    [kindLabels],
  );
  const tType = useCallback(
    (key: string) => typeLabels[key] ?? key,
    [typeLabels],
  );
  // Default: everything expanded. We only store *collapsed* keys so the
  // initial render is "all visible" without us having to enumerate every
  // group on mount.
  const [collapsedYears, setCollapsedYears] = useState<Set<string>>(
    () => new Set(),
  );
  const [collapsedMonths, setCollapsedMonths] = useState<Set<string>>(
    () => new Set(),
  );

  const toggleYear = useCallback((year: number) => {
    const k = String(year);
    setCollapsedYears((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }, []);

  const toggleMonth = useCallback((year: number, month: number) => {
    const k = monthKey(year, month);
    setCollapsedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }, []);

  const onAnchorClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, anchor: string) => {
      e.preventDefault();
      scrollToAnchor(anchor);
    },
    [],
  );

  const monthFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(dateLocale(locale), { month: "short" }),
    [locale],
  );

  const dayFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(dateLocale(locale), {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    [locale],
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)_140px]">
      {/* Left sidebar — year/month tree with collapse toggles. */}
      <aside
        aria-label={labels.sidebarTitle}
        className="hidden lg:block lg:sticky lg:top-20 lg:self-start"
      >
        <div className="rounded-lg border border-border bg-card/50 p-3">
          <h2 className="mb-2 px-1 font-serif text-sm uppercase tracking-wide text-muted-foreground">
            {labels.sidebarTitle}
          </h2>
          <ul className="space-y-1 text-sm">
            {groups.map((yearGroup) => {
              const yearCollapsed = collapsedYears.has(String(yearGroup.year));
              return (
                <li key={yearGroup.anchor}>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      onClick={() => toggleYear(yearGroup.year)}
                      aria-label={
                        yearCollapsed
                          ? applyLabel(labels.expandYear, {
                              year: yearGroup.year,
                            })
                          : applyLabel(labels.collapseYear, {
                              year: yearGroup.year,
                            })
                      }
                      aria-expanded={!yearCollapsed}
                    >
                      {yearCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </Button>
                    <a
                      href={`#${yearGroup.anchor}`}
                      onClick={(e) => onAnchorClick(e, yearGroup.anchor)}
                      className="flex flex-1 items-center justify-between rounded px-2 py-1 font-medium hover:bg-muted/60"
                    >
                      <span>{yearGroup.year}</span>
                      <span className="text-xs text-muted-foreground">
                        {yearGroup.count}
                      </span>
                    </a>
                  </div>
                  {!yearCollapsed && (
                    <ul className="ml-7 mt-0.5 space-y-0.5 border-l border-border pl-2">
                      {yearGroup.months.map((monthGroup) => {
                        const mKey = monthKey(
                          yearGroup.year,
                          monthGroup.month,
                        );
                        const monthCollapsed = collapsedMonths.has(mKey);
                        const monthDate = new Date(
                          yearGroup.year,
                          monthGroup.month,
                          1,
                        );
                        const monthLabel = monthFormatter.format(monthDate);
                        return (
                          <li key={monthGroup.anchor}>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-5 w-5"
                                onClick={() =>
                                  toggleMonth(
                                    yearGroup.year,
                                    monthGroup.month,
                                  )
                                }
                                aria-label={
                                  monthCollapsed
                                    ? applyLabel(labels.expandMonth, {
                                        year: yearGroup.year,
                                        month: monthGroup.month + 1,
                                      })
                                    : applyLabel(labels.collapseMonth, {
                                        year: yearGroup.year,
                                        month: monthGroup.month + 1,
                                      })
                                }
                                aria-expanded={!monthCollapsed}
                              >
                                {monthCollapsed ? (
                                  <ChevronRight className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </Button>
                              <a
                                href={`#${monthGroup.anchor}`}
                                onClick={(e) =>
                                  onAnchorClick(e, monthGroup.anchor)
                                }
                                className="flex flex-1 items-center justify-between rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                              >
                                <span>{monthLabel}</span>
                                <span className="text-[10px] tabular-nums opacity-70">
                                  {monthGroup.count}
                                </span>
                              </a>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </aside>

      {/* Center — the actual feed timeline. */}
      <div className="min-w-0 space-y-8">
        {groups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {emptyText}
          </div>
        ) : (
          groups.map((yearGroup) => {
            if (collapsedYears.has(String(yearGroup.year))) {
              // Year collapsed — render only the anchor target so the
              // floating scrollnav still works.
              return (
                <section
                  key={yearGroup.anchor}
                  id={yearGroup.anchor}
                  aria-label={String(yearGroup.year)}
                  className="scroll-mt-20"
                />
              );
            }
            return (
              <section
                key={yearGroup.anchor}
                id={yearGroup.anchor}
                aria-label={String(yearGroup.year)}
                className="space-y-6 scroll-mt-20"
              >
                <h2 className="font-serif text-2xl">{yearGroup.year}</h2>
                {yearGroup.months.map((monthGroup) => {
                  const mKey = monthKey(
                    yearGroup.year,
                    monthGroup.month,
                  );
                  const monthCollapsed = collapsedMonths.has(mKey);
                  if (monthCollapsed) {
                    return (
                      <div
                        key={monthGroup.anchor}
                        id={monthGroup.anchor}
                        className="scroll-mt-20"
                        aria-label={String(monthGroup.month)}
                      />
                    );
                  }
                  return (
                    <div
                      key={monthGroup.anchor}
                      id={monthGroup.anchor}
                      className="space-y-3 scroll-mt-20"
                    >
                      {monthGroup.items.length > 0 && (
                        <h3 className="font-serif text-sm uppercase tracking-wide text-muted-foreground">
                          {monthFormatter.format(
                            new Date(
                              yearGroup.year,
                              monthGroup.month,
                              1,
                            ),
                          )}
                        </h3>
                      )}
                      <ul className="space-y-2">
                        {renderRows(
                          monthGroup.items,
                          dayFormatter,
                          locale,
                          ratingsByMediaItem,
                          actionsByItemId,
                          tKind,
                          tType,
                        )}
                      </ul>
                    </div>
                  );
                })}
              </section>
            );
          })
        )}
      </div>

      {/* Right floating scrollnav — only desktop, anchors to year headers. */}
      <nav
        aria-label={labels.jumpTo}
        className="hidden lg:block"
      >
        <div className="sticky top-20">
          <ul className="space-y-1 text-xs">
            {groups.map((yearGroup) => (
              <li key={`scrollnav-${yearGroup.anchor}`}>
                <a
                  href={`#${yearGroup.anchor}`}
                  onClick={(e) => onAnchorClick(e, yearGroup.anchor)}
                  className="flex items-center gap-1.5 rounded px-2 py-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                >
                  <Hash className="h-3 w-3" />
                  <span className="tabular-nums">{yearGroup.year}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </div>
  );
}

function renderRows(
  items: FeedItem[],
  dayFormatter: Intl.DateTimeFormat,
  locale: Locale,
  ratingsByMediaItem: HistoryLayoutProps["ratingsByMediaItem"],
  actionsByItemId: HistoryLayoutProps["actionsByItemId"],
  tKind: (key: string) => string,
  tType: (key: string) => string,
): React.ReactNode[] {
  // Group by day key so we get the same "Wednesday, Aug 13, 2026" headers
  // the original page used, without us having to roundtrip to the server.
  const byDay = new Map<string, FeedItem[]>();
  for (const item of items) {
    const k = localDateKey(item.at);
    let bucket = byDay.get(k);
    if (!bucket) {
      bucket = [];
      byDay.set(k, bucket);
    }
    bucket.push(item);
  }
  const dayKeys = Array.from(byDay.keys()).sort((a, b) => b.localeCompare(a));
  const out: React.ReactNode[] = [];
  for (const dk of dayKeys) {
    const date = parseLocalDateKey(dk);
    out.push(
      <li
        key={`day-${dk}`}
        className="mb-1 font-serif text-sm text-muted-foreground"
      >
        {dayFormatter.format(date)}
      </li>,
    );
    const rows = byDay.get(dk)!;
    rows.forEach((item) => {
      const ratings = ratingsByMediaItem[item.mediaItemId];
      out.push(
        <FeedRow
          key={item.id}
          item={item}
          locale={locale === "zh" ? "zh" : "en"}
          tKind={tKind}
          tType={tType}
          actions={actionsByItemId[item.id] ?? null}
          ratings={ratings}
        />,
      );
    });
  }
  return out;
}
