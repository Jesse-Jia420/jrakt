"use client";
import Image from "next/image";
import Link from "next/link";
import { Star, Plus, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, formatYear, mediaImage } from "@/lib/utils";
import { StatusPill } from "@/components/media/status-pill";
import type { Status } from "@/lib/status";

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
  rating?: number | null;
  inWatchlist?: boolean;
  watched?: boolean;
  status?: Status;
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
  const href = item.mediaType === "tv" ? `/shows/${item.tmdbId}` : `/movies/${item.tmdbId}`;
  // Prefer the local-first resolver — `mediaImage()` falls back to the
  // TMDB remote URL itself when `localPosterPath` is null, so callers
  // that don't yet carry the local cache columns behave identically to
  // the previous `tmdbImage(item.posterPath, "w342")` call.
  const img = mediaImage(item, "poster", "w342");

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

        {/* Status pill (mobile + desktop) */}
        {showStatus && item.status && (
          <div className="absolute left-1.5 top-1.5">
            {/* Wrap in span so the Link's prefetch doesn't swallow the click */}
            <span onClick={(e) => e.stopPropagation()} className="inline-block">
              <StatusPill
                tmdbId={item.tmdbId}
                mediaType={item.mediaType}
                current={item.status}
                scope={item.mediaType === "tv" ? "show" : "movie"}
                size="sm"
              />
            </span>
          </div>
        )}

        {/* Persistent status badges (mobile) + hover overlay (desktop) */}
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

        {/* Hover overlay — desktop only */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden translate-y-2 items-center justify-center gap-1.5 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2 opacity-0 transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100 md:flex">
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
          {item.rating != null && item.rating > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-xs">
              <Star className="h-3 w-3 fill-accent text-accent" />
              {item.rating.toFixed(1)}
            </span>
          )}
        </div>

        {/* Rating badge — mobile bottom corner, always visible */}
        {item.rating != null && item.rating > 0 && (
          <div className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] md:hidden">
            <Star className="h-2.5 w-2.5 fill-accent text-accent" />
            {item.rating.toFixed(1)}
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={item.title}>
          {item.title}
        </h3>
        <p className="text-xs text-muted-foreground">{formatYear(item.releaseDate)}</p>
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