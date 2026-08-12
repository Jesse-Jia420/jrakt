"use client";
import Image from "next/image";
import Link from "next/link";
import { Plus, Check, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, formatYear, mediaImage } from "@/lib/utils";
import type { Status } from "@/lib/status";
import {
  ImdbBadge,
  PersonalRatingBadge,
  RottenTomatoesBadge,
  TmdbBadge,
} from "@/components/ratings/source-badge";

export interface PosterCardData {
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  posterPath: string | null;
  // Local-first cache knob (optional — callers that don't yet carry the
  // `localPosterPath` column simply omit it and `mediaImage()` falls back
  // to the TMDB remote URL).
  localPosterPath?: string | null;
  releaseDate?: string | null;
  /** TMDB 0-10 community score. */
  rating?: number | null;
  /** IMDb rating string (e.g. "8.8") from OMDb. */
  imdbRating?: string | null;
  /** Rotten Tomatoes string (e.g. "92%") from OMDb. */
  rottenTomatoes?: string | null;
  inWatchlist?: boolean;
  watched?: boolean;
  status?: Status;
  /**
   * Marks the `rating` field as the user's 0–10 score (from the
   * Rating table) rather than the TMDB community score. Currently set
   * by the Home Top-100 row. Affects:
   *   - bottom pill row: renders a golden Star pill instead of TMDB.
   *   - desktop hover overlay: shows the personal score chip.
   * IMDb / Rotten Tomatoes pills, if enriched by OMDB, remain.
   */
  isPersonalRating?: boolean;
}

export function PosterCard({
  item,
  className,
  showStatus = false,
}: {
  item: PosterCardData;
  className?: string;
  showStatus?: boolean;
}) {
  const t = useTranslations("actions");
  const tHome = useTranslations("home");
  const href = item.mediaType === "tv" ? `/shows/${item.tmdbId}` : `/movies/${item.tmdbId}`;
  // Prefer the local-first resolver — `mediaImage()` falls back to the
  // TMDB remote URL itself when `localPosterPath` is null, so callers
  // that don't yet carry the local cache columns behave identically to
  // the previous `tmdbImage(item.posterPath, "w342")` call.
  const img = mediaImage(item, "poster", "w342");

  const personalTooltip = tHome("personalRatingTooltip");
  const isPersonal = !!item.isPersonalRating;

  // Personal-rating pill (Top 100 row) — golden Star + score.
  const personalPill =
    isPersonal && item.rating != null && item.rating > 0 ? (
      <PersonalRatingBadge score={item.rating} tooltip={personalTooltip} />
    ) : null;
  // TMDB pill — for non-personal rows.
  const tmdbPill =
    !isPersonal && item.rating != null && item.rating > 0 ? (
      <TmdbBadge score={item.rating} />
    ) : null;

  return (
    <Link
      href={href}
      className={cn(
        "group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        className
      )}
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        {img ? (
          <Image
            src={img}
            alt={item.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw"
            className="object-cover transition-transform duration-300 group-hover:scale-105 group-active:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {item.title}
          </div>
        )}

        {/* Persistent status badges (mobile only — desktop uses the hover overlay) */}
        {showStatus && (item.watched || item.inWatchlist) && (
          <div className="absolute right-1.5 top-1.5 flex gap-1 md:hidden">
            {item.watched && (
              <span className="rounded-full bg-leaf p-1 shadow-md" title={t("watched")}>
                <Check className="h-3 w-3 text-white" />
              </span>
            )}
            {item.inWatchlist && (
              <span className="rounded-full bg-card p-1 shadow-md ring-1 ring-border" title={t("inWatchlist")}>
                <Plus className="h-3 w-3" />
              </span>
            )}
          </div>
        )}

        {/* Hover overlay — desktop only. Per T3 we only render this on
            Top-100 cards (isPersonalRating) so the user can spot their
            personal Star score at a glance; other rows already show all
            network scores in the bottom pill row, and a duplicated rating
            chip in the hover overlay used to be visually interchangeable
            with personal scores. The optional status badges (showStatus)
            still surface on hover for non-personal rows so the add-to-
            watched / in-watchlist affordance isn't lost. */}
        {(isPersonal || showStatus) && (
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-0 hidden translate-y-2 items-center justify-center gap-1.5 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2 opacity-0 transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 md:flex"
            )}
          >
            {showStatus && (
              <>
                {item.watched ? (
                  <span className="rounded-full bg-leaf p-1.5" title={t("watched")}>
                    <Check className="h-3.5 w-3.5 text-white" />
                  </span>
                ) : (
                  <span className="rounded-full bg-primary p-1.5" title={t("addToWatched")}>
                    <Check className="h-3.5 w-3.5 text-white" />
                  </span>
                )}
                {item.inWatchlist && (
                  <span className="rounded-full bg-card p-1.5 ring-1 ring-border" title={t("inWatchlist")}>
                    <Plus className="h-3.5 w-3.5" />
                  </span>
                )}
              </>
            )}
            {isPersonal && item.rating != null && item.rating > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/90 px-2 py-1 text-xs text-white"
                title={personalTooltip}
              >
                <Star className="h-3 w-3 fill-white text-white" />
                {item.rating.toFixed(1)}
                <span className="font-semibold uppercase tracking-widest text-[10px] opacity-80">
                  {tHome("personalRatingLabel")}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={item.title}>
          {item.title}
        </h3>
        <p className="text-xs text-muted-foreground">{formatYear(item.releaseDate)}</p>
        {(personalPill || tmdbPill || item.imdbRating || item.rottenTomatoes) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {personalPill}
            {tmdbPill}
            {item.imdbRating && item.imdbRating !== "N/A" && (
              <ImdbBadge value={item.imdbRating} />
            )}
            {item.rottenTomatoes && item.rottenTomatoes !== "N/A" && (
              <RottenTomatoesBadge value={item.rottenTomatoes} />
            )}
          </div>
        )}
      </div>
    </Link>
  );
}

export function PosterRow({
  items,
  title,
  subtitle,
  showStatus = false,
  emptyHint,
}: {
  items: PosterCardData[];
  title: string;
  subtitle?: string;
  showStatus?: boolean;
  emptyHint?: string;
}) {
  const tc = useTranslations("common");
  return (
    <section className="space-y-3">
      <header className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl">{title}</h2>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </header>
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {emptyHint ?? tc("empty")}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {items.map((it) => (
            <PosterCard key={`${it.mediaType}-${it.tmdbId}`} item={it} showStatus={showStatus} />
          ))}
        </div>
      )}
    </section>
  );
}