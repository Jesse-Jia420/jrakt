import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import Link from "next/link";
import {
  Film,
  Tv,
  Sparkle,
  BookOpen,
  BookText,
  Gamepad2,
  type LucideIcon,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { excludeInProgressStatus } from "@/lib/status";

export interface LibraryTypeSummary {
  movie: number;
  tv: number;
  anime: number;
  manga: number;
  book: number;
  game: number;
}

const TYPES: Array<{
  key: keyof LibraryTypeSummary;
  href: string;
  icon: LucideIcon;
  iconBg: string;
}> = [
  { key: "movie", href: "/library?type=movie", icon: Film, iconBg: "bg-blue-500/15 text-blue-300" },
  { key: "tv", href: "/library?type=tv", icon: Tv, iconBg: "bg-violet-500/15 text-violet-300" },
  { key: "anime", href: "/library?type=anime", icon: Sparkle, iconBg: "bg-pink-500/15 text-pink-300" },
  { key: "manga", href: "/library?type=manga", icon: BookOpen, iconBg: "bg-amber-500/15 text-amber-300" },
  { key: "book", href: "/library?type=book", icon: BookText, iconBg: "bg-emerald-500/15 text-emerald-300" },
  { key: "game", href: "/library?type=game", icon: Gamepad2, iconBg: "bg-rose-500/15 text-rose-300" },
];

/**
 * Library "all types" overview — a tile grid that links to each type page
 * under `/library?type=…`. Counts are best-effort, derived from the user's
 * local history / progress tables.
 */
export default async function LibraryOverview() {
  const session = await auth();
  const t = await getTranslations("library");

  const userId = session?.user?.id;
  let summary: LibraryTypeSummary = {
    movie: 0,
    tv: 0,
    anime: 0,
    manga: 0,
    book: 0,
    game: 0,
  };

  if (userId) {
    const [tvShows, epAnime, manga, book, game] = await Promise.all([
      prisma.watchHistory.findMany({
        where: {
          userId,
          status: excludeInProgressStatus(),
          mediaItem: { mediaType: "tv" },
        },
        select: { mediaItemId: true },
        distinct: ["mediaItemId"],
      }),
      prisma.episodeProgress.findMany({
        where: {
          userId,
          seasonNumber: 0,
          status: excludeInProgressStatus(),
        },
        select: { mediaItemId: true },
        distinct: ["mediaItemId"],
      }),
      prisma.mangaProgress.findMany({
        where: { userId },
        select: { mediaItemId: true },
        distinct: ["mediaItemId"],
      }),
      prisma.bookProgress.findMany({
        where: { userId },
        select: { mediaItemId: true },
      }),
      prisma.gameProgress.findMany({
        where: { userId },
        select: { mediaItemId: true },
      }),
    ]);
    // movie count is the most useful signal — total movies watched
    const movieRows = await prisma.watchHistory.count({
      where: {
        userId,
        status: excludeInProgressStatus(),
        mediaItem: { mediaType: "movie" },
      },
    });
    summary.movie = movieRows;
    summary.tv = tvShows.length;
    summary.anime = epAnime.length;
    summary.manga = manga.length;
    summary.book = book.length;
    summary.game = game.length;
  }

  return (
    <div className="min-w-0 space-y-8 overflow-x-hidden">
      <header className="min-w-0">
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>
      <section className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
        {TYPES.map(({ key, href, icon: Icon, iconBg }) => (
          <Link
            key={key}
            href={href}
            className="group flex min-w-0 items-center gap-4 rounded-lg border border-border bg-card p-5 transition-colors hover:bg-card/70"
          >
            <div className={`flex h-12 w-12 flex-none items-center justify-center rounded-md ${iconBg}`}>
              <Icon className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-serif text-xl">
                {t(`typeNames.${key}`)}
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                {userId ? (
                  <>
                    {summary[key]} {t("trackedLabel")}
                  </>
                ) : (
                  t("signInPrompt")
                )}
              </p>
            </div>
          </Link>
        ))}
      </section>
    </div>
  );
}
