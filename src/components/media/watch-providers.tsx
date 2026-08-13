import Image from "next/image";
import Link from "next/link";
import { Play, Tv } from "lucide-react";
import { tmdb, type TmdbWatchProvider, type TmdbVideo } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/utils";
import { getTranslations } from "next-intl/server";
import { resolveJellyfinWatchTarget } from "@/lib/jellyfin/library-index";

/**
 * Unified "Where to watch" block for movie / TV detail pages.
 *
 * Combines three sources into one section:
 *   1. Local          — Jellyfin/Emby in-library hit (index first, live fallback).
 *   2. Streaming      — TMDB /watch/providers per country (Netflix,
 *                       Disney+, Prime, etc.), bucketed into
 *                       stream / rent / buy.
 *   3. Trailer        — TMDB YouTube trailer (if any) + Bilibili
 *                       search-by-title (always shown).
 *
 * Subsections with no data are skipped entirely — we don't render
 * empty headers. If every subsection is empty, the section is
 * hidden (the page already has a "No streaming data" fallback
 * upstream via `<WatchProviders>` semantics).
 *
 * All links open in a new tab so the user doesn't lose their place.
 */
export async function WatchProviders({
  tmdbId,
  mediaType,
  country,
  title,
  userId,
}: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  country: string;
  title: string;
  /** When set, resolve local library presence via index + live fallback. */
  userId?: string | null;
}) {
  const t = await getTranslations("watchNow");

  // Three concurrent fetches. Each is fail-silent — losing one
  // shouldn't disable the other two.
  const [providersResult, videosResult, jellyfinResult] = await Promise.allSettled([
    tmdb.watchProviders(mediaType, tmdbId),
    tmdb.videos(mediaType, tmdbId),
    userId
      ? resolveJellyfinWatchTarget(userId, tmdbId, mediaType)
      : Promise.resolve({ configured: false, hit: null }),
  ]);

  const providers =
    providersResult.status === "fulfilled" ? providersResult.value : null;
  const videos: TmdbVideo[] =
    videosResult.status === "fulfilled"
      ? videosResult.value?.results ?? []
      : [];
  const jellyfin =
    jellyfinResult.status === "fulfilled"
      ? jellyfinResult.value
      : { configured: false, hit: null };
  const jellyfinHit = jellyfin.hit;

  const trailer = pickTrailer(videos);
  const region = providers?.results?.[country] ?? providers?.results?.["US"] ?? null;

  // Has anything to show at all?
  const hasJellyfin = !!jellyfinHit;
  const hasStreaming =
    !!region &&
    ((region.flatrate?.length ?? 0) +
      (region.free?.length ?? 0) +
      (region.ads?.length ?? 0) +
      (region.rent?.length ?? 0) +
      (region.buy?.length ?? 0)) > 0;
  const hasTrailer = !!trailer;
  const hasAnyData = hasJellyfin || hasStreaming || hasTrailer || jellyfin.configured;

  if (!hasAnyData) {
    // Mirror the legacy WatchProviders "unavailable" path so the
    // page still surfaces the section header instead of vanishing.
    return (
      <section>
        <h2 className="font-serif text-xl">{t("title")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("unavailable")}
        </p>
      </section>
    );
  }

  // Bilibili search-by-title is always shown (PRD). The user
  // always gets a fallback trailer source.
  const bilibiliSearch = `https://search.bilibili.com/all?keyword=${encodeURIComponent(`《${title}》预告片`)}`;
  const jellyfinUrl = jellyfinHit
    ? `${jellyfinHit.serverUrl.replace(/\/+$/, "")}/web/index.html#!/details?id=${encodeURIComponent(jellyfinHit.id)}`
    : null;

  return (
    <section className="space-y-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-xl">{t("title")}</h2>
        {region && (
          <p className="text-xs text-muted-foreground">
            {t("country", {
              country: region === providers?.results?.[country] ? country : "US",
            })}
          </p>
        )}
      </div>

      {/* Local — Jellyfin */}
      {jellyfinUrl && (
        <Subsection label={t("sectionLocal")}>
          <Link
            href={jellyfinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
          >
            <Play className="h-4 w-4 fill-current" />
            {t("watchOnJellyfin")}
          </Link>
        </Subsection>
      )}
      {!hasJellyfin && jellyfin.configured && (
        <Subsection label={t("sectionLocal")}>
          <p className="text-xs text-muted-foreground">{t("noLocal")}</p>
        </Subsection>
      )}

      {/* Streaming — TMDB */}
      {region && hasStreaming && (
        <Subsection label={t("sectionStreaming")}>
          <ProviderRow
            label={t("stream")}
            providers={[
              ...(region.flatrate ?? []),
              ...(region.free ?? []),
              ...(region.ads ?? []),
            ]}
            link={region.link}
          />
          <ProviderRow
            label={t("rent")}
            providers={region.rent ?? []}
            link={region.link}
          />
          <ProviderRow
            label={t("buy")}
            providers={region.buy ?? []}
            link={region.link}
          />
          <p className="pt-2 text-[10px] text-muted-foreground">{t("source")}</p>
        </Subsection>
      )}
      {!hasStreaming && (
        <Subsection label={t("sectionStreaming")}>
          <p className="text-xs text-muted-foreground">
            {t("noStreaming", { country })}
          </p>
        </Subsection>
      )}

      {/* Trailer — Bilibili search above, YouTube embed below (like games) */}
      {(hasTrailer || title) && (
        <Subsection label={t("sectionTrailer")}>
          <div className="space-y-3">
            <Link
              href={bilibiliSearch}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-md bg-pink-500/15 px-3 py-1.5 text-sm font-medium text-pink-700 ring-1 ring-inset ring-pink-500/30 transition hover:bg-pink-500/25 dark:text-pink-300"
            >
              <Tv className="h-4 w-4" />
              {t("watchTrailerCN")}
            </Link>
            {trailer ? (
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${trailer.key}`}
                title={trailer.name || t("watchTrailer")}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="aspect-video w-full rounded-lg border border-border bg-ink-900"
              />
            ) : (
              <p className="text-[10px] text-muted-foreground">{t("noTrailer")}</p>
            )}
          </div>
        </Subsection>
      )}
    </section>
  );
}

function Subsection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function ProviderRow({
  label,
  providers,
  link,
}: {
  label: string;
  providers: TmdbWatchProvider[];
  link: string;
}) {
  if (providers.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <ul className="flex flex-wrap gap-2">
        {providers.map((p) => {
          const logo = tmdbImage(p.logo_path, "w185");
          return (
            <li key={p.provider_id}>
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                title={p.provider_name}
                className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm transition-colors hover:border-primary/50 hover:bg-muted/40"
              >
                {logo ? (
                  <span className="relative h-6 w-6 overflow-hidden rounded">
                    <Image src={logo} alt="" fill sizes="24px" className="object-cover" />
                  </span>
                ) : null}
                <span>{p.provider_name}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function pickTrailer(
  videos: TmdbVideo[]
): { key: string; name: string } | null {
  const yt = videos.filter((v) => v.site === "YouTube" && v.key);
  if (yt.length === 0) return null;
  const trailer =
    yt.find((v) => v.type === "Trailer" && v.official) ??
    yt.find((v) => v.type === "Trailer") ??
    yt[0];
  return { key: trailer.key, name: trailer.name ?? "" };
}