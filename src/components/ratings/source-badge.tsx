import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Source-aware rating chips — icon + score, no letter labels.
 *
 * Brand cues (color + glyph) replace TMDB / IMDb / RT text so a single
 * row of chips stays readable when overlaid on a poster cover.
 *
 * Poster overlays use an ultra-compact "xs" treatment so three scores
 * (TMDB + IMDb + RT) fit inside a 140px-wide card without clipping.
 */

type BadgeSize = "xs" | "sm" | "md";

const SIZE_CLASS: Record<BadgeSize, { chip: string; icon: string; text: string; imdb: string }> = {
  // Poster overlay — keep three chips under ~120px total.
  xs: { chip: "gap-0.5 px-0.5 py-px", icon: "h-2.5 w-2.5", text: "text-[9px] leading-none", imdb: "h-2.5 w-2.5" },
  sm: { chip: "gap-0.5 px-1 py-0.5 text-[10px]", icon: "h-3 w-3", text: "text-[10px]", imdb: "h-3 w-3" },
  md: { chip: "gap-1 px-1.5 py-1 text-xs", icon: "h-3.5 w-3.5", text: "text-xs", imdb: "h-3.5 w-3.5" },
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
        "inline-flex shrink-0 items-center rounded font-medium",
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

/** TMDB mark — cyan film clapper glyph. */
function TmdbIcon({ className }: { className?: string }) {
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

/**
 * Compact IMDb mark — yellow square with a bold "i".
 * The full-word badge is too wide for 140px poster rows.
 */
function ImdbIcon({ className }: { className?: string }) {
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

/** Rotten Tomatoes tomato. */
function TomatoIcon({ className }: { className?: string }) {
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

/** Douban green mark. */
function DoubanIcon({ className }: { className?: string }) {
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
  // Guard against callers that pass value="0.0" / "0"
  if (value != null && Number(value) === 0) return null;
  const s = SIZE_CLASS[size];
  return (
    <Chip
      title={title ?? "TMDB"}
      size={size}
      onPoster={onPoster}
      className={cn(!onPoster && "bg-sky-500/15 ring-sky-500/30 text-sky-700 dark:text-sky-300", className)}
    >
      <TmdbIcon className={cn(s.icon, "flex-none")} />
      <span className={cn("font-mono tabular-nums", s.text)}>{display}</span>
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
  return (
    <Chip
      title={title ?? "IMDb"}
      size={size}
      onPoster={onPoster}
      className={cn(!onPoster && "bg-amber-500/15 ring-amber-500/30 text-amber-800 dark:text-amber-300", className)}
    >
      <ImdbIcon className={cn(s.imdb, "flex-none")} />
      <span className={cn("font-mono tabular-nums", s.text)}>{display}</span>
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
  const display = formatRtDisplay(raw, onPoster || size === "xs");
  const s = SIZE_CLASS[size];
  return (
    <Chip
      title={title ?? (raw.includes("%") ? `Rotten Tomatoes ${raw}` : "Rotten Tomatoes")}
      size={size}
      onPoster={onPoster}
      className={cn(!onPoster && "bg-red-500/15 ring-red-500/30 text-red-700 dark:text-red-300", className)}
    >
      <TomatoIcon className={cn(s.icon, "flex-none")} />
      <span className={cn("font-mono tabular-nums", s.text)}>
        {display}
        {(onPoster || size === "xs") && /^\d+$/.test(display) ? (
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
  const trailing = label ?? (searchHint ? "→" : null);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`在豆瓣搜索「${title}」`}
      className={cn(
        "inline-flex shrink-0 items-center rounded font-medium transition",
        onPoster
          ? "bg-black/65 text-white shadow-sm ring-1 ring-white/10 hover:bg-black/80"
          : "bg-green-500/15 ring-1 ring-inset ring-green-500/30 text-green-700 hover:bg-green-500/25 dark:text-green-300",
        SIZE_CLASS[size].chip,
        className
      )}
    >
      <DoubanIcon className={cn(s.icon, "flex-none")} />
      {trailing ? (
        <span className={cn("font-mono tabular-nums", s.text)}>{trailing}</span>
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
  const s = SIZE_CLASS[size];
  return (
    <Chip
      title={tooltip ?? "My rating"}
      size={size}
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
  // On narrow cards, prefer score chips over Douban link when scores exist.
  const showDouban =
    !!doubanHref &&
    !!doubanTitle &&
    !(showTmdb || showImdb || showRt || showPersonal);
  if (!showPersonal && !showTmdb && !showImdb && !showRt && !showDouban) return null;

  const chipSize: BadgeSize = size === "md" ? "sm" : size === "sm" ? "xs" : size;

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
