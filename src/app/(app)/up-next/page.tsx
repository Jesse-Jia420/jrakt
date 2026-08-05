import Link from "next/link";
import Image from "next/image";
import { Play } from "lucide-react";
import { auth } from "@/lib/auth";
import { getUnifiedUpNext } from "@/lib/feed";
import { getTranslations } from "next-intl/server";
import { tmdbImage } from "@/lib/utils";

export const dynamic = "force-dynamic";

function detailHref(item: { mediaType: string; tmdbId?: number; sourceId: string }) {
  if (item.mediaType === "movie") return `/movies/${item.tmdbId ?? item.sourceId}`;
  if (item.mediaType === "tv") return `/shows/${item.tmdbId ?? item.sourceId}`;
  if (item.mediaType === "anime") return `/anime/${item.sourceId}`;
  if (item.mediaType === "manga") return `/manga/${item.sourceId}`;
  if (item.mediaType === "book") return `/books/${encodeURIComponent(item.sourceId)}`;
  if (item.mediaType === "game") return `/games/${item.sourceId}`;
  return "/";
}

export default async function UpNextPage() {
  const session = await auth();
  const t = await getTranslations("up-next");
  const tCommon = await getTranslations("common");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const items = await getUnifiedUpNext(session.user.id, 50);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">
          {items.length === 1
            ? `1 item in progress`
            : t("crossTypeSubtitle", { count: items.length })}
        </p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {items.map((it) => {
            const poster = tmdbImage(it.posterPath, "w342");
            return (
              <Link
                key={`${it.mediaType}-${it.mediaItemId}`}
                href={detailHref(it)}
                className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
                  {poster ? (
                    <Image
                      src={poster}
                      alt={it.title}
                      fill
                      sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 20vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                      unoptimized={it.source !== "tmdb"}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
                      {it.title}
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-xs font-medium text-primary-foreground shadow-md">
                      <Play className="h-3 w-3 fill-current" />
                      {it.where}
                    </span>
                  </div>
                </div>
                <div className="mt-2 px-0.5">
                  <h3 className="truncate text-sm font-medium" title={it.title}>
                    {it.title}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {tCommon(`kind.${it.mediaType}`)} · {t("continueLabel")} →
                    <span className="ml-1 text-primary">{it.where}</span>
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}