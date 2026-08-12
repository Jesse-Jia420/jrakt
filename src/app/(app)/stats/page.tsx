import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeStats } from "@/lib/stats";
import { getUnifiedStats } from "@/lib/feed";
import { getTranslations } from "next-intl/server";
import { StatsCharts } from "@/components/stats/stats-charts";
import { TypeBreakdown } from "@/components/stats/type-breakdown";
import { excludeInProgressStatus } from "@/lib/status";

export default async function StatsPage() {
  const session = await auth();
  const t = await getTranslations("stats");
  const ty = await getTranslations("yearInReview");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const [history, ratings, unified] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId: session.user.id, status: excludeInProgressStatus() },
      include: { mediaItem: true },
    }),
    prisma.rating.findMany({
      where: { userId: session.user.id },
      include: { mediaItem: true },
    }),
    getUnifiedStats(session.user.id, "all"),
  ]);

  const stats = computeStats(history, ratings);
  const thisYear = new Date().getFullYear();
  const reviewYears = [...new Set(history.map((h) => h.watchedAt.getUTCFullYear()))]
    .filter((y) => y >= 1900 && y <= 2100)
    .sort((a, b) => b - a);

  return (
    <div className="min-w-0 w-full max-w-full space-y-8 overflow-x-hidden">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-muted-foreground">
            {t(history.length === 1 ? "reflection" : "reflectionPlural", { count: history.length })}
          </p>
        </div>
        <Link
          href={`/year-in-review/${reviewYears[0] ?? thisYear}`}
          className="rounded-md border border-border bg-card px-3 py-2 text-sm hover:bg-muted"
        >
          {ty("cta", { year: reviewYears[0] ?? thisYear })}
        </Link>
      </header>

      {reviewYears.length > 1 && (
        <div className="flex flex-wrap gap-2 text-sm">
          {reviewYears.map((y) => (
            <Link
              key={y}
              href={`/year-in-review/${y}`}
              className="rounded-md border border-border px-2.5 py-1 text-muted-foreground hover:text-foreground"
            >
              {y}
            </Link>
          ))}
        </div>
      )}

      {/* Top KPIs */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("totalWatched")} value={stats.total} />
        <Kpi label={t("thisYear")} value={stats.thisYear} />
        <Kpi label={t("avgRating")} value={stats.avgRating?.toFixed(2) ?? "—"} />
        <Kpi label={t("favoriteDecade")} value={stats.favoriteDecade ?? "—"} />
      </section>

      <StatsCharts stats={stats} />

      <TypeBreakdown stats={unified} />
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 font-serif text-3xl">{value}</p>
    </div>
  );
}