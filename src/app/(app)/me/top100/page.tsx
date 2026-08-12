import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PosterRow, type PosterCardData } from "@/components/poster/poster-card";
import { getTranslations } from "next-intl/server";
import { Sparkles } from "lucide-react";
import { tmdbImage } from "@/lib/utils";
import { enrichManyWithRatings } from "@/lib/ratings";

export const dynamic = "force-dynamic";

const MAX_TOP = 100;

function safeGenres(genres: string | null | undefined): string[] {
  if (!genres) return [];
  try {
    const parsed = JSON.parse(genres);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function hashColor(userId: string): [string, string] {
  // Deterministic two-tone gradient from a userId hash. Stable across
  // renders so the poster looks the same every time the user revisits.
  let h = 0;
  for (let i = 0; i < userId.length; i++) {
    h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  }
  const h1 = h % 360;
  const h2 = (h1 + 35) % 360;
  return [
    `hsl(${h1}deg 65% 18%)`,
    `hsl(${h2}deg 70% 42%)`,
  ];
}

function formatHours(min: number, unit: string): string {
  const hours = Math.round(min / 60);
  return `${hours} ${unit}`;
}

export default async function Top100Page() {
  const session = await auth();
  const t = await getTranslations("meTop100");
  const tCommon = await getTranslations("common");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const userId = session.user.id;

  const [ratingsRaw, user] = await Promise.all([
    prisma.rating.findMany({
      where: { userId, score: { gte: 1 } },
      include: { mediaItem: true },
      orderBy: [{ score: "desc" }, { ratedAt: "desc" }],
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, username: true },
    }),
  ]);

  // Filter to movies only, take top 100.
  const movieRatings = ratingsRaw
    .filter((r) => r.mediaItem.mediaType === "movie")
    .slice(0, MAX_TOP);

  if (movieRatings.length === 0) {
    return (
      <div className="space-y-8">
        <header>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-muted-foreground">{t("subtitle", { count: 0 })}</p>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      </div>
    );
  }

  const top4 = movieRatings.slice(0, 4);
  const total = movieRatings.length;
  const avg =
    movieRatings.reduce((sum, r) => sum + r.score, 0) / movieRatings.length;
  const highest = movieRatings.reduce((a, b) => (a.score >= b.score ? a : b));
  const lowest = movieRatings.reduce((a, b) => (a.score <= b.score ? a : b));

  const oldestEntry = movieRatings.reduce((a, b) => {
    const ay = a.mediaItem.year ?? 9999;
    const by = b.mediaItem.year ?? 9999;
    return ay <= by ? a : b;
  });
  const newestEntry = movieRatings.reduce((a, b) => {
    const ay = a.mediaItem.year ?? 0;
    const by = b.mediaItem.year ?? 0;
    return ay >= by ? a : b;
  });

  // Decade distribution.
  const decadeCounts = new Map<string, number>();
  for (const r of movieRatings) {
    const y = r.mediaItem.year;
    if (y == null) continue;
    const decade = `${Math.floor(y / 10) * 10}s`;
    decadeCounts.set(decade, (decadeCounts.get(decade) ?? 0) + 1);
  }
  const topDecade =
    [...decadeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";

  // Genre distribution.
  const genreCounts = new Map<string, number>();
  for (const r of movieRatings) {
    for (const g of safeGenres(r.mediaItem.genres)) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }
  }
  const topGenres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const runtimeMin = movieRatings.reduce(
    (sum, r) => sum + (r.mediaItem.runtime ?? 0),
    0
  );
  const lovedCount = movieRatings.filter((r) => r.score >= 8).length;
  const lovedPct = Math.round((lovedCount / total) * 100);

  // Each Top-100 row is a movie/tv the user has personally rated. The
  // Home Top-100 wall already does `enrichManyWithRatings`; we mirror that
  // here so the user's own Top-100 page shows IMDb + RT alongside the
  // personal Star. List is bounded at 100 → safe to enrich everything.
  const enrichedTop100 = await enrichManyWithRatings(
    movieRatings
      .filter((r) => r.mediaItem.tmdbId != null)
      .map((r) => ({
        tmdbId: r.mediaItem.tmdbId!,
        mediaType: r.mediaItem.mediaType === "tv" ? ("tv" as const) : ("movie" as const),
        rating: r.score,
        imdbRating: null,
        rottenTomatoes: null,
      }))
  );
  const ratingsByTmdb = new Map<number, { imdbRating: string | null; rottenTomatoes: string | null }>();
  enrichedTop100.forEach((row) => {
    ratingsByTmdb.set(row.tmdbId, {
      imdbRating: row.imdbRating ?? null,
      rottenTomatoes: row.rottenTomatoes ?? null,
    });
  });

  const posterItems: PosterCardData[] = movieRatings.map((r) => {
    const ratings = r.mediaItem.tmdbId != null ? ratingsByTmdb.get(r.mediaItem.tmdbId) : undefined;
    return {
      tmdbId: r.mediaItem.tmdbId,
      mediaType: r.mediaItem.mediaType === "tv" ? "tv" : "movie",
      title: r.mediaItem.title,
      posterPath: r.mediaItem.posterPath,
      localPosterPath: r.mediaItem.localPosterPath ?? null,
      releaseDate: r.mediaItem.releaseDate,
      rating: r.score,
      isPersonalRating: true,
      imdbRating: ratings?.imdbRating ?? null,
      rottenTomatoes: ratings?.rottenTomatoes ?? null,
    };
  });

  // Poster SVG.
  const [bgA, bgB] = hashColor(userId);
  const top4Urls = top4.map((r) =>
    r.mediaItem.localPosterPath
      ? `/api/image/${r.mediaItem.localPosterPath}`
      : tmdbImage(r.mediaItem.posterPath, "w342")
  );
  const siteName = tCommon("siteName");
  const displayName = user?.name?.trim() || user?.username || siteName;
  const posterAlt = t("posterAlt", { name: displayName });

  const poster = (
    <svg
      viewBox="0 0 400 600"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={posterAlt}
      className="absolute inset-0 h-full w-full"
    >
      <defs>
        <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={bgA} />
          <stop offset="100%" stopColor={bgB} />
        </linearGradient>
        <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(0,0,0,0.65)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0)" />
        </linearGradient>
        <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(0,0,0,0)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.75)" />
        </linearGradient>
      </defs>

      {/* Background */}
      <rect width="400" height="600" fill="url(#bgGrad)" />

      {/* Top fade for logo row */}
      <rect width="400" height="120" fill="url(#topFade)" />
      {/* Bottom fade for typography */}
      <rect y="380" width="400" height="220" fill="url(#bottomFade)" />

      {/* Logo row */}
      <g transform="translate(20 30)">
        <circle cx="14" cy="14" r="13" fill="none" stroke="white" strokeWidth="1.5" />
        <text
          x="14"
          y="19"
          textAnchor="middle"
          fontSize="14"
          fontFamily="ui-serif, Georgia, serif"
          fill="white"
        >
          j
        </text>
        <text
          x="36"
          y="20"
          fontSize="15"
          fontFamily="ui-serif, Georgia, serif"
          fill="white"
          letterSpacing="0.05em"
        >
          {siteName}
        </text>
      </g>

      {/* 2x2 collage of top 4 posters */}
      <g transform="translate(40 110)">
        <clipPath id="tl">
          <rect x="0" y="0" width="148" height="200" rx="6" />
        </clipPath>
        <clipPath id="tr">
          <rect x="172" y="0" width="148" height="200" rx="6" />
        </clipPath>
        <clipPath id="bl">
          <rect x="0" y="216" width="148" height="200" rx="6" />
        </clipPath>
        <clipPath id="br">
          <rect x="172" y="216" width="148" height="200" rx="6" />
        </clipPath>

        {[top4Urls[0], top4Urls[1], top4Urls[2], top4Urls[3]].map((url, i) => {
          const positions = [
            { x: 0, y: 0, w: 148, h: 200, id: "tl" },
            { x: 172, y: 0, w: 148, h: 200, id: "tr" },
            { x: 0, y: 216, w: 148, h: 200, id: "bl" },
            { x: 172, y: 216, w: 148, h: 200, id: "br" },
          ];
          const p = positions[i];
          return url ? (
            <image
              key={i}
              href={url}
              x={p.x}
              y={p.y}
              width={p.w}
              height={p.h}
              preserveAspectRatio="xMidYMid slice"
              clipPath={`url(#${p.id})`}
            />
          ) : (
            <rect
              key={i}
              x={p.x}
              y={p.y}
              width={p.w}
              height={p.h}
              fill="rgba(255,255,255,0.08)"
              clipPath={`url(#${p.id})`}
            />
          );
        })}

        {/* Rank badges */}
        {[0, 1, 2, 3].map((i) => {
          const positions = [
            { x: 6, y: 6 },
            { x: 178, y: 6 },
            { x: 6, y: 222 },
            { x: 178, y: 222 },
          ];
          const p = positions[i];
          return (
            <g key={`rank-${i}`} transform={`translate(${p.x + 12} ${p.y + 22})`}>
              <circle r="14" fill="rgba(0,0,0,0.65)" />
              <text
                textAnchor="middle"
                y="5"
                fontSize="14"
                fontFamily="ui-monospace, SFMono-Regular, monospace"
                fill="white"
              >
                #{i + 1}
              </text>
            </g>
          );
        })}
      </g>

      {/* Title block */}
      <g transform="translate(0 480)">
        <text
          x="200"
          y="0"
          textAnchor="middle"
          fontSize="34"
          fontFamily="ui-serif, Georgia, serif"
          fill="white"
          fontWeight="700"
          letterSpacing="0.02em"
        >
          MY TOP 100
        </text>
        <text
          x="200"
          y="28"
          textAnchor="middle"
          fontSize="13"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          fill="rgba(255,255,255,0.85)"
          letterSpacing="0.08em"
        >
          {displayName.toUpperCase()}
        </text>
        <text
          x="200"
          y="58"
          textAnchor="middle"
          fontSize="11"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          fill="rgba(255,255,255,0.6)"
          letterSpacing="0.2em"
        >
          {t("posterSubtitle").toUpperCase()}
        </text>
      </g>
    </svg>
  );

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle", { count: total })}</p>
      </header>

      <section className="grid gap-6 md:grid-cols-[280px_1fr]">
        {/* Custom poster */}
        <div className="poster-aspect relative overflow-hidden rounded-lg bg-ink-900 ring-1 ring-white/10 poster-shadow">
          {poster}
        </div>

        {/* Stats panel */}
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h2 className="font-serif text-xl">{t("statsTitle")}</h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Kpi
              label={t("kpiAvgRating")}
              value={avg.toFixed(1)}
              sub="/10"
            />
            <Kpi
              label={t("kpiHighest")}
              value={`${highest.score}/10`}
              sub={t("kpiHighestSub", { title: highest.mediaItem.title })}
            />
            <Kpi
              label={t("kpiLowest")}
              value={`${lowest.score}/10`}
              sub={t("kpiLowestSub", { title: lowest.mediaItem.title })}
            />
            <Kpi
              label={t("kpiOldest")}
              value={`${oldestEntry.mediaItem.year ?? "—"}`}
              sub={t("kpiOldestSub", {
                title: oldestEntry.mediaItem.title,
                year: String(oldestEntry.mediaItem.year ?? ""),
              })}
            />
            <Kpi
              label={t("kpiNewest")}
              value={`${newestEntry.mediaItem.year ?? "—"}`}
              sub={t("kpiNewestSub", {
                title: newestEntry.mediaItem.title,
                year: String(newestEntry.mediaItem.year ?? ""),
              })}
            />
            <Kpi
              label={t("kpiTopDecade")}
              value={topDecade}
            />
            <Kpi
              label={t("kpiTopGenre")}
              value={topGenres[0]?.[0] ?? "—"}
              sub={
                topGenres.length > 1
                  ? topGenres
                      .slice(0, 3)
                      .map(([g, n]) => `${g} (${n})`)
                      .join(" · ")
                  : ""
              }
            />
            <Kpi
              label={t("kpiRuntime")}
              value={
                runtimeMin > 0
                  ? formatHours(runtimeMin, t("kpiRuntimeUnit"))
                  : "—"
              }
            />
            <Kpi
              label={t("kpiLovedPct")}
              value={`${lovedPct}%`}
              sub={`${lovedCount} / ${total}`}
            />
          </div>
        </div>
      </section>

      <section>
        <PosterRow
          title={t("gridTitle")}
          items={posterItems}
          emptyHint={t("empty")}
        />
      </section>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 font-serif text-2xl">{value}</p>
      {sub ? (
        <p className="mt-1 truncate text-xs text-muted-foreground" title={sub}>
          {sub}
        </p>
      ) : null}
    </div>
  );
}