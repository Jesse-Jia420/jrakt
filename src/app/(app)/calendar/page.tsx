import Image from "next/image";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { auth } from "@/lib/auth";
import { getAllShowsCalendar, getMoviesCalendar, getMyShowsCalendar } from "@/lib/calendar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { tmdbImage } from "@/lib/utils";

export const dynamic = "force-dynamic";

function formatDayLabel(iso: string, locale: Locale) {
  const d = new Date(`${iso}T00:00:00.000Z`);
  return d.toLocaleDateString(dateLocale(locale), {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams?: { tab?: string };
}) {
  const session = await auth();
  const t = await getTranslations("calendar");
  const locale = (await getLocale()) as Locale;
  const tab =
    searchParams?.tab === "all" || searchParams?.tab === "movies"
      ? searchParams.tab
      : "my";

  const [myShows, allShows, movies] = await Promise.all([
    session?.user?.id ? getMyShowsCalendar(session.user.id, 14) : Promise.resolve(null),
    getAllShowsCalendar(14),
    getMoviesCalendar(30),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <p className="inline-flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
          <CalendarDays className="h-3.5 w-3.5" />
          {t("eyebrow")}
        </p>
        <h1 className="mt-2 font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <Tabs defaultValue={tab}>
        <TabsList>
          <TabsTrigger value="my">{t("tabMy")}</TabsTrigger>
          <TabsTrigger value="all">{t("tabAll")}</TabsTrigger>
          <TabsTrigger value="movies">{t("tabMovies")}</TabsTrigger>
        </TabsList>

        <TabsContent value="my" className="mt-6">
          {!session?.user?.id ? (
            <Empty text={t("signIn")} />
          ) : !myShows || myShows.days.length === 0 ? (
            <Empty text={t("emptyMy")} />
          ) : (
            <ShowTimeline days={myShows.days} locale={locale} formatDayLabel={formatDayLabel} />
          )}
        </TabsContent>

        <TabsContent value="all" className="mt-6">
          {allShows.days.length === 0 ? (
            <Empty text={t("emptyAll")} />
          ) : (
            <ShowTimeline days={allShows.days} locale={locale} formatDayLabel={formatDayLabel} />
          )}
        </TabsContent>

        <TabsContent value="movies" className="mt-6">
          {movies.days.length === 0 ? (
            <Empty text={t("emptyMovies")} />
          ) : (
            <ol className="space-y-8">
              {movies.days.map((day) => (
                <li key={day.date}>
                  <h2 className="sticky top-14 z-10 -mx-1 mb-3 bg-background/90 px-1 py-1 font-serif text-xl backdrop-blur">
                    {formatDayLabel(day.date, locale)}
                  </h2>
                  <ul className="space-y-2">
                    {day.movies.map((m) => {
                      const poster = tmdbImage(m.posterPath, "w185");
                      return (
                        <li key={m.tmdbId}>
                          <Link
                            href={`/movies/${m.tmdbId}`}
                            className="flex items-center gap-3 rounded-md border border-border/60 bg-card/40 p-2 transition-colors hover:bg-muted/40"
                          >
                            <div className="relative h-16 w-11 flex-none overflow-hidden rounded bg-ink-800">
                              {poster && (
                                <Image src={poster} alt="" fill sizes="44px" className="object-cover" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-medium">{m.title}</p>
                              <p className="text-xs text-muted-foreground">{t("release")}</p>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-card/40 p-10 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

function ShowTimeline({
  days,
  locale,
  formatDayLabel,
}: {
  days: Awaited<ReturnType<typeof getAllShowsCalendar>>["days"];
  locale: Locale;
  formatDayLabel: (iso: string, locale: Locale) => string;
}) {
  return (
    <ol className="space-y-8">
      {days.map((day) => (
        <li key={day.date}>
          <h2 className="sticky top-14 z-10 -mx-1 mb-3 bg-background/90 px-1 py-1 font-serif text-xl backdrop-blur">
            {formatDayLabel(day.date, locale)}
          </h2>
          <ul className="space-y-3">
            {day.shows.map((show) => {
              const poster = tmdbImage(show.posterPath, "w185");
              return (
                <li
                  key={show.tmdbId}
                  className="flex gap-3 rounded-md border border-border/60 bg-card/40 p-2"
                >
                  <Link
                    href={`/shows/${show.tmdbId}`}
                    className="relative h-20 w-14 flex-none overflow-hidden rounded bg-ink-800"
                  >
                    {poster && (
                      <Image src={poster} alt="" fill sizes="56px" className="object-cover" />
                    )}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link href={`/shows/${show.tmdbId}`} className="font-medium hover:underline">
                      {show.title}
                    </Link>
                    <ul className="mt-1 space-y-1">
                      {show.episodes.map((ep) => (
                        <li key={`${ep.seasonNumber}-${ep.episodeNumber}`}>
                          <Link
                            href={`/shows/${show.tmdbId}/seasons/${ep.seasonNumber}?highlight=${ep.episodeNumber}`}
                            className="text-sm text-muted-foreground hover:text-foreground"
                          >
                            S{ep.seasonNumber}E{ep.episodeNumber} · {ep.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}
