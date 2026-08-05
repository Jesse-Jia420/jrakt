import Link from "next/link";
import Image from "next/image";
import { Sparkles, Star } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeStats } from "@/lib/stats";
import { getRecommendations, type DiscoverItem } from "@/lib/recommend";
import { tmdb, type TmdbMovie } from "@/lib/tmdb";
import {
  PosterCard,
  PosterRow,
  type PosterCardData,
} from "@/components/poster/poster-card";
import { Button } from "@/components/ui/button";
import { tmdbImage, formatYear } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DiscoverPage() {
  const session = await auth();
  if (!session?.user?.id) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="flex items-center gap-2 font-serif text-4xl">
            <Sparkles className="h-7 w-7 text-primary" />
            Discover
          </h1>
          <p className="mt-1 text-muted-foreground">
            "If you liked X, try Y" — powered by your own ratings.
          </p>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <h2 className="font-serif text-2xl">Sign in to see your Discover feed</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            We'll match films against the movies you've rated 8 or higher.
          </p>
          <Button asChild className="mt-6">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </div>
      </div>
    );
  }

  const userId = session.user.id;

  // Recommendations + stats (for "favorite decade") in parallel.
  const [items, history, ratings] = await Promise.all([
    getRecommendations(userId, 30).catch(() => [] as DiscoverItem[]),
    prisma.watchHistory.findMany({
      where: { userId },
      include: { mediaItem: true },
    }),
    prisma.rating.findMany({
      where: { userId },
      include: { mediaItem: true },
    }),
  ]);

  // --- Empty-state for new users with no loved movies yet -----------------
  if (items.length === 0) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="flex items-center gap-2 font-serif text-4xl">
            <Sparkles className="h-7 w-7 text-primary" />
            Discover
          </h1>
          <p className="mt-1 text-muted-foreground">
            "If you liked X, try Y" — powered by your own ratings.
          </p>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <h2 className="font-serif text-2xl">Rate a few films to get started</h2>
          <p className="mt-2 max-w-md mx-auto text-sm text-muted-foreground">
            Recommendations are built from movies you've rated{" "}
            <span className="font-medium text-foreground">8 or higher</span>.
            Head to the library and tap a few titles to teach us your taste.
          </p>
          <Button asChild className="mt-6">
            <Link href="/movies">Browse movies</Link>
          </Button>
        </div>
      </div>
    );
  }

  const [hero, ...rest] = items;

  // --- "By your favorite decade" section ---------------------------------
  const stats = computeStats(history, ratings);
  const favoriteDecade = stats.favoriteDecade; // e.g. "1990s"
  const favoriteYear = favoriteDecade
    ? Number(favoriteDecade.replace(/[^0-9]/g, "")) // "1990s" -> 1990
    : null;

  // Build a [start, end] window of years for that decade.
  const decadeWindow = favoriteYear
    ? { start: `${favoriteYear}-01-01`, end: `${favoriteYear + 9}-12-31` }
    : null;

  let decadeItems: PosterCardData[] = [];
  if (decadeWindow) {
    try {
      const res = await tmdb.discoverMovies({
        sort_by: "vote_average.desc",
        "vote_count.gte": 200,
        "primary_release_date.gte": decadeWindow.start,
        "primary_release_date.lte": decadeWindow.end,
        page: 1,
      });
      // Exclude anything already in the user's history so we don't re-suggest watched.
      const watchedTmdbIds = new Set<number>();
      for (const h of history) {
        if (h.mediaItem.mediaType === "movie") watchedTmdbIds.add(h.mediaItem.tmdbId);
      }
      const seenInFeed = new Set<number>(items.map((i) => i.tmdbId));
      decadeItems = (res.results as TmdbMovie[])
        .filter((m) => !watchedTmdbIds.has(Number(m.id)) && !seenInFeed.has(Number(m.id)))
        .slice(0, 20)
        .map((m) => ({
          tmdbId: Number(m.id),
          mediaType: "movie",
          title: m.title ?? m.name ?? "Untitled",
          posterPath: m.poster_path ?? null,
          releaseDate: m.release_date ?? m.first_air_date ?? null,
          rating: m.vote_average ?? null,
        }));
    } catch {
      // ignore — section will just show empty hint
    }
  }

  return (
    <div className="space-y-12">
      <header>
        <h1 className="flex items-center gap-2 font-serif text-4xl">
          <Sparkles className="h-7 w-7 text-primary" />
          Discover
        </h1>
        <p className="mt-1 text-muted-foreground">
          "If you liked X, try Y" — powered by your own ratings.
        </p>
      </header>

      {/* "Because you loved X" — top single recommendation */}
      <section className="space-y-3">
        <h2 className="font-serif text-2xl">Because you loved {hero.title.replace(/\s*\(\d{4}\)\s*$/, "")}…</h2>
        <HeroCard item={hero} />
      </section>

      {/* "More for you" — grid of remaining recommendations */}
      <PosterRow
        title="More for you"
        subtitle={`${items.length} picks based on the films you rated 8+`}
        items={rest.map((i) => ({
          tmdbId: i.tmdbId,
          mediaType: "movie",
          title: i.title,
          posterPath: i.posterPath,
          releaseDate: i.releaseDate,
          rating: i.rating,
        }))}
      />

      {/* "By your favorite decade" */}
      {favoriteDecade && (
        <PosterRow
          title={`From your favorite decade — the ${favoriteDecade}`}
          subtitle="Top-rated films from the era you watch most."
          items={decadeItems}
          emptyHint={`No additional titles found in the ${favoriteDecade}.`}
        />
      )}
    </div>
  );
}

function HeroCard({ item }: { item: DiscoverItem }) {
  const poster = tmdbImage(item.posterPath, "w500");
  return (
    <div className="grid gap-6 overflow-hidden rounded-lg border border-border bg-card md:grid-cols-[260px_1fr]">
      <div className="poster-aspect relative bg-ink-800 md:min-h-[260px]">
        {poster ? (
          <Image
            src={poster}
            alt={item.title}
            fill
            sizes="(max-width: 768px) 100vw, 260px"
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {item.title}
          </div>
        )}
      </div>
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
            <Sparkles className="h-3 w-3" />
            {item.matchScore}% match
          </span>
          {item.rating > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink-800 px-2.5 py-0.5 text-xs text-muted-foreground">
              <Star className="h-3 w-3 fill-accent text-accent" />
              {item.rating.toFixed(1)}
            </span>
          )}
        </div>
        <h3 className="font-serif text-2xl leading-tight">
          <Link href={`/movies/${item.tmdbId}`} className="hover:text-primary">
            {item.title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">{formatYear(item.releaseDate)}</p>
        {item.reasons.length > 0 && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {item.reasons.map((r, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1 w-1 flex-none rounded-full bg-primary" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="pt-2">
          <Button asChild>
            <Link href={`/movies/${item.tmdbId}`}>See details</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
