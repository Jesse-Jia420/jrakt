import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PosterCard } from "@/components/poster/poster-card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Globe, Lock, Pencil, Trash2, AlertTriangle } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { deleteList } from "../actions";
import { updateListEntryNote } from "@/app/(app)/notes/actions";
import { getBaseUrl } from "@/lib/base-url";
import { enrichManyWithRatings } from "@/lib/ratings";
import {
  CopyRadarrUrlButton,
  type SyncTokenOption,
} from "./copy-radarr-url-button";

export const dynamic = "force-dynamic";

export default async function ListDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const session = await auth();
  const t = await getTranslations("lists");
  const tn = await getTranslations("notes");
  const tc = await getTranslations("common");
  const list = await prisma.customList.findUnique({
    where: { id: params.id },
    include: {
      user: { select: { id: true, name: true, username: true } },
      entries: {
        orderBy: { position: "asc" },
        include: { mediaItem: true },
      },
    },
  });
  if (!list) notFound();

  // If private and the viewer isn't the owner → 404 (don't leak existence).
  if (!list.isPublic && list.userId !== session?.user?.id) {
    notFound();
  }

  const isOwner = session?.user?.id === list.userId;

  // Detect entries whose mediaType disagrees with the list's pinned
  // mediaType. Should be impossible under normal usage, but legacy
  // lists may have drifted. We surface a count + an info banner so
  // the owner knows to clean them up.
  const mismatchedEntries = list.mediaType
    ? list.entries.filter((e) => e.mediaItem.mediaType !== list.mediaType)
    : [];
  const mismatchedCount = mismatchedEntries.length;

  // The Copy Radarr URL button needs the user's tokens (id + label + prefix
  // for display). The actual raw token lives only in the user's browser
  // localStorage — never on the server, since jrakt only stores hashes.
  const [syncTokensForOwner, baseUrl] = isOwner
    ? await Promise.all([
        prisma.syncToken.findMany({
          where: { userId: list.userId },
          orderBy: { createdAt: "desc" },
          select: { id: true, name: true, prefix: true },
        }),
        getBaseUrl(),
      ])
    : [[], "http://localhost:3000"];
  const syncTokenOptions: SyncTokenOption[] = syncTokensForOwner.map((row) => ({
    id: row.id,
    name: row.name,
    prefix: row.prefix,
  }));

  // Enrich movie/TV cards with IMDb + Rotten Tomatoes pills. Lists are
  // finite (typically <100 items), so we go ahead and enrich the whole
  // movie/tv subset rather than capping. Non-tmdb rows (anime / books /
  // games) are skipped — no OMDb coverage. Each row is best-effort:
  // failures fall through to a TMDB-only pill set.
  const ratingsByTmdb = new Map<number, { imdbRating: string | null; rottenTomatoes: string | null }>();
  {
    const subset = list.entries.filter(
      (e): e is typeof e & { mediaItem: { tmdbId: number; mediaType: "movie" | "tv" } } =>
        e.mediaItem.tmdbId != null &&
        (e.mediaItem.mediaType === "movie" || e.mediaItem.mediaType === "tv")
    );
    const enriched = await enrichManyWithRatings(
      subset.map((e) => ({
        tmdbId: e.mediaItem.tmdbId,
        mediaType: e.mediaItem.mediaType,
        rating: e.mediaItem.rating,
        imdbRating: null,
        rottenTomatoes: null,
      }))
    );
    enriched.forEach((row, i) => {
      ratingsByTmdb.set(subset[i].mediaItem.tmdbId, {
        imdbRating: row.imdbRating ?? null,
        rottenTomatoes: row.rottenTomatoes ?? null,
      });
    });
  }

  return (
    <div className="space-y-6">
      <Link
        href={isOwner ? "/lists" : "/"}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {isOwner ? t("backToLists") : tc("back")}
      </Link>

      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="font-serif text-4xl">{list.name}</h1>
              {list.mediaType && (
                <span
                  className="inline-flex items-center rounded-full bg-primary/15 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-primary"
                  title={t("mediaTypeLabel")}
                >
                  {tc(`kind.${list.mediaType}` as "kind.movie")}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>
                by{" "}
                <span className="font-medium text-foreground">
                  {list.user.name ?? list.user.username ?? "Someone"}
                </span>
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide"
                title={list.isPublic ? t("publicShare") : t("privateLabel")}
              >
                {list.isPublic ? (
                  <>
                    <Globe className="h-3 w-3" /> {t("publicLabel")}
                  </>
                ) : (
                  <>
                    <Lock className="h-3 w-3" /> {t("privateLabel")}
                  </>
                )}
              </span>
              <span>
                {t(list.entries.length === 1 ? "itemCount" : "itemCountPlural", { count: list.entries.length })}
              </span>
            </div>
            {list.description && (
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                {list.description}
              </p>
            )}
          </div>

          {isOwner && (
            <div className="flex flex-wrap items-center gap-2">
              {list.isPublic && (
                <Button asChild variant="outline" size="sm">
                  <a
                    href={`/lists/public/${list.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Globe className="h-3.5 w-3.5" /> {t("publicView")}
                  </a>
                </Button>
              )}
              <CopyRadarrUrlButton
                listId={list.id}
                baseUrl={baseUrl}
                tokens={syncTokenOptions}
              />
              <Button asChild variant="outline" size="sm">
                <Link href={`/lists/${list.id}/edit`} className="inline-flex items-center gap-1.5">
                  <Pencil className="h-3.5 w-3.5" /> {tc("edit")}
                </Link>
              </Button>
              <form action={deleteList}>
                <input type="hidden" name="listId" value={list.id} />
                <Button
                  type="submit"
                  variant="destructive"
                  size="sm"
                  className="inline-flex items-center gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {tc("delete")}
                </Button>
              </form>
            </div>
          )}
        </div>
      </header>

      {isOwner && mismatchedCount > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-amber-400" />
          <p>
            {t("mediaTypeMismatch", {
              count: mismatchedCount,
              kind: tc(`kind.${list.mediaType}` as "kind.movie"),
            })}
          </p>
        </div>
      )}

      {list.entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <h2 className="font-serif text-xl">{t("nothingYet")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isOwner ? (
              <>
                Add movies from any{" "}
                <Link href="/movies" className="text-primary underline">
                  {t("catalog")}
                </Link>{" "}
                page, or import titles by TMDB id on the{" "}
                <Link href={`/lists/${list.id}/edit`} className="text-primary underline">
                  {t("editPage")}
                </Link>
                .
              </>
            ) : (
              t("listEmpty")
            )}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 md:grid-cols-4 lg:grid-cols-6">
          {list.entries.map((e) => {
            const isMismatch =
              list.mediaType !== null && e.mediaItem.mediaType !== list.mediaType;
            const ratings =
              e.mediaItem.tmdbId != null ? ratingsByTmdb.get(e.mediaItem.tmdbId) : undefined;
            return (
            <div key={e.id} className="space-y-2">
              <div className="relative">
                <PosterCard
                  item={{
                    tmdbId: e.mediaItem.tmdbId ?? 0,
                    mediaType: e.mediaItem.mediaType as "movie" | "tv",
                    title: e.mediaItem.title,
                    posterPath: e.mediaItem.posterPath,
                    localPosterPath: e.mediaItem.localPosterPath,
                    releaseDate: e.mediaItem.releaseDate,
                    rating: e.mediaItem.rating,
                    imdbRating: ratings?.imdbRating ?? null,
                    rottenTomatoes: ratings?.rottenTomatoes ?? null,
                  }}
                />
                {isMismatch && (
                  <span
                    title={t("entryMismatchTooltip")}
                    className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/95 text-[10px] text-black shadow ring-1 ring-amber-200"
                  >
                    <AlertTriangle className="h-3 w-3" />
                  </span>
                )}
              </div>
              {isOwner ? (
                <form action={updateListEntryNote} className="space-y-1">
                  <input type="hidden" name="entryId" value={e.id} />
                  <input type="hidden" name="listId" value={list.id} />
                  <textarea
                    name="note"
                    defaultValue={e.note ?? ""}
                    rows={2}
                    maxLength={2000}
                    placeholder={tn("listPlaceholder")}
                    className="w-full rounded-md border border-border bg-background px-2 py-1 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  />
                  <Button type="submit" size="sm" variant="outline" className="h-7 w-full text-[11px]">
                    {tn("save")}
                  </Button>
                </form>
              ) : e.note ? (
                <p className="text-[11px] text-muted-foreground">{e.note}</p>
              ) : null}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
