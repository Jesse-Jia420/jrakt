import Link from "next/link";
import {
  ListChecks,
  Play,
  BarChart3,
  Image as ImageIcon,
  Code2,
  Settings,
  Sparkles,
  CalendarDays,
  ListPlus,
  ChevronRight,
  Bug,
  Smartphone,
  History as HistoryIcon,
  Gamepad2,
  BookOpen,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getUnifiedUpNext } from "@/lib/feed";
import { getMyShowsCalendar, getMoviesCalendar } from "@/lib/calendar";
import { getTranslations } from "next-intl/server";
import { excludeInProgressStatus } from "@/lib/status";

export const dynamic = "force-dynamic";

interface CardSpec {
  href: string;
  icon: LucideIcon;
  label: string;       // i18n key
  body: string;        // i18n key
  countLabel?: string; // i18n key for "how many X"
}

export default async function MePage() {
  const session = await auth();
  const t = await getTranslations("me");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const userId = session.user.id;

  // Pull counts in parallel — match the queries each section uses elsewhere,
  // don't refactor them.
  const [
    watchlistCount,
    upNextItems,
    historyCount,
    ratingsCount,
    listsCount,
    dynamicListsCount,
    myShowsCal,
    moviesCal,
  ] = await Promise.all([
    prisma.listEntry.count({ where: { customList: { userId, isDefault: true } } }),
    getUnifiedUpNext(userId, 200),
    prisma.watchHistory.count({
      where: { userId, status: excludeInProgressStatus() },
    }),
    prisma.rating.count({ where: { userId } }),
    prisma.customList.count({ where: { userId } }),
    prisma.dynamicList.count({ where: { userId } }),
    getMyShowsCalendar(userId, 14),
    getMoviesCalendar(60),
  ]);

  // calendar upcoming counts = sum of episode rows + movie releases inside
  // the cached window.
  const upcomingShowCount =
    myShowsCal?.days.reduce((sum, d) => sum + d.shows.reduce((s, sh) => s + sh.episodes.length, 0), 0) ?? 0;
  const upcomingMovieCount = moviesCal.days.reduce((sum, d) => sum + d.movies.length, 0);

  const totalLists = listsCount + dynamicListsCount;
  const upcomingCount = upcomingShowCount + upcomingMovieCount;

  const cards: CardSpec[] = [
    {
      href: "/watchlist",
      icon: ListChecks,
      label: t("sections.watchlist"),
      body: t("watchlistBody"),
    },
    {
      href: "/anticipated",
      icon: Clock,
      label: t("sections.anticipated"),
      body: t("anticipatedBody"),
    },
    {
      href: "/up-next",
      icon: Play,
      label: t("sections.upNext"),
      body: t("upNextBody"),
    },
    {
      href: "/history?type=movie",
      icon: HistoryIcon,
      label: t("sections.watchHistory"),
      body: t("watchHistoryBody"),
    },
    {
      href: "/history?type=game",
      icon: Gamepad2,
      label: t("sections.gameHistory"),
      body: t("gameHistoryBody"),
    },
    {
      href: "/history?type=book",
      icon: BookOpen,
      label: t("sections.readHistory"),
      body: t("readHistoryBody"),
    },
    {
      href: "/stats",
      icon: BarChart3,
      label: t("sections.stats"),
      body: t("statsBody"),
    },
    {
      href: "/me/top100",
      icon: ImageIcon,
      label: t("sections.posterWall"),
      body: t("posterWallBody"),
    },
    {
      href: "/lists",
      icon: ListPlus,
      label: t("sections.lists"),
      body: t("listsBody"),
    },
    {
      href: "/discover",
      icon: Sparkles,
      label: t("sections.discover"),
      body: t("discoverBody"),
    },
    {
      href: "/calendar",
      icon: CalendarDays,
      label: t("sections.calendar"),
      body: t("calendarBody"),
    },
    {
      href: "/docs/api",
      icon: Code2,
      label: t("sections.api"),
      body: t("apiBody"),
    },
    {
      href: "/settings",
      icon: Settings,
      label: t("sections.settings"),
      body: t("settingsBody"),
    },
    {
      href: "/settings/widget",
      icon: Smartphone,
      label: t("sections.widget"),
      body: t("widgetBody"),
    },
  ];

  // Debug tile — visually distinct (yellow/amber) so it's obviously a dev
  // tool, not a regular personal-section link.
  const debugCard = {
    href: "/debug/jellyfin",
    label: t("sections.jellyfinDebug"),
    body: t("jellyfinDebugBody"),
  };

  const counts: Record<string, number | string> = {
    "/watchlist": t("countItems", { count: watchlistCount }),
    "/up-next": t("countItems", { count: upNextItems.length }),
    "/stats": t("countItems", { count: historyCount }),
    "/me/top100": t("countItems", { count: ratingsCount }),
    "/lists": t("countItems", { count: totalLists }),
    "/calendar": t("countItems", { count: upcomingCount }),
  };

  return (
    <div className="min-w-0 space-y-8 overflow-x-clip">
      <header className="min-w-0">
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      {/* minmax(0,1fr) via min-w-0 on items: default grid min-width:auto
          was sizing the column to the flex card's max-content (~445px) and
          blowing out the viewport on narrow phones. */}
      <section className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(({ href, icon: Icon, label, body }) => (
          <Link
            key={href}
            href={href}
            className="group flex min-w-0 items-center gap-4 rounded-lg border border-border bg-card p-5 transition-colors hover:bg-card/70"
          >
            <div className="flex h-11 w-11 flex-none items-center justify-center rounded-md bg-primary/10 text-primary">
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate font-serif text-xl">{label}</h2>
              <p className="truncate text-xs text-muted-foreground">
                {counts[href] ?? body}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 flex-none text-muted-foreground group-hover:text-foreground" />
          </Link>
        ))}
        <Link
          href={debugCard.href}
          className="group flex min-w-0 items-center gap-4 rounded-lg border border-yellow-500/40 bg-yellow-500/5 p-5 transition-colors hover:bg-yellow-500/10"
        >
          <div className="flex h-11 w-11 flex-none items-center justify-center rounded-md bg-yellow-500/15 text-yellow-300">
            <Bug className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-serif text-xl">{debugCard.label}</h2>
            <p className="truncate text-xs text-muted-foreground">{debugCard.body}</p>
          </div>
          <ChevronRight className="h-4 w-4 flex-none text-muted-foreground group-hover:text-yellow-300" />
        </Link>
      </section>
    </div>
  );
}
