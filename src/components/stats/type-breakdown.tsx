"use client";

import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { useTranslations } from "next-intl";
import type { UnifiedStats } from "@/lib/feed";

const COLORS = ["#ff8000", "#40b869", "#3b82f6", "#a855f7", "#ef4444", "#f59e0b"];

const TYPE_ORDER = ["movie", "tv", "anime", "manga", "book", "game"] as const;

export function TypeBreakdown({ stats }: { stats: UnifiedStats }) {
  const t = useTranslations("stats");
  const tCommon = useTranslations("common");

  const minutesData = TYPE_ORDER.map((type) => ({
    type,
    label: tCommon(`kind.${type}`),
    minutes: stats.totalMinutes[type] ?? 0,
    count: stats.totalItems[type] ?? 0,
    rating: Number((stats.averageRating.byType[type] ?? 0).toFixed(2)),
  })).filter((row) => row.minutes > 0 || row.count > 0);

  const countsData = TYPE_ORDER.map((type) => ({
    type,
    label: tCommon(`kind.${type}`),
    count: stats.totalItems[type] ?? 0,
  })).filter((row) => row.count > 0);

  const ratingData = TYPE_ORDER.map((type) => ({
    type,
    label: tCommon(`kind.${type}`),
    rating: Number((stats.averageRating.byType[type] ?? 0).toFixed(2)),
  })).filter((row) => row.rating > 0);

  const noData = minutesData.length === 0 && countsData.length === 0 && ratingData.length === 0;

  if (noData) {
    return (
      <div className="rounded-lg border border-border bg-card p-5">
        <h3 className="font-serif text-lg">{t("typeBreakdown")}</h3>
        <p className="mt-3 text-sm text-muted-foreground">{t("noData")}</p>
      </div>
    );
  }

  return (
    <div className="min-w-0 w-full max-w-full space-y-6">
      <header>
        <h2 className="font-serif text-2xl">{t("crossType")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("typeBreakdownBody")}</p>
      </header>

      <div className="grid min-w-0 max-w-full gap-6 lg:grid-cols-2">
        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
          <h3 className="font-serif text-lg">{t("minutesByType")}</h3>
          {minutesData.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("noMinutes")}</p>
          ) : (
            <div className="mt-3 h-64 min-w-0 max-w-full">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={minutesData} dataKey="minutes" nameKey="label" outerRadius={90}>
                    {minutesData.map((row, i) => (
                      <Cell key={row.type} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #2a2a27" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
          <h3 className="font-serif text-lg">{t("totalsByType")}</h3>
          {countsData.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("noData")}</p>
          ) : (
            <div className="mt-3 h-64 min-w-0 max-w-full">
              <ResponsiveContainer>
                <BarChart data={countsData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2a2a27" />
                  <XAxis dataKey="label" stroke="#a9a9a0" fontSize={11} />
                  <YAxis stroke="#a9a9a0" fontSize={11} />
                  <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #2a2a27" }} />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {countsData.map((row, i) => (
                      <Cell key={row.type} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-5">
        <h3 className="font-serif text-lg">{t("ratingsByType")}</h3>
        {ratingData.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t("noRatings")}</p>
        ) : (
          <div className="mt-3 h-64 min-w-0 max-w-full">
            <ResponsiveContainer>
              <BarChart data={ratingData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2a27" />
                <XAxis type="number" domain={[0, 10]} stroke="#a9a9a0" fontSize={11} />
                <YAxis type="category" dataKey="label" stroke="#a9a9a0" fontSize={11} width={80} />
                <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #2a2a27" }} />
                <Bar dataKey="rating" fill="#40b869" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <p className="mt-3 text-xs text-muted-foreground">
              {t("overallRating")}: <span className="font-mono">{stats.averageRating.overall.toFixed(2)}</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}