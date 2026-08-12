import Link from "next/link";
import { Play, Youtube } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { findJellyfinItemByTmdb } from "@/lib/jellyfin/client";
import { tmdb } from "@/lib/tmdb";

/**
 * One-click "Watch now" + trailer buttons for movie / TV detail pages.
 *
 * Three outcomes, rendered as a single row when at least one is available:
 *
 *   1. Jellyfin ▶  — only shown when the user has a Jellyfin connection AND
 *                    the movie is in their library. Deep-links to the
 *                    Jellyfin web UI's details page.
 *   2. YouTube ▶ Trailer — shown when TMDB has a YouTube-hosted trailer
 *                    (`type === "Trailer"`, site == "YouTube"). Opens in
 *                    a new tab.
 *   3. B站 ▶ 预告片 — always shown on movies / TV. Bilibili search opens
 *                    in a new tab. The PRD intentionally doesn't try to
 *                    embed a Bilibili player — they hotlink-protect.
 *
 * All three are best-effort. The trailer URL is built from the TMDB
 * `/videos` payload; we never fall back to a third-party trailer host.
 *
 * Input `kind` controls which endpoint we hit (movie vs tv) and which
 * Jellyfin IncludeItemTypes we ask for.
 */

export interface WatchNowProps {
  tmdbId: number;
  kind: "movie" | "tv";
  title: string;
  /** Loaded server-side from the user's first JellyfinConnection. */
  jellyfin: {
    serverUrl: string;
    apiKey: string;
  } | null;
}

export async function WatchNow({ tmdbId, kind, title, jellyfin }: WatchNowProps) {
  const t = await getTranslations("watchNow");

  // Fetch Jellyfin hit + TMDB videos in parallel. Both fail-silent.
  const jellyfinLookup = jellyfin
    ? findJellyfinItemByTmdb(jellyfin.serverUrl, jellyfin.apiKey, tmdbId, kind)
    : Promise.resolve(null);
  const videosLookup = tmdb
    .videos(kind, tmdbId)
    .then((r) => r?.results ?? [])
    .catch(() => []);
  const [jellyfinHit, videos] = await Promise.all([jellyfinLookup, videosLookup]);

  const trailer = pickTrailer(videos);

  // If we have nothing to show, render nothing (the page already has a
  // WatchProviders section for streaming services).
  if (!jellyfinHit && !trailer) return null;

  // Build the Jellyfin deep-link. /web/index.html handles the routing
  // inside the single-page client; the user lands on the detail view
  // and can hit play from there.
  const jellyfinUrl = jellyfinHit && jellyfin
    ? buildJellyfinWebUrl(jellyfin.serverUrl, jellyfinHit.id)
    : null;

  // Bilibili search-by-title. PRD rules: search "《影片名》预告片"
  // bilibili 搜索 path: https://search.bilibili.com/all?keyword=...
  const bilibiliSearch = `https://search.bilibili.com/all?keyword=${encodeURIComponent(`《${title}》预告片`)}`;

  return (
    <section className="flex flex-wrap items-center gap-2">
      <h2 className="mr-2 font-serif text-xl">{t("title")}</h2>

      {jellyfinUrl && (
        <Link
          href={jellyfinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
        >
          <Play className="h-4 w-4 fill-current" />
          {t("watchOnJellyfin")}
        </Link>
      )}

      {trailer && (
        <Link
          href={`https://www.youtube.com/watch?v=${trailer.key}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-md bg-red-600/90 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-red-600"
        >
          <Youtube className="h-4 w-4" />
          {t("watchTrailer")}
        </Link>
      )}

      <Link
        href={bilibiliSearch}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-md bg-pink-500/15 px-3 py-1.5 text-sm font-medium text-pink-700 ring-1 ring-inset ring-pink-500/30 transition hover:bg-pink-500/25 dark:text-pink-300"
      >
        <span className="text-[10px] font-bold uppercase tracking-widest">B站</span>
        {t("watchTrailerCN")}
      </Link>
    </section>
  );
}

/**
 * Prefer an official Trailer; fall back to any YouTube video. Reject
 * non-YouTube sites entirely (Vimeo etc. — we don't link to them).
 */
function pickTrailer(
  videos: { site: string; type: string; key: string; official?: boolean; name?: string }[]
): { key: string; name: string } | null {
  const yt = videos.filter((v) => v.site === "YouTube" && v.key);
  if (yt.length === 0) return null;
  const trailer = yt.find((v) => v.type === "Trailer" && v.official) ?? yt.find((v) => v.type === "Trailer") ?? yt[0];
  return { key: trailer.key, name: trailer.name ?? "" };
}

/** Build the deep-link to Jellyfin's web UI for a specific item id. */
function buildJellyfinWebUrl(serverUrl: string, itemId: string): string {
  // The web UI's hash route is /web/index.html#!/details?id=…&serverId=…
  // We omit serverId — same-host sessions resolve it via the cookie/
  // Authorization header. serverUrl is already normalized (no trailing slash)
  // by `normalizeBaseUrl` inside the client.
  return `${serverUrl.replace(/\/+$/, "")}/web/index.html#!/details?id=${encodeURIComponent(itemId)}`;
}