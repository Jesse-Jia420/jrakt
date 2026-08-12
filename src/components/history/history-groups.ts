import type { FeedItem } from "@/lib/feed";

/**
 * Two-level grouping used by the /history page to power the year/month
 * sidebar and the right-side floating scrollnav.
 *
 * The shape is intentionally serializable (only Date + plain objects) so the
 * server component can precompute it and hand it off to the client island.
 */
export interface HistoryMonthGroup {
  /** Calendar month, 0-11 (matches `Date#getMonth`). */
  month: number;
  /** Anchor id used by both the sidebar and the scrollnav. */
  anchor: string;
  /** Feed rows that landed in this (year, month). Already sorted desc by `at`. */
  items: FeedItem[];
  /** Total number of items in this month — used for the count pill in the sidebar. */
  count: number;
}

export interface HistoryYearGroup {
  year: number;
  /** Anchor id for the year header. */
  anchor: string;
  /** Months inside this year, descending (newest first). */
  months: HistoryMonthGroup[];
  /** Total number of items in this year. */
  count: number;
}

/** Default keys for the i18n strings that the sidebar + scrollnav use. */
export const HISTORY_SIDEBAR_I18N_KEYS = {
  sidebarTitle: "sidebarTitle",
  collapseYear: "collapseYear",
  expandYear: "expandYear",
  collapseMonth: "collapseMonth",
  expandMonth: "expandMonth",
  jumpTo: "jumpTo",
  monthsShort: [
    "months.jan",
    "months.feb",
    "months.mar",
    "months.apr",
    "months.may",
    "months.jun",
    "months.jul",
    "months.aug",
    "months.sep",
    "months.oct",
    "months.nov",
    "months.dec",
  ],
} as const;
