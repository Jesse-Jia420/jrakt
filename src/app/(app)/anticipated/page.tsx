import Link from "next/link";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";
import { getUnifiedAnticipated, type AnticipatedEntry } from "@/lib/feed";
import {
  getAnticipatedAvailability,
  type AnticipatedAvailability,
} from "@/lib/feed-availability";
import { getTranslations } from "next-intl/server";
import { TypeTabsBar } from "@/components/nav/type-tabs";
import { resolveActiveType } from "@/lib/active-type";
import { CalendarClock, Tv, Gamepad2, BookOpen, BookText, Film, Sparkles, Check } from "lucide-react";
import { enrichManyWithRatings } from "@/lib/ratings";
import {
  TmdbBadge,
  ImdbBadge,
  RottenTomatoesBadge,
} from "@/components/ratings/source-badge";
import { JellyfinInlineMark } from "@/components/jellyfin/jellyfin-poster-badge";
import {
  AnticipatedFilters,
  type AvailFilter,
  type ReleaseFilter,
} from "@/components/anticipated/anticipated-filters";

export const dynamic = "force-dynamic";

const TYPE_ICONS = {
  movie: Film,
  tv: Tv,
  anime: Tv,
  manga: BookText,
  book: BookOpen,
  game: Gamepad2,
} as const;

interface PageProps {
  searchParams: { type?: string; avail?: string; release?: string };
}

function parseAvail(raw: string | undefined): AvailFilter {
  if (raw === "jellyfin" || raw === "streaming") return raw;
  return "all";
}

function parseRelease(raw: string | undefined): ReleaseFilter {
  if (raw === "released" || raw === "soon" || raw === "later") return raw;
  return "all";
}

function releaseBucket(
  releaseDate: string | null,
  now: Date
): "released" | "soon" | "later" | "none" {
  if (!releaseDate) return "none";
  const d = new Date(releaseDate);
  if (Number.isNaN(d.getTime())) return "none";
  const t = d.getTime();
  if (t <= now.getTime()) return "released";
  if (t - now.getTime() < 90 * 86400e3) return "soon";
  return "later";
}

export default async function AnticipatedPage({ searchParams }: PageProps) {
  const session = await auth();
  const t = await getTranslations("anticipated");
  const tCommon = await getTranslations("common");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{tCommon("signIn")}</h1>
      </div>
    );
  }

  const filterType = resolveActiveType(searchParams.type);
  const availFilter = parseAvail(searchParams.avail);
  const releaseFilter = parseRelease(searchParams.release);

  const entries = await getUnifiedAnticipated(session.user.id, 200);

  let filtered =
    filterType === "all"
      ? entries
      : entries.filter((e) => e.mediaType === filterType);

  const availabilityMap = await getAnticipatedAvailability(
    session.user.id,
    filtered
  );

  if (availFilter === "jellyfin") {
    filtered = filtered.filter((e) => availabilityMap.get(e.mediaItemId)?.jellyfin);
  } else if (availFilter === "streaming") {
    filtered = filtered.filter((e) => availabilityMap.get(e.mediaItemId)?.streaming);
  }

  const now = new Date();
  if (releaseFilter !== "all") {
    filtered = filtered.filter(
      (e) => releaseBucket(e.releaseDate, now) === releaseFilter
    );
  }

  const tmdbRatingsByMediaItem = new Map<string, number | null>();
  {
    const movieTvMediaIds = filtered
      .filter((e) => e.mediaType === "movie" || e.mediaType === "tv")
      .map((e) => e.mediaItemId);
    if (movieTvMediaIds.length > 0) {
      const rows = await prisma.mediaItem.findMany({
        where: { id: { in: movieTvMediaIds } },
        select: { id: true, rating: true },
      });
      for (const row of rows)
        tmdbRatingsByMediaItem.set(
          row.id,
          row.rating != null && row.rating > 0 ? row.rating : null
        );
    }
  }
  const ratingsByMediaItem = new Map<
    string,
    { tmdbRating: number | null; imdbRating: string | null; rottenTomatoes: string | null }
  >();
  const movieTvSubset = filtered.filter(
    (e): e is AnticipatedEntry & { tmdbId: number } =>
      (e.mediaType === "movie" || e.mediaType === "tv") &&
      typeof e.tmdbId === "number" &&
      e.tmdbId > 0
  );
  if (movieTvSubset.length > 0) {
    const enriched = await enrichManyWithRatings(
      movieTvSubset.map((e) => ({
        tmdbId: e.tmdbId,
        mediaType: e.mediaType as "movie" | "tv",
        imdbRating: null,
        rottenTomatoes: null,
      }))
    );
    enriched.forEach((row, i) => {
      ratingsByMediaItem.set(movieTvSubset[i].mediaItemId, {
        tmdbRating: tmdbRatingsByMediaItem.get(movieTvSubset[i].mediaItemId) ?? null,
        imdbRating: row.imdbRating ?? null,
        rottenTomatoes: row.rottenTomatoes ?? null,
      });
    });
  }

  return (
    <div className="min-w-0 space-y-6">
      <TypeTabsBar basePath="/anticipated" active={filterType} />

      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
      </header>

      <Suspense fallback={null}>
        <AnticipatedFilters
          labels={{
            availAll: t("filters.availAll"),
            availJellyfin: t("filters.availJellyfin"),
            availStreaming: t("filters.availStreaming"),
            releaseAll: t("filters.releaseAll"),
            releaseReleased: t("filters.releaseReleased"),
            releaseSoon: t("filters.releaseSoon"),
            releaseLater: t("filters.releaseLater"),
          }}
        />
      </Suspense>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {t("groups.emptyHint")}
        </div>
      ) : (
        <ul className="space-y-2">
          {filtered.map((e) => (
            <Row
              key={e.mediaItemId}
              entry={e}
              availability={availabilityMap.get(e.mediaItemId)}
              ratings={ratingsByMediaItem.get(e.mediaItemId)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({
  entry,
  availability,
  ratings,
}: {
  entry: AnticipatedEntry;
  availability: AnticipatedAvailability | undefined;
  ratings:
    | {
        tmdbRating: number | null;
        imdbRating: string | null;
        rottenTomatoes: string | null;
      }
    | undefined;
}) {
  const Icon = TYPE_ICONS[entry.mediaType as keyof typeof TYPE_ICONS] ?? Sparkles;
  const href = buildHref(entry);
  const showRatings =
    !!ratings &&
    (entry.mediaType === "movie" || entry.mediaType === "tv") &&
    ((ratings.tmdbRating ?? 0) > 0 ||
      (ratings.imdbRating != null && ratings.imdbRating !== "N/A") ||
      (ratings.rottenTomatoes != null && ratings.rottenTomatoes !== "N/A"));
  return (
    <li>
      <Link
        href={href}
        className="flex items-center gap-3 rounded-lg border border-border bg-card p-3 transition hover:bg-card/70"
      >
        <div className="relative h-16 w-12 flex-none overflow-hidden rounded-md bg-muted">
          {entry.posterPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tmdbImage(entry.posterPath, "w185") ?? ""}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Icon className="h-3.5 w-3.5 flex-none text-muted-foreground" />
            <h3 className="truncate font-medium">{entry.title}</h3>
          </div>
          {entry.subtitle && (
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
              <CalendarClock className="h-3 w-3" />
              {entry.subtitle}
            </p>
          )}
          {(() => {
            const hasJellyfin = !!availability?.jellyfin;
            const hasStreaming = !!availability?.streaming;
            const hasNetflix = !!availability?.netflix;
            const hasCinemas = !!availability?.inCinemas;
            const hasRight = hasJellyfin || hasStreaming || hasNetflix || hasCinemas;
            if (!showRatings && !hasRight) return null;
            return (
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {showRatings && ratings ? (
                    <>
                      <TmdbBadge score={ratings.tmdbRating} size="sm" />
                      <ImdbBadge value={ratings.imdbRating} size="sm" />
                      <RottenTomatoesBadge value={ratings.rottenTomatoes} size="sm" />
                    </>
                  ) : null}
                </div>
                {hasRight ? (
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {hasJellyfin ? <JellyfinInlineMark showLabel /> : null}
                    {hasStreaming ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <Check className="h-2.5 w-2.5" />
                        Streaming
                      </span>
                    ) : null}
                    {hasNetflix ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <Check className="h-2.5 w-2.5" />
                        Netflix
                      </span>
                    ) : null}
                    {hasCinemas ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        <Check className="h-2.5 w-2.5" />
                        In cinemas
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })()}
        </div>
      </Link>
    </li>
  );
}

function buildHref(entry: AnticipatedEntry): string {
  const id = entry.tmdbId && entry.tmdbId > 0 ? entry.tmdbId : entry.sourceId;
  switch (entry.mediaType) {
    case "movie":
      return `/movies/${id}`;
    case "tv":
      return `/shows/${entry.tmdbId ?? id}`;
    case "anime":
      return `/anime/${entry.sourceId}`;
    case "manga":
      return `/manga/${entry.sourceId}`;
    case "book":
      return `/books/${encodeURIComponent(entry.sourceId ?? "")}`;
    case "game":
      return `/games/${entry.sourceId}`;
    default:
      return `/movies/${entry.tmdbId ?? id}`;
  }
}
