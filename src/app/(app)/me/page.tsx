import Link from "next/link";
import {
  Code2,
  Settings,
  CalendarDays,
  ChevronRight,
  ShieldAlert,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import { auth } from "@/lib/auth";
import { getMyShowsCalendar, getMoviesCalendar } from "@/lib/calendar";
import { getTranslations } from "next-intl/server";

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

  // Calendar is the only count-bearing card on this page now.
  const [myShowsCal, moviesCal] = await Promise.all([
    getMyShowsCalendar(userId, 14),
    getMoviesCalendar(60),
  ]);

  // calendar upcoming counts = sum of episode rows + movie releases inside
  // the cached window.
  const upcomingShowCount =
    myShowsCal?.days.reduce((sum, d) => sum + d.shows.reduce((s, sh) => s + sh.episodes.length, 0), 0) ?? 0;
  const upcomingMovieCount = moviesCal.days.reduce((sum, d) => sum + d.movies.length, 0);
  const upcomingCount = upcomingShowCount + upcomingMovieCount;

  const cards: CardSpec[] = [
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
      href: "/settings/account",
      icon: ShieldAlert,
      label: t("sections.account"),
      body: t("accountBody"),
    },
    {
      href: "/settings/widget",
      icon: Smartphone,
      label: t("sections.widget"),
      body: t("widgetBody"),
    },
  ];

  const counts: Record<string, number | string> = {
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
      </section>
    </div>
  );
}
