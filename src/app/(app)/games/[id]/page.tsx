import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { detail, imageUrl } from "@/lib/sources/igdb";
import { cacheGame, type GameStatus } from "../actions";
import { GameCover } from "@/components/games/game-cover";
import { GameActions } from "@/components/games/game-actions";
import { GameProgressPanel } from "@/components/games/game-progress-panel";
import { isInDefaultList } from "@/lib/default-lists";
import { BackButton } from "@/components/nav/back-button";

export const dynamic = "force-dynamic";

export default async function GameDetailPage({ params }: { params: { id: string } }) {
  const igdbId = Number(params.id);
  if (!Number.isInteger(igdbId) || igdbId <= 0) notFound();
  const t = await getTranslations("games");
  const tc = await getTranslations("common");
  let game;
  try { game = await detail(igdbId); } catch { notFound(); }
  const cached = await cacheGame(game);
  const session = await auth();
  const [progress, inDefault] = session?.user?.id
    ? await Promise.all([
        prisma.gameProgress.findUnique({
          where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: cached.id } },
        }),
        isInDefaultList({ userId: session.user.id, kind: "game", mediaItemId: cached.id }),
      ])
    : [null, false];
  const releaseDate = game.first_release_date ? new Date(game.first_release_date * 1000).toLocaleDateString() : "—";
  const developers = game.involved_companies?.filter((item) => item.developer).map((item) => item.company.name) ?? [];
  const publishers = game.involved_companies?.filter((item) => item.publisher).map((item) => item.company.name) ?? [];
  return <article className="space-y-10"><div className="sticky top-2 z-10 -mx-1"><BackButton fallbackHref="/library?type=game" /></div><div className="grid gap-6 md:grid-cols-[220px_1fr] md:gap-10"><div className="poster-aspect overflow-hidden rounded-lg bg-ink-800 ring-1 ring-white/10 poster-shadow"><GameCover url={game.cover?.url} alt={game.name} /></div><div><p className="text-xs uppercase tracking-widest text-muted-foreground">{t("kind")} · {releaseDate}</p><h1 className="mt-2 font-serif text-4xl md:text-5xl">{game.name}</h1><div className="mt-4 flex flex-wrap gap-2 text-sm text-muted-foreground">{game.total_rating != null && <span>★ {(game.total_rating / 10).toFixed(1)}</span>}{game.genres?.map((genre) => <span key={genre.name} className="rounded-full bg-muted px-2 py-0.5 text-xs">{genre.name}</span>)}</div>{game.platforms?.length && <p className="mt-4 text-sm text-muted-foreground">{t("platforms")}: {game.platforms.map((item) => item.name).join(", ")}</p>}{developers.length > 0 && <p className="mt-2 text-sm text-muted-foreground">{t("developers")}: {developers.join(", ")}</p>}{publishers.length > 0 && <p className="mt-2 text-sm text-muted-foreground">{t("publishers")}: {publishers.join(", ")}</p>}{session?.user ? <div className="mt-6"><GameActions igdbId={igdbId} inWatchlist={inDefault} watched={progress?.status === "completed"} status={(progress?.status as GameStatus | undefined) ?? null} rating={progress?.rating ?? null} /></div> : <p className="mt-6 text-sm text-muted-foreground"><Link href="/sign-in" className="text-primary underline">{tc("signIn")}</Link> {t("signInToTrack")}</p>}</div></div>{game.summary && <section><h2 className="font-serif text-xl">{tc("overview")}</h2><p className="mt-2 max-w-4xl whitespace-pre-line leading-relaxed text-muted-foreground">{game.summary}</p></section>}{game.storyline && <section><h2 className="font-serif text-xl">{t("storyline")}</h2><p className="mt-2 max-w-4xl whitespace-pre-line leading-relaxed text-muted-foreground">{game.storyline}</p></section>}{session?.user?.id && <GameProgressPanel igdbId={igdbId} status={(progress?.status as GameStatus | undefined) ?? null} hoursPlayed={progress?.hoursPlayed ?? null} startedAt={progress?.startedAt ?? null} finishedAt={progress?.finishedAt ?? null} />}{game.screenshots?.length && <section><h2 className="font-serif text-xl">{t("screenshots")}</h2><div className="mt-3 flex snap-x gap-4 overflow-x-auto pb-3">{game.screenshots.map((shot, index) => { const src = imageUrl(shot.url, "t_screenshot_big"); return src ? <img key={`${shot.url}-${index}`} src={src} alt={`${game.name} screenshot ${index + 1}`} className="w-[520px] shrink-0 snap-start rounded-lg object-cover" /> : null; })}</div></section>}{game.videos?.length && <section><h2 className="font-serif text-xl">{t("videos")}</h2><div className="mt-3 grid gap-4 md:grid-cols-2">{game.videos.map((video) => <iframe key={video.video_id} src={`https://www.youtube-nocookie.com/embed/${video.video_id}`} title={`${game.name} video`} allowFullScreen className="aspect-video w-full rounded-lg border border-border" />)}</div></section>}</article>;
}
