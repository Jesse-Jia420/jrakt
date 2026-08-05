import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { computeStats } from "@/lib/stats";
import { StatsCharts } from "@/components/stats/stats-charts";

export default async function StatsPage() {
  const session = await auth();
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">Sign in to see your stats</h1>
      </div>
    );
  }

  const [history, ratings] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId: session.user.id },
      include: { mediaItem: true },
    }),
    prisma.rating.findMany({
      where: { userId: session.user.id },
      include: { mediaItem: true },
    }),
  ]);

  const stats = computeStats(history, ratings);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">Stats & insights</h1>
        <p className="mt-1 text-muted-foreground">
          A reflection of {history.length} watched title{history.length === 1 ? "" : "s"}.
        </p>
      </header>

      {/* Top KPIs */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Total watched" value={stats.total} />
        <Kpi label="This year" value={stats.thisYear} />
        <Kpi label="Average rating" value={stats.avgRating?.toFixed(2) ?? "—"} />
        <Kpi label="Favorite decade" value={stats.favoriteDecade ?? "—"} />
      </section>

      <StatsCharts stats={stats} />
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