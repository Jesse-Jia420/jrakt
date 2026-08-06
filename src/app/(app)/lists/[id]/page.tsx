import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PosterCard } from "@/components/poster/poster-card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Globe, Lock, Pencil, Trash2 } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { deleteList } from "../actions";
import { updateListEntryNote } from "@/app/(app)/notes/actions";
import { getBaseUrl } from "@/lib/base-url";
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
            <h1 className="font-serif text-4xl">{list.name}</h1>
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
          {list.entries.map((e) => (
            <div key={e.id} className="space-y-2">
              <PosterCard
                item={{
                  tmdbId: e.mediaItem.tmdbId,
                  mediaType: e.mediaItem.mediaType as "movie" | "tv",
                  title: e.mediaItem.title,
                  posterPath: e.mediaItem.posterPath,
                  releaseDate: e.mediaItem.releaseDate,
                  rating: e.mediaItem.rating,
                }}
              />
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
          ))}
        </div>
      )}
    </div>
  );
}
