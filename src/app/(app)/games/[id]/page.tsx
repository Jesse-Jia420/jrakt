import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { parseMediaItemExtras } from "@/lib/cache/media-item-extras";
import { loadMediaItemCredits } from "@/lib/person-cache";
import { GameCover } from "@/components/games/game-cover";
import { GameActions } from "@/components/games/game-actions";
import { GameProgressPanel } from "@/components/games/game-progress-panel";
import { AuthorRow } from "@/components/media/author-row";
import { isInDefaultList } from "@/lib/default-lists";
import type { GameStatus } from "../actions";

export const dynamic = "force-dynamic";

export default async function GameDetailPage({ params }: { params: { id: string } }) {
  const igdbId = Number(params.id);
  if (!Number.isInteger(igdbId) || igdbId <= 0) notFound();
  const t = await getTranslations("games");
  const tc = await getTranslations("common");

  // Local-first read: prefer the cached MediaItem; only hit IGDB on miss.
  // Game-specific extras (platforms, storyline, involved_companies,
  // screenshots, videos) live in MediaItem.metadata.
  const { item: local } = await getOrFetchMediaItem("igdb", String(igdbId), "game");
  if (!local) notFound();
  const extras = parseMediaItemExtras(local);

  const session = await auth();
  const [progress, inDefault] = session?.user?.id
    ? await Promise.all([
        prisma.gameProgress.findUnique({
          where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
        }),
        isInDefaultList({ userId: session.user.id, kind: "game", mediaItemId: local.id }),
      ])
    : [null, false];

  // Pull cast & crew from local Credit cache. Best-effort: a Credit fetch
  // failure shouldn't break the page render.
  let credits: Awaited<ReturnType<typeof loadMediaItemCredits>> = [];
  try {
    credits = await loadMediaItemCredits(local.id);
  } catch {
    credits = [];
  }

  // Localised "first release" date. The cached `releaseDate` is an ISO
  // string; falling back to "—" mirrors the prior upstream behaviour when
  // a game hasn't announced a date yet.
  const releaseDate = local.releaseDate
    ? new Date(local.releaseDate).toLocaleDateString()
    : "—";
  const developers = extras.companies
    .filter((c) => c.developer)
    .map((c) => c.company.name);
  const publishers = extras.companies
    .filter((c) => c.publisher)
    .map((c) => c.company.name);

  return (
    <article className="space-y-8">
      {/* Hero — same chrome as /movies/[id] and /shows/[id]: grid with a
          200px poster column on md+, full-width stacked on mobile. The
          previous 220px / rounded-lg variant was visually heavier than
          the other two media-type pages and stuck out of the row. */}
      <div className="grid gap-6 md:grid-cols-[200px_1fr] md:gap-8">
        <div className="poster-aspect relative mx-auto w-40 overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/10 poster-shadow sm:mx-0 sm:w-48 md:w-full">
          <GameCover url={local.posterPath} alt={local.title} />
        </div>
        <div>
          <p className="text-xs uppercase tracking-widest text-muted-foreground">
            {t("kind")} · {releaseDate}
          </p>
          <h1 className="mt-2 font-serif text-4xl md:text-5xl">{local.title}</h1>
          <div className="mt-4 flex flex-wrap gap-2 text-sm text-muted-foreground">
            {local.rating != null && local.rating > 0 && (
              <span>★ {local.rating.toFixed(1)}</span>
            )}
            {extras.genres.map((genre) => (
              <span key={genre} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                {genre}
              </span>
            ))}
          </div>
          {extras.platforms.length > 0 && (
            <p className="mt-4 text-sm text-muted-foreground">
              {t("platforms")}: {extras.platforms.join(", ")}
            </p>
          )}
          {developers.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("developers")}: {developers.join(", ")}
            </p>
          )}
          {publishers.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {t("publishers")}: {publishers.join(", ")}
            </p>
          )}
          {session?.user ? (
            <div className="mt-6">
              <GameActions
                igdbId={igdbId}
                inWatchlist={inDefault}
                watched={progress?.status === "completed"}
                status={(progress?.status as GameStatus | undefined) ?? null}
                rating={progress?.rating ?? null}
              />
            </div>
          ) : (
            <p className="mt-6 text-sm text-muted-foreground">
              <Link href="/sign-in" className="text-primary underline">
                {tc("signIn")}
              </Link>{" "}
              {t("signInToTrack")}
            </p>
          )}
        </div>
      </div>

      {local.overview && (
        <section>
          <h2 className="font-serif text-xl">{tc("overview")}</h2>
          <p className="mt-2 max-w-4xl whitespace-pre-line leading-relaxed text-muted-foreground">
            {local.overview}
          </p>
        </section>
      )}

      {credits.length > 0 && (
        <AuthorRow
          credits={credits}
          labels={{
            sectionTitle: tc("castAndCrew"),
            director: tc("director"),
            actor: tc("actor"),
            writer: tc("writer"),
            more: tc("more"),
          }}
        />
      )}

      {extras.storyline && (
        <section>
          <h2 className="font-serif text-xl">{t("storyline")}</h2>
          <p className="mt-2 max-w-4xl whitespace-pre-line leading-relaxed text-muted-foreground">
            {extras.storyline}
          </p>
        </section>
      )}

      {session?.user?.id && (
        <GameProgressPanel
          igdbId={igdbId}
          status={(progress?.status as GameStatus | undefined) ?? null}
          hoursPlayed={progress?.hoursPlayed ?? null}
          startedAt={progress?.startedAt ?? null}
          finishedAt={progress?.finishedAt ?? null}
        />
      )}

      {extras.screenshots.length > 0 && (
        <section>
          <h2 className="font-serif text-xl">{t("screenshots")}</h2>
          <div className="mt-3 flex snap-x gap-4 overflow-x-auto pb-3">
            {extras.screenshots.map((src, index) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${src}-${index}`}
                src={src}
                alt={`${local.title} screenshot ${index + 1}`}
                className="w-[520px] shrink-0 snap-start rounded-lg object-cover"
              />
            ))}
          </div>
        </section>
      )}

      {extras.videos.length > 0 && (
        <section>
          <h2 className="font-serif text-xl">{t("videos")}</h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {extras.videos.map((video) => (
              <iframe
                key={video.video_id}
                src={`https://www.youtube-nocookie.com/embed/${video.video_id}`}
                title={`${local.title} video`}
                allowFullScreen
                className="aspect-video w-full rounded-lg border border-border"
              />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}