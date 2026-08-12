import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Source-aware rating pills.
 *
 * Each badge is a small rounded pill that pairs a colored source label
 * (TMDB blue / IMDb gold / RT red / Douban green) with the numeric
 * score. They're used in three places:
 *
 *   - PosterCard / TrendingCard — bottom-of-card pill row, "sm" size.
 *   - RatingPills — the detail-page community-score row, "md" size.
 *
 * Why distinct per-source colors:
 *   The card row historically rendered all three as near-identical
 *   mono-font number chips, which made them visually interchangeable
 *   with the user's personal Star score (Top 100 row). Coloring the
 *   source label fixes that — TMDB/IMDb/RT/豆瓣 each get their own
 *   hue, and Personal uses a golden Star icon that's clearly different
 *   from the label-only network badges.
 *
 * Pass `value` as either a number (formatted with `.toFixed(1)`) or a
 * pre-formatted string (e.g. "92%" from OMDB Rotten Tomatoes).
 */

type BadgeSize = "sm" | "md";

const SIZE_CLASS: Record<BadgeSize, string> = {
  // Card-row pill: ~16 px tall, 10 px text.
  sm: "px-1.5 py-0.5 text-[10px]",
  // Detail-page pill: ~24 px tall, 12 px text — matches the
  // pre-existing RatingPills sizing on /movies/[id] and /shows/[id].
  md: "px-3 py-1 text-xs",
};

interface BadgeProps {
  /** Numeric score, formatted to one decimal. Ignored when `value` is set. */
  score?: number | null;
  /** Pre-formatted value (e.g. "92%"). Wins over `score` when both are set. */
  value?: string | null;
  size?: BadgeSize;
  className?: string;
  /** Tooltip / aria-label override (otherwise we use the source name). */
  title?: string;
}

function formatScore(score: number): string {
  return score.toFixed(1);
}

function PillShell({
  label,
  body,
  bg,
  ring,
  text,
  valueText,
  size,
  className,
  title,
}: {
  label: string;
  body: React.ReactNode;
  bg: string;
  ring: string;
  text: string;
  valueText: string;
  size: BadgeSize;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title ?? label}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full ring-1 ring-inset font-medium",
        bg,
        ring,
        SIZE_CLASS[size],
        className
      )}
    >
      <span
        className={cn(
          "font-semibold uppercase tracking-widest",
          size === "sm" ? "text-[9px]" : "text-[10px]",
          text
        )}
      >
        {label}
      </span>
      <span className={cn("font-mono", text)}>{body}</span>
      {valueText}
    </span>
  );
}

/** TMDB community score (0–10). Blue label. */
export function TmdbBadge({ score, value, size = "sm", className, title }: BadgeProps) {
  const display = value ?? (score != null ? formatScore(score) : null);
  if (display == null) return null;
  return (
    <PillShell
      label="TMDB"
      body={display}
      bg="bg-sky-500/15 dark:bg-sky-400/15"
      ring="ring-sky-500/30 dark:ring-sky-400/30"
      text="text-sky-700 dark:text-sky-300"
      valueText=""
      size={size}
      className={className}
      title={title}
    />
  );
}

/** IMDb community score (e.g. "8.8"). Gold/amber label. */
export function ImdbBadge({ value, score, size = "sm", className, title }: BadgeProps) {
  const display = value ?? (score != null ? formatScore(score) : null);
  if (!display) return null;
  return (
    <PillShell
      label="IMDb"
      body={display}
      bg="bg-amber-500/15 dark:bg-amber-400/15"
      ring="ring-amber-500/30 dark:ring-amber-400/30"
      text="text-amber-700 dark:text-amber-300"
      valueText=""
      size={size}
      className={className}
      title={title ?? "IMDb"}
    />
  );
}

/** Rotten Tomatoes score (e.g. "92%"). Red label. */
export function RottenTomatoesBadge({ value, score, size = "sm", className, title }: BadgeProps) {
  const display = value ?? (score != null ? formatScore(score) : null);
  if (!display) return null;
  return (
    <PillShell
      label="RT"
      body={display}
      bg="bg-red-500/15 dark:bg-red-400/15"
      ring="ring-red-500/30 dark:ring-red-400/30"
      text="text-red-700 dark:text-red-300"
      valueText=""
      size={size}
      className={className}
      title={title ?? "Rotten Tomatoes"}
    />
  );
}

/**
 * 豆瓣 (Douban). Always shown as a search-by-title link rather than a
 * score, because Douban's anti-scraping posture makes a live rating
 * fetch unreliable — see RatingPills for the original rationale.
 */
export function DoubanBadge({
  title,
  href,
  size = "md",
  className,
  label = "豆瓣",
}: {
  title: string;
  href: string;
  size?: BadgeSize;
  className?: string;
  label?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full ring-1 ring-inset font-medium transition",
        "bg-green-500/15 dark:bg-green-400/15",
        "ring-green-500/30 dark:ring-green-400/30",
        "text-green-700 dark:text-green-300",
        "hover:bg-green-500/25 dark:hover:bg-green-400/25",
        SIZE_CLASS[size],
        className
      )}
      title={`Open 豆瓣 search for "${title}"`}
    >
      <span
        className={cn(
          "font-semibold uppercase tracking-widest",
          size === "sm" ? "text-[9px]" : "text-[10px]"
        )}
      >
        {label}
      </span>
      {size === "md" ? (
        <span className="text-green-700/70 dark:text-green-400/70">search →</span>
      ) : (
        <span className="text-green-700/70 dark:text-green-400/70">→</span>
      )}
    </a>
  );
}

/**
 * Personal (user) rating pill — distinct from the network pills by
 * using a filled golden Star icon plus the user's 0–10 score. Used
 * by the Home Top-100 row, which shows the user's score as the
 * primary rating value (the underlying `rating` field on
 * `PosterCardData`).
 *
 * i18n note: the tooltip defaults to "My rating" / "我的评分" but
 * callers should pass an explicit `tooltip` so we localize via the
 * next-intl dict instead of hard-coding English/Chinese.
 */
export function PersonalRatingBadge({
  score,
  size = "sm",
  className,
  tooltip,
}: {
  score: number;
  size?: BadgeSize;
  className?: string;
  tooltip?: string;
}) {
  return (
    <span
      title={tooltip ?? "My rating"}
      className={cn(
        "inline-flex items-center gap-1 rounded-full ring-1 ring-inset font-medium",
        "bg-amber-400/15 dark:bg-amber-300/15",
        "ring-amber-500/40 dark:ring-amber-300/40",
        "text-amber-700 dark:text-amber-300",
        SIZE_CLASS[size],
        className
      )}
    >
      <Star className={cn("fill-amber-500 text-amber-500 dark:fill-amber-300 dark:text-amber-300", size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3")} />
      <span className={cn("font-mono", size === "md" ? "text-xs" : "text-[10px]")}>
        {score.toFixed(1)}
      </span>
      {size === "md" && (
        <span className="font-semibold uppercase tracking-widest text-[10px] text-amber-700/70 dark:text-amber-300/70">
          {tooltip ?? "Mine"}
        </span>
      )}
    </span>
  );
}