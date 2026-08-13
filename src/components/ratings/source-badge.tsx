import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Source-aware rating chips — brand mark + score.
 *
 * - `xs` / `sm`: compact glyphs for poster overlays / list rows
 * - `lg`: recognizable brand wordmarks for detail pages (full IMDb,
 *   TMDB, 豆瓣 marks; clearer RT tomato)
 */

type BadgeSize = "xs" | "sm" | "md" | "lg";

const SIZE_CLASS: Record<
  BadgeSize,
  { chip: string; icon: string; text: string; mark: string }
> = {
  xs: {
    chip: "gap-0.5 px-0.5 py-px",
    icon: "h-2.5 w-2.5",
    text: "text-[9px] leading-none",
    mark: "h-2.5",
  },
  sm: {
    chip: "gap-0.5 px-1 py-0.5 text-[10px]",
    icon: "h-3 w-3",
    text: "text-[10px]",
    mark: "h-3",
  },
  md: {
    chip: "gap-1 px-1.5 py-1 text-xs",
    icon: "h-3.5 w-3.5",
    text: "text-xs",
    mark: "h-3.5",
  },
  lg: {
    chip: "h-9 gap-1 px-1.5 sm:gap-1.5 sm:px-2.5",
    icon: "h-4 w-4 sm:h-5 sm:w-5",
    text: "text-[11px] font-semibold tabular-nums sm:text-sm",
    mark: "h-4 max-w-[3.5rem] sm:h-5 sm:max-w-[4.25rem]",
  },
};

interface BadgeProps {
  score?: number | null;
  value?: string | null;
  size?: BadgeSize;
  className?: string;
  title?: string;
  /** Darker chip for poster overlays (default false). */
  onPoster?: boolean;
}

function formatScore(score: number): string {
  return score.toFixed(1);
}

/** Community averages of 0 are placeholders / bad cache writes, not real scores. */
export function normalizeCommunityScore(
  score: number | null | undefined
): number | null {
  if (score == null || !Number.isFinite(score) || score <= 0) return null;
  return score;
}

/** Prefer a short RT display on tight poster rows ("69%" → "69"). */
function formatRtDisplay(raw: string, compact: boolean): string {
  if (!compact) return raw;
  const trimmed = raw.trim();
  if (/^\d+%$/.test(trimmed)) return trimmed.slice(0, -1);
  return trimmed;
}

function useWordmark(size: BadgeSize, onPoster?: boolean) {
  return size === "lg" && !onPoster;
}

function Chip({
  title,
  size,
  className,
  onPoster,
  children,
}: {
  title: string;
  size: BadgeSize;
  className?: string;
  onPoster?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center rounded-md font-medium",
        // Default: don't shrink in tight list rows. Detail uniform chips
        // pass `w-full min-w-0` to override and share space evenly.
        "shrink-0",
        onPoster
          ? "bg-black/65 text-white shadow-sm ring-1 ring-white/10 backdrop-blur-[1px]"
          : "ring-1 ring-inset backdrop-blur-[2px]",
        SIZE_CLASS[size].chip,
        className
      )}
    >
      {children}
    </span>
  );
}

/** Compact TMDB glyph — cyan clapper. */
function TmdbIconCompact({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="2" y="5" width="20" height="14" rx="2" fill="#01b4e4" />
      <path
        d="M6 5l2 3H6L4 5h2zm5 0l2 3h-2l-2-3h2zm5 0l2 3h-2l-2-3h2z"
        fill="#0d253f"
      />
      <circle cx="12" cy="13" r="3.2" fill="#90cea1" />
    </svg>
  );
}

/** Full TMDB wordmark — navy pill with cyan "TMDB". */
function TmdbWordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 20"
      className={cn("w-auto", className)}
      aria-hidden
    >
      <rect width="64" height="20" rx="3" fill="#0d253f" />
      <text
        x="32"
        y="14.5"
        textAnchor="middle"
        fontSize="11"
        fontWeight="800"
        fontFamily="Arial Black, Helvetica Neue, Helvetica, Arial, sans-serif"
        letterSpacing="0.5"
        fill="#01b4e4"
      >
        TMDB
      </text>
    </svg>
  );
}

/** Compact IMDb mark — yellow square with "i" (poster rows only). */
function ImdbIconCompact({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <rect width="16" height="16" rx="2" fill="#f5c518" />
      <text
        x="8"
        y="12"
        textAnchor="middle"
        fontSize="11"
        fontWeight="800"
        fontFamily="Arial Black, Helvetica, sans-serif"
        fill="#000"
      >
        i
      </text>
    </svg>
  );
}

/** Full IMDb wordmark — yellow bar with "IMDb". */
function ImdbWordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 56 20"
      className={cn("w-auto", className)}
      aria-hidden
    >
      <rect width="56" height="20" rx="3" fill="#f5c518" />
      <text
        x="28"
        y="14.5"
        textAnchor="middle"
        fontSize="11"
        fontWeight="900"
        fontFamily="Arial Black, Helvetica Neue, Helvetica, Arial, sans-serif"
        fill="#000"
      >
        IMDb
      </text>
    </svg>
  );
}

/** Compact RT tomato. */
function TomatoIconCompact({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        d="M12 4c1.2 0 2.2.4 3 .9-.2-1 .3-2.2 1.2-2.9-.2 1.4.4 2.6 1.5 3.1C19.2 6.2 21 8.7 21 12c0 5-4 8-9 8s-9-3-9-8c0-3.3 1.8-5.8 3.3-6.9 1.1-.5 1.7-1.7 1.5-3.1.9.7 1.4 1.9 1.2 2.9.8-.5 1.8-.9 3-.9z"
        fill="#fa320a"
      />
      <path
        d="M12 4c.6 1.2.4 2.4 0 3.2-.4-.8-.6-2 0-3.2z"
        fill="#0a0"
        opacity="0.85"
      />
      <ellipse cx="12" cy="13.5" rx="5.5" ry="5" fill="#fa320a" />
      <ellipse cx="10" cy="12" rx="1.2" ry="1.6" fill="#ff6a4a" opacity="0.55" />
    </svg>
  );
}

/**
 * Clearer RT Certified Fresh–style tomato with leaf crown —
 * reads as Rotten Tomatoes even at a glance.
 */
function TomatoWordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={cn("w-auto", className)}
      aria-hidden
    >
      <path
        d="M10 2.2c.9 0 1.7.25 2.4.6-.15-.85.25-1.85 1-2.4-.15 1.15.35 2.15 1.25 2.55C16.4 3.9 18 5.95 18 8.8c0 4.2-3.3 6.8-8 6.8S2 13 2 8.8c0-2.85 1.6-4.9 3.35-5.85.9-.4 1.4-1.4 1.25-2.55.75.55 1.15 1.55 1 2.4.7-.35 1.5-.6 2.4-.6z"
        fill="#fa320a"
      />
      <path
        d="M10 2.2c.55 1 .35 2 0 2.7-.35-.7-.55-1.7 0-2.7z"
        fill="#1a7a1f"
      />
      <path
        d="M6.2 3.1c1.1.35 1.85 1.1 2.15 1.9-.95-.15-1.85-.7-2.15-1.9zm7.6 0c-.3 1.2-1.2 1.75-2.15 1.9.3-.8 1.05-1.55 2.15-1.9z"
        fill="#2aa32f"
      />
      <ellipse cx="10" cy="10.2" rx="5.2" ry="4.6" fill="#fa320a" />
      <ellipse cx="8.2" cy="8.8" rx="1.4" ry="1.8" fill="#ff7a5a" opacity="0.55" />
    </svg>
  );
}

/** Compact Douban glyph. */
function DoubanIconCompact({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="3" fill="#2ab770" />
      <path
        d="M7 8h10v1.6H7V8zm1.2 3.2h7.6v5.2H15v-1.4h-6v1.4H8.2v-5.2zm1.6 1.4v1.2h4.4v-1.2H9.8z"
        fill="#fff"
      />
    </svg>
  );
}

/** Full 豆瓣 wordmark — green pill with "豆瓣". */
function DoubanWordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 20"
      className={cn("w-auto", className)}
      aria-hidden
    >
      <rect width="48" height="20" rx="3" fill="#2ab770" />
      <text
        x="24"
        y="14.5"
        textAnchor="middle"
        fontSize="11"
        fontWeight="700"
        fontFamily="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
        fill="#fff"
      >
        豆瓣
      </text>
    </svg>
  );
}

/** TMDB community score (0–10). */
export function TmdbBadge({
  score,
  value,
  size = "sm",
  className,
  title,
  onPoster = false,
}: BadgeProps) {
  const normalized = normalizeCommunityScore(score);
  const display = value ?? (normalized != null ? formatScore(normalized) : null);
  if (display == null) return null;
  if (value != null && Number(value) === 0) return null;
  const s = SIZE_CLASS[size];
  const wordmark = useWordmark(size, onPoster);
  return (
    <Chip
      title={title ?? "TMDB"}
      size={size}
      onPoster={onPoster}
      className={cn(
        !onPoster && "bg-sky-500/15 ring-sky-500/30 text-sky-800 dark:text-sky-200",
        className
      )}
    >
      {wordmark ? (
        <TmdbWordmark className={cn(s.mark, "flex-none")} />
      ) : (
        <TmdbIconCompact className={cn(s.icon, "flex-none")} />
      )}
      <span className={cn("font-mono", s.text)}>{display}</span>
    </Chip>
  );
}

/** IMDb community score (e.g. "8.8"). */
export function ImdbBadge({
  value,
  score,
  size = "sm",
  className,
  title,
  onPoster = false,
}: BadgeProps) {
  const display = value ?? (score != null ? formatScore(score) : null);
  if (!display) return null;
  const s = SIZE_CLASS[size];
  const wordmark = useWordmark(size, onPoster);
  return (
    <Chip
      title={title ?? "IMDb"}
      size={size}
      onPoster={onPoster}
      className={cn(
        !onPoster && "bg-amber-500/15 ring-amber-500/35 text-amber-950 dark:text-amber-200",
        className
      )}
    >
      {wordmark ? (
        <ImdbWordmark className={cn(s.mark, "flex-none")} />
      ) : (
        <ImdbIconCompact className={cn(s.icon, "flex-none")} />
      )}
      <span className={cn("font-mono", s.text)}>{display}</span>
    </Chip>
  );
}

/** Rotten Tomatoes score (e.g. "92%"). */
export function RottenTomatoesBadge({
  value,
  score,
  size = "sm",
  className,
  title,
  onPoster = false,
}: BadgeProps) {
  const raw = value ?? (score != null ? formatScore(score) : null);
  if (!raw) return null;
  const display = formatRtDisplay(raw, onPoster || size === "xs" || size === "sm");
  const s = SIZE_CLASS[size];
  const wordmark = useWordmark(size, onPoster);
  return (
    <Chip
      title={title ?? (raw.includes("%") ? `Rotten Tomatoes ${raw}` : "Rotten Tomatoes")}
      size={size}
      onPoster={onPoster}
      className={cn(
        !onPoster && "bg-red-500/15 ring-red-500/30 text-red-800 dark:text-red-200",
        className
      )}
    >
      {wordmark ? (
        <TomatoWordmark className={cn(s.mark, "flex-none")} />
      ) : (
        <TomatoIconCompact className={cn(s.icon, "flex-none")} />
      )}
      <span className={cn("font-mono", s.text)}>
        {display}
        {(onPoster || size === "xs" || size === "sm") && /^\d+$/.test(display) ? (
          <span className="text-[8px] opacity-80">%</span>
        ) : null}
      </span>
    </Chip>
  );
}

/**
 * 豆瓣 (Douban) — search-by-title link (no live score fetch).
 */
export function DoubanBadge({
  title,
  href,
  size = "md",
  className,
  onPoster = false,
  /** Show a search arrow when there is no live Douban score. */
  searchHint = false,
  /** Optional text next to the mark (e.g. "搜索" on detail pages). */
  label,
}: {
  title: string;
  href: string;
  size?: BadgeSize;
  className?: string;
  onPoster?: boolean;
  searchHint?: boolean;
  label?: string;
}) {
  const s = SIZE_CLASS[size];
  const wordmark = useWordmark(size, onPoster);
  const trailing = label ?? (searchHint && !wordmark ? "→" : searchHint && wordmark ? "搜索" : null);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`在豆瓣搜索「${title}」`}
      className={cn(
        "inline-flex items-center rounded-md font-medium transition shrink-0",
        onPoster
          ? "bg-black/65 text-white shadow-sm ring-1 ring-white/10 hover:bg-black/80"
          : "bg-green-500/15 ring-1 ring-inset ring-green-500/30 text-green-800 hover:bg-green-500/25 dark:text-green-200",
        SIZE_CLASS[size].chip,
        className
      )}
    >
      {wordmark ? (
        <DoubanWordmark className={cn(s.mark, "flex-none")} />
      ) : (
        <DoubanIconCompact className={cn(s.icon, "flex-none")} />
      )}
      {trailing ? (
        <span className={cn(s.text, wordmark ? "font-medium" : "font-mono tabular-nums")}>
          {trailing}
        </span>
      ) : null}
    </a>
  );
}

/** Personal (user) rating — golden Star. */
export function PersonalRatingBadge({
  score,
  size = "sm",
  className,
  tooltip,
  onPoster = false,
}: {
  score: number;
  size?: BadgeSize;
  className?: string;
  tooltip?: string;
  onPoster?: boolean;
}) {
  const s = SIZE_CLASS[size === "lg" ? "md" : size];
  return (
    <Chip
      title={tooltip ?? "My rating"}
      size={size === "lg" ? "md" : size}
      onPoster={onPoster}
      className={cn(
        !onPoster &&
          "bg-amber-400/15 ring-amber-500/40 text-amber-700 dark:text-amber-300",
        className
      )}
    >
      <Star
        className={cn(
          "flex-none fill-amber-400 text-amber-400",
          s.icon
        )}
      />
      <span className={cn("font-mono tabular-nums", s.text)}>{score.toFixed(1)}</span>
    </Chip>
  );
}

/**
 * One-row poster overlay for network / personal ratings.
 * Uses xs chips so TMDB + IMDb + RT fit a 140px poster.
 */
export function PosterRatingOverlay({
  tmdbScore,
  imdbRating,
  rottenTomatoes,
  personalScore,
  personalTooltip,
  doubanHref,
  doubanTitle,
  size = "xs",
  className,
}: {
  tmdbScore?: number | null;
  imdbRating?: string | null;
  rottenTomatoes?: string | null;
  personalScore?: number | null;
  personalTooltip?: string;
  doubanHref?: string | null;
  doubanTitle?: string;
  size?: BadgeSize;
  className?: string;
}) {
  const showPersonal = personalScore != null && personalScore > 0;
  const showTmdb = !showPersonal && tmdbScore != null && tmdbScore > 0;
  const showImdb = !!imdbRating && imdbRating !== "N/A";
  const showRt = !!rottenTomatoes && rottenTomatoes !== "N/A";
  const showDouban =
    !!doubanHref &&
    !!doubanTitle &&
    !(showTmdb || showImdb || showRt || showPersonal);
  if (!showPersonal && !showTmdb && !showImdb && !showRt && !showDouban) return null;

  const chipSize: BadgeSize =
    size === "lg" || size === "md" ? "sm" : size === "sm" ? "xs" : size;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 z-[1] bg-gradient-to-t from-black/85 via-black/45 to-transparent px-1 pb-1 pt-5",
        className
      )}
    >
      <div className="pointer-events-auto flex w-full min-w-0 flex-nowrap items-center justify-start gap-0.5 overflow-visible">
        {showPersonal && (
          <PersonalRatingBadge
            score={personalScore!}
            size={chipSize}
            tooltip={personalTooltip}
            onPoster
          />
        )}
        {showTmdb && <TmdbBadge score={tmdbScore} size={chipSize} onPoster />}
        {showImdb && <ImdbBadge value={imdbRating} size={chipSize} onPoster />}
        {showRt && <RottenTomatoesBadge value={rottenTomatoes} size={chipSize} onPoster />}
        {showDouban && (
          <DoubanBadge title={doubanTitle!} href={doubanHref!} size={chipSize} onPoster />
        )}
      </div>
    </div>
  );
}
