"use client";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { useLocale, useTranslations } from "next-intl";
import { dateLocale, type Locale } from "@/i18n/config";
import type { Stats } from "@/lib/stats";
import { localDateKey } from "@/lib/utils";

const COLORS = ["#ff8000", "#40b869", "#3b82f6", "#a855f7", "#ef4444", "#f59e0b", "#10b981", "#06b6d4", "#8b5cf6", "#ec4899", "#f97316", "#84cc16"];

export function StatsCharts({ stats }: { stats: Stats }) {
  const t = useTranslations("stats");
  return (
    <div className="min-w-0 w-full max-w-full space-y-10">
      {/* Heatmap */}
      <section>
        <h2 className="mb-3 font-serif text-2xl">{t("heatmap")}</h2>
        <Heatmap data={stats.heatmap} />
      </section>

      <section className="grid min-w-0 max-w-full gap-6 lg:grid-cols-2">
        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
          <h3 className="font-serif text-lg">{t("byDecade")}</h3>
          {stats.byDecade.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("noData")}</p>
          ) : (
            <div className="mt-3 h-64 min-w-0 max-w-full overflow-hidden">
              <ResponsiveContainer>
                <BarChart data={stats.byDecade}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2a2a27" />
                  <XAxis dataKey="decade" stroke="#a9a9a0" fontSize={11} />
                  <YAxis stroke="#a9a9a0" fontSize={11} />
                  <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #2a2a27" }} />
                  <Bar dataKey="count" fill="#ff8000" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
          <h3 className="font-serif text-lg">{t("byGenre")}</h3>
          {stats.byGenre.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("noData")}</p>
          ) : (
            <div className="mt-3 h-64 min-w-0 max-w-full overflow-hidden">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={stats.byGenre} dataKey="count" nameKey="genre" outerRadius={90}>
                    {stats.byGenre.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #2a2a27" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      <section className="grid min-w-0 max-w-full gap-6 lg:grid-cols-2">
        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
          <h3 className="font-serif text-lg">{t("byRating")}</h3>
          {stats.ratingDistribution.every((r) => r.count === 0) ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("rateSome")}</p>
          ) : (
            <div className="mt-3 h-64 min-w-0 max-w-full overflow-hidden">
              <ResponsiveContainer>
                <BarChart data={stats.ratingDistribution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2a2a27" />
                  <XAxis dataKey="score" stroke="#a9a9a0" fontSize={11} />
                  <YAxis stroke="#a9a9a0" fontSize={11} />
                  <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #2a2a27" }} />
                  <Bar dataKey="count" fill="#40b869" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
          <h3 className="font-serif text-lg">{t("topRated")}</h3>
          {stats.topRated.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("noRatings")}</p>
          ) : (
            <ol className="mt-3 space-y-2">
              {stats.topRated.map((r, i) => (
                <li
                  key={`${r.title}-${i}`}
                  className="flex items-center justify-between gap-3 rounded-md bg-muted/40 px-3 py-2 text-sm"
                >
                  <span className="truncate">
                    <span className="mr-2 text-muted-foreground">{i + 1}.</span>
                    {r.title}
                    {r.year && <span className="ml-2 text-xs text-muted-foreground">({r.year})</span>}
                  </span>
                  <span className="font-mono text-xs">{r.score}/10</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}

function Heatmap({ data }: { data: Record<string, number> }) {
  const t = useTranslations("stats");
  const locale = useLocale() as Locale;
  // Build last 365 local calendar days (must match `localDateKey` used
  // when aggregating WatchHistory into the heatmap).
  const days: { date: Date; key: string; count: number }[] = [];
  const today = new Date();
  for (let i = 364; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = localDateKey(d);
    days.push({ date: d, key, count: data[key] ?? 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  function color(c: number) {
    if (c === 0) return "bg-muted";
    const t = c / max;
    if (t < 0.25) return "bg-primary/25";
    if (t < 0.5) return "bg-primary/50";
    if (t < 0.75) return "bg-primary/75";
    return "bg-primary";
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card p-4">
      <div className="flex gap-1">
        {Array.from({ length: 7 }).map((_, dow) => (
          <div key={dow} className="flex flex-col gap-1">
            {days.filter((_, i) => i % 7 === dow).map((d) => (
              <div
                key={d.key}
                title={`${d.date.toLocaleDateString(dateLocale(locale))} · ${d.count}`}
                className={`h-3 w-3 rounded-sm ${color(d.count)}`}
              />
            ))}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t("last365")}</p>
    </div>
  );
}