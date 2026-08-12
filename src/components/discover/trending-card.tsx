"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Sparkles, Film, Tv, BookOpen, BookText, Gamepad2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ImdbBadge,
  RottenTomatoesBadge,
  TmdbBadge,
} from "@/components/ratings/source-badge";

export type TrendingMediaKind = "movie" | "tv" | "anime" | "manga" | "book" | "game";

export interface TrendingCardData {
  kind: TrendingMediaKind;
  sourceId: string;
  title: string;
  year?: number | null;
  /** TMDB / source-native 0-10 community score. */
  rating?: number | null;
  /** IMDb rating string (e.g. "8.8") from OMDb. Movie/TV only. */
  imdbRating?: string | null;
  /** Rotten Tomatoes string (e.g. "92%") from OMDb. Movie/TV only. */
  rottenTomatoes?: string | null;
  /** Full image URL (TMDB / AniList / IGDB / OpenLibrary all use absolute URLs). */
  posterUrl: string | null;
  /** Pre-resolved detail href, e.g. `/movies/123`, `/anime/456`. */
  href: string;
}

const KIND_HREF_PREFIX: Record<TrendingMediaKind, string> = {
  movie: "/movies",
  tv: "/shows",
  anime: "/anime",
  manga: "/manga",
  book: "/books",
  game: "/games",
};

const KIND_ICONS: Record<TrendingMediaKind, LucideIcon> = {
  movie: Film,
  tv: Tv,
  anime: Sparkles,
  manga: BookOpen,
  book: BookText,
  game: Gamepad2,
};

/**
 * Self-resolving card for the discover-page trending row. Unlike
 * `<PosterCard>`, this accepts a pre-built absolute poster URL (because
 * each upstream — TMDB, AniList, IGDB, OpenLibrary — returns its own URL
 * shape) and a pre-resolved `href` keyed off the source. We do NOT route
 * through `mediaImage()` here because that helper assumes the TMDB
 * `/xxx.jpg` relative-path convention.
 *
 * The bottom row shows up to three ratings (TMDB / IMDb / RT) when the
 * parent enriched the card with OMDb data. For non-movie kinds (anime,
 * manga, book, game) only TMDB is shown — there is no IMDb/RT equivalent
 * the server can pull cheaply.
 */
export function TrendingCard({ item }: { item: TrendingCardData }) {
  const hasExtra =
    (item.imdbRating && item.imdbRating !== "N/A") ||
    (item.rottenTomatoes && item.rottenTomatoes !== "N/A");
  return (
    <Link
      href={item.href}
      className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        {item.posterUrl ? (
          <Image
            src={item.posterUrl}
            alt={item.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw"
            className="object-cover transition-transform duration-300 group-hover:scale-105 group-active:scale-105"
            unoptimized
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {item.title}
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={item.title}>
          {item.title}
        </h3>
        <p className="text-xs text-muted-foreground">
          {item.year ?? "—"}
        </p>
        {(item.rating || hasExtra) && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {item.rating != null && item.rating > 0 && <TmdbBadge score={item.rating} />}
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

/**
 * One media-kind trending row: icon + title + horizontal-scrollable grid of
 * cards. Renders an inline empty hint when the upstream returned nothing,
 * so partial outages (e.g. IGDB throttled) silently degrade to "no items"
 * rather than blanking the whole row.
 */
export function TrendingRow({
  kind,
  title,
  items,
  emptyHint,
}: {
  kind: TrendingMediaKind;
  title: string;
  items: TrendingCardData[];
  emptyHint?: string;
}) {
  const Icon = KIND_ICONS[kind];
  return (
    <section className="space-y-3">
      <header className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" aria-hidden />
        <h2 className="font-serif text-2xl">{title}</h2>
      </header>
      {items.length === 0 ? (
        <div
          className={cn(
            "rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground"
          )}
        >
          {emptyHint ?? "—"}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {items.map((it) => (
            <TrendingCard key={`${it.kind}-${it.sourceId}`} item={it} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Convenience: turn a kind + source id into the canonical detail href. */
export function detailHref(kind: TrendingMediaKind, sourceId: string | number): string {
  return `${KIND_HREF_PREFIX[kind]}/${sourceId}`;
}