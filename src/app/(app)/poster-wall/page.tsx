import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PosterWallGrid, type WallItem } from "@/components/poster/poster-wall-grid";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

export default async function PosterWallPage({
  searchParams,
}: {
  searchParams: { sort?: string };
}) {
  const session = await auth();
  const t = await getTranslations("posterWall");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const sort = searchParams.sort ?? "rating";
  const ratings = await prisma.rating.findMany({
    where: { userId: session.user.id },
    include: { mediaItem: true },
  });
  const items: WallItem[] = ratings.map((r) => ({
    tmdbId: r.mediaItem.tmdbId,
    mediaType: r.mediaItem.mediaType as "movie" | "tv",
    title: r.mediaItem.title,
    posterPath: r.mediaItem.posterPath,
    releaseDate: r.mediaItem.releaseDate,
    rating: r.score,
  }));

  if (sort === "title") items.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === "year") items.sort((a, b) => (b.releaseDate ?? "").localeCompare(a.releaseDate ?? ""));
  else items.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-muted-foreground">{t("subtitle", { count: items.length })}</p>
        </div>
        <div className="flex gap-1 rounded-md bg-muted p-1 text-sm">
          {[
            { k: "rating", l: t("sortByRating") },
            { k: "year", l: t("sortByYear") },
            { k: "title", l: t("sortAlpha") },
          ].map((o) => (
            <a
              key={o.k}
              href={`?sort=${o.k}`}
              className={`rounded-sm px-3 py-1 ${sort === o.k ? "bg-background shadow-sm" : "text-muted-foreground"}`}
            >
              {o.l}
            </a>
          ))}
        </div>
      </header>
      <PosterWallGrid items={items} />
    </div>
  );
}