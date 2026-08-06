import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { PosterCard } from "@/components/poster/poster-card";
import { updateWatchlistNote } from "@/app/(app)/notes/actions";
import { Button } from "@/components/ui/button";
import { STATUSES, DEFAULT_STATUS, isStatus, type Status } from "@/lib/status";

async function filterAction(formData: FormData) {
  "use server";
  const status = String(formData.get("status") ?? "all");
  const type = String(formData.get("type") ?? "movie");
  const qs = new URLSearchParams();
  if (status !== "all") qs.set("status", status);
  if (type && type !== "all") qs.set("type", type);
  redirect(qs.toString() ? `/watchlist?${qs.toString()}` : "/watchlist");
}

export const dynamic = "force-dynamic";

export default async function WatchlistPage({
  searchParams,
}: {
  searchParams: { status?: string; type?: string };
}) {
  const session = await auth();
  const t = await getTranslations("watchlist");
  const tn = await getTranslations("notes");
  const tc = await getTranslations("common");
  const ts = await getTranslations("status");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("description")}
        </p>
        <Link
          href="/sign-in"
          className="mt-6 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {tc("signIn")}
        </Link>
      </div>
    );
  }

  const filterStatus: Status | "all" =
    searchParams.status && isStatus(searchParams.status)
      ? searchParams.status
      : "all";

  // Optional ?type= filter — narrows to a single media type. Defaults to
  // "movie" (the historical default for the page) when no type is given.
  const filterType = (searchParams.type ?? "movie") as
    | "movie"
    | "tv"
    | "all";
  const normalizedType: "movie" | "tv" =
    filterType === "tv" ? "tv" : "movie";

  // Resolve status per row: ShowStatus override > latest WatchHistory.status > default.
  const items = await prisma.watchlistItem.findMany({
    where: { userId: session.user.id, mediaItem: { mediaType: normalizedType } },
    orderBy: { addedAt: "desc" },
    include: { mediaItem: true },
  });

  const overrideRows = await prisma.showStatus.findMany({
    where: {
      userId: session.user.id,
      mediaItemId: { in: items.map((i) => i.mediaItemId) },
    },
  });
  const overrideMap = new Map(overrideRows.map((r) => [r.mediaItemId, r]));

  const decorated = items.map((it) => {
    const override = overrideMap.get(it.mediaItemId);
    let status: Status = DEFAULT_STATUS;
    if (override && isStatus(override.status)) status = override.status;
    return { ...it, status };
  });

  const filtered =
    filterStatus === "all" ? decorated : decorated.filter((it) => it.status === filterStatus);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">
            {normalizedType === "tv" ? t("titleTv") : t("title")}
          </h1>
          <p className="mt-1 text-muted-foreground">
            {t(items.length === 1 ? "queued" : "queuedPlural", { count: items.length })}
          </p>
        </div>
        <form action={filterAction} className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="type" value={normalizedType} />
          <label className="text-muted-foreground">{t("filterLabel")}:</label>
          <select
            name="status"
            defaultValue={filterStatus}
            className="h-9 rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="all">{t("filterAll")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {ts(s)}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" variant="outline">
            {tc("save")}
          </Button>
        </form>
      </header>

      <nav
        aria-label={t("title")}
        className="-mx-1 flex gap-1 overflow-x-auto scrollbar-thin px-1 py-1"
      >
        {(["movie", "tv"] as const).map((k) => (
          <Link
            key={k}
            href={`/watchlist?type=${k}`}
            aria-current={normalizedType === k ? "page" : undefined}
            className={
              "whitespace-nowrap rounded-full px-3 py-1 text-xs uppercase tracking-wide transition-colors " +
              (normalizedType === k
                ? "bg-primary text-primary-foreground shadow-sm"
                : "border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground")
            }
          >
            {k === "tv" ? t("tabTv") : t("tabMovie")}
          </Link>
        ))}
      </nav>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 md:grid-cols-4 lg:grid-cols-6">
          {filtered.map((it) => (
            <div key={it.id} className="space-y-2">
              <PosterCard
                item={{
                  tmdbId: it.mediaItem.tmdbId,
                  mediaType: it.mediaItem.mediaType as "movie" | "tv",
                  title: it.mediaItem.title,
                  posterPath: it.mediaItem.posterPath,
                  releaseDate: it.mediaItem.releaseDate,
                  rating: it.mediaItem.rating,
                  inWatchlist: true,
                  status: it.status,
                }}
                showStatus
              />
              <form action={updateWatchlistNote} className="space-y-1">
                <input type="hidden" name="id" value={it.id} />
                <textarea
                  name="note"
                  defaultValue={it.note ?? ""}
                  rows={2}
                  maxLength={2000}
                  placeholder={tn("watchlistPlaceholder")}
                  className="w-full rounded-md border border-border bg-background px-2 py-1 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-primary"
                />
                <Button type="submit" size="sm" variant="outline" className="h-7 w-full text-[11px]">
                  {tn("save")}
                </Button>
              </form>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}