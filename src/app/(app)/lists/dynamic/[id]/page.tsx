import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Filter, Trash2 } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { evaluateDynamicList, parseQuery } from "@/lib/dynamic-lists";
import { PosterCard } from "@/components/poster/poster-card";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { deleteDynamicList } from "../actions";
import { enrichManyWithRatings } from "@/lib/ratings";

export const dynamic = "force-dynamic";

export default async function DynamicListDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const session = await auth();
  const t = await getTranslations("dynamicLists");
  if (!session?.user?.id) notFound();

  const list = await prisma.dynamicList.findFirst({
    where: { id: params.id, userId: session.user.id },
  });
  if (!list) notFound();

  let query;
  try {
    query = parseQuery(list.query);
  } catch {
    query = null;
  }

  const results = query ? await evaluateDynamicList(session.user.id, query) : [];

  // Enrich movie/TV cards with IMDb + RT. evaluateDynamicList already
  // caps to 120 rows, well within OMDB daily quota for a single user.
  const enriched = await enrichManyWithRatings(
    results.map((r) => ({
      tmdbId: r.tmdbId,
      mediaType: r.mediaType,
      rating: r.rating,
      imdbRating: null,
      rottenTomatoes: null,
    }))
  );
  const ratingsByTmdb = new Map<number, { imdbRating: string | null; rottenTomatoes: string | null }>();
  enriched.forEach((row, i) => {
    ratingsByTmdb.set(results[i].tmdbId, {
      imdbRating: row.imdbRating ?? null,
      rottenTomatoes: row.rottenTomatoes ?? null,
    });
  });

  return (
    <div className="space-y-6">
      <Link
        href="/lists"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("back")}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-muted-foreground">
            <Filter className="h-3.5 w-3.5" />
            {t("badge")}
          </p>
          <h1 className="mt-1 font-serif text-4xl">{list.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("resultCount", { count: results.length })}
          </p>
          {query && (
            <p className="mt-2 max-w-2xl text-xs text-muted-foreground">
              {summarizeQuery(query, t)}
            </p>
          )}
        </div>
        <form action={deleteDynamicList}>
          <input type="hidden" name="id" value={list.id} />
          <Button type="submit" variant="destructive" size="sm">
            <Trash2 className="h-3.5 w-3.5" />
            {t("delete")}
          </Button>
        </form>
      </header>

      {results.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 md:grid-cols-4 lg:grid-cols-6">
          {results.map((item) => {
            const ratings = ratingsByTmdb.get(item.tmdbId);
            return (
              <PosterCard
                key={item.id}
                item={{
                  tmdbId: item.tmdbId,
                  mediaType: item.mediaType,
                  title: item.title,
                  posterPath: item.posterPath,
                  releaseDate: item.releaseDate,
                  rating: item.userScore ?? item.rating,
                  imdbRating: ratings?.imdbRating ?? null,
                  rottenTomatoes: ratings?.rottenTomatoes ?? null,
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function summarizeQuery(
  query: ReturnType<typeof parseQuery>,
  t: Awaited<ReturnType<typeof getTranslations>>
) {
  const parts: string[] = [];
  if (query.mediaType !== "any") parts.push(query.mediaType);
  if (query.includeGenres.length) parts.push(`+${query.includeGenres.join(", ")}`);
  if (query.excludeGenres.length) parts.push(`−${query.excludeGenres.join(", ")}`);
  if (query.yearMin || query.yearMax) {
    parts.push(`${query.yearMin ?? "…"}–${query.yearMax ?? "…"}`);
  }
  if (query.minTmdbRating != null) parts.push(`TMDB ≥ ${query.minTmdbRating}`);
  if (query.watched !== "any") parts.push(query.watched);
  if (query.rated !== "any") parts.push(query.rated);
  if (query.minUserRating != null) parts.push(`you ≥ ${query.minUserRating}`);
  return parts.length ? parts.join(" · ") : t("noFilters");
}
