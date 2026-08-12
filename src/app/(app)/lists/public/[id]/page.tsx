import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { PosterCard } from "@/components/poster/poster-card";
import { ArrowLeft, Globe } from "lucide-react";
import { enrichManyWithRatings } from "@/lib/ratings";

export const dynamic = "force-dynamic";

export default async function PublicListPage({
  params,
}: {
  params: { id: string };
}) {
  const session = await auth();
  const t = await getTranslations("lists");
  const tc = await getTranslations("common");
  const list = await prisma.customList.findUnique({
    where: { id: params.id },
    include: {
      user: { select: { id: true, name: true, username: true } },
      entries: {
        orderBy: { position: "asc" },
        include: { mediaItem: true },
      },
    },
  });
  if (!list) notFound();
  if (!list.isPublic && list.userId !== session?.user?.id) notFound();

  const isOwner = session?.user?.id === list.userId;

  // Same enrichment as /lists/[id] — IMDb + RT pills on movie/tv rows.
  // Public lists are read-only and (per the user's OMDB quota note)
  // usually small, so we enrich the whole subset.
  const ratingsByTmdb = new Map<number, { imdbRating: string | null; rottenTomatoes: string | null }>();
  {
    const subset = list.entries.filter(
      (e): e is typeof e & { mediaItem: { tmdbId: number; mediaType: "movie" | "tv" } } =>
        e.mediaItem.tmdbId != null &&
        (e.mediaItem.mediaType === "movie" || e.mediaItem.mediaType === "tv")
    );
    const enriched = await enrichManyWithRatings(
      subset.map((e) => ({
        tmdbId: e.mediaItem.tmdbId,
        mediaType: e.mediaItem.mediaType,
        rating: e.mediaItem.rating,
        imdbRating: null,
        rottenTomatoes: null,
      }))
    );
    enriched.forEach((row, i) => {
      ratingsByTmdb.set(subset[i].mediaItem.tmdbId, {
        imdbRating: row.imdbRating ?? null,
        rottenTomatoes: row.rottenTomatoes ?? null,
      });
    });
  }

  return (
    <div className="space-y-6">
      <Link
        href={isOwner ? `/lists/${list.id}` : "/"}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {isOwner ? t("backToList") : tc("back")}
      </Link>

      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                <Globe className="h-3 w-3" /> {t("publicList")}
              </span>
            </div>
            <h1 className="mt-2 font-serif text-4xl">{list.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("curatedBy")}{" "}
              <span className="font-medium text-foreground">
                {list.user.name ?? list.user.username ?? "Someone"}
              </span>
              {" · "}
              {t(list.entries.length === 1 ? "itemCount" : "itemCountPlural", { count: list.entries.length })}
            </p>
            {list.description && (
              <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
                {list.description}
              </p>
            )}
          </div>
        </div>
      </header>

      {list.entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <p className="text-sm text-muted-foreground">
            {t("publicEmpty")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 md:grid-cols-4 lg:grid-cols-6">
          {list.entries.map((e) => {
            const ratings =
              e.mediaItem.tmdbId != null ? ratingsByTmdb.get(e.mediaItem.tmdbId) : undefined;
            return (
              <PosterCard
                key={e.id}
                item={{
                  tmdbId: e.mediaItem.tmdbId ?? 0,
                  mediaType: e.mediaItem.mediaType as "movie" | "tv",
                  title: e.mediaItem.title,
                  posterPath: e.mediaItem.posterPath,
                  releaseDate: e.mediaItem.releaseDate,
                  rating: e.mediaItem.rating,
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
