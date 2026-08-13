/**
 * Availability-flags for the Anticipated page.
 *
 * Currently surfaced:
 *   - "jellyfin"   — the user has a Jellyfin connection AND the item is
 *                    in their library (local index first, live JF lookup
 *                    as fallback when the index has no row yet)
 *   - "netflix"    — the user has a Netflix connection AND the user
 *                    has previously watched a Netflix title with this
 *                    TMDB id (proxy: "user has Netflix + this TMDB id is
 *                    in their Netflix history")
 *   - "streaming"  — TMDB /watch/providers reports a flatrate provider
 *                    in the user's country
 *
 * Reserved but not wired (see TODO below):
 *   - "inCinemas"  — would need a reliable Chinese-theater data source.
 *                    TMDB /release_dates (CN) is too sparse and
 *                    manually maintained; the Douban now-playing SPA
 *                    endpoint is gone. Re-evaluate when jrakt-suite ships
 *                    its Connector layer — that path can negotiate
 *                    cookies/signing for 猫眼 / 淘票票 if the user opts in.
 *
 * Each flag is computed lazily, fail-silent, and capped at 8 concurrent
 * rows (the Anticipated shelf is usually 30–50 items; we only enrich
 * visible rows). Heavy work (Netflix, TMDB providers) is debounced by
 * tag revalidation so the second visit is cheap.
 *
 * No writes — read-only enricher.
 */

import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { findJellyfinItemByTmdb } from "@/lib/jellyfin/client";
import type { AnticipatedEntry } from "@/lib/feed";

export interface AnticipatedAvailability {
  jellyfin: boolean;
  netflix: boolean;
  streaming: boolean;
  /** TODO(release-dates): wire when we have a reliable CN-theater source.
   *  Currently always false — see comment at top of file. */
  inCinemas: boolean;
}

/**
 * Annotate an anticipated list with availability flags. Items without
 * a TMDB id get a sparse result (all false); we don't try to look
 * up AniList IGDB or OpenLibrary ids for the same row.
 */
export async function getAnticipatedAvailability(
  userId: string,
  entries: AnticipatedEntry[]
): Promise<Map<string, AnticipatedAvailability>> {
  const out = new Map<string, AnticipatedAvailability>();
  if (entries.length === 0) return out;

  // Pre-load user-side connections once.
  const [jellyfinConn, netflixConn, user] = await Promise.all([
    prisma.jellyfinConnection.findFirst({
      where: { userId, enabled: true },
      select: { id: true, serverUrl: true, apiKey: true },
    }),
    prisma.netflixConnection.findUnique({
      where: { userId },
      select: { id: true },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { watchCountry: true },
    }),
  ]);
  const country = (user?.watchCountry || "US").toUpperCase();

  // Pull Netflix-viewing TMDB ids once. We use this as a proxy for
  // "Netflix actually has this title for this user" — it doesn't
  // cover brand-new Netflix IDs the user hasn't watched yet, but
  // for the Anticipated page the user's history is a strong signal.
  let netflixAvailable: Set<number> | null = null;
  if (netflixConn) {
    const watched = await prisma.netflixViewingSync.findMany({
      where: { userId, tmdbId: { not: null } },
      select: { tmdbId: true },
      distinct: ["tmdbId"],
    });
    netflixAvailable = new Set(watched.map((w) => w.tmdbId!).filter((n) => n > 0));
  }

  // Bulk-load Jellyfin library index for this user (webhook + pull-sync).
  const jellyfinIndexed = new Set<string>();
  if (jellyfinConn) {
    const indexed = await prisma.jellyfinLibraryItem.findMany({
      where: { userId },
      select: { tmdbId: true, kind: true },
    });
    for (const row of indexed) {
      if (row.tmdbId > 0) jellyfinIndexed.add(`${row.kind}:${row.tmdbId}`);
    }
  }

  // Run the per-row lookups in parallel with concurrency cap.
  const CONCURRENCY = 8;
  const queue = entries.slice();
  const tmdbCache = new Map<number, { streaming: boolean }>();

  async function lookupTmdbOnce(tmdbId: number, kind: "movie" | "tv") {
    if (tmdbCache.has(tmdbId)) return tmdbCache.get(tmdbId)!;
    let streaming = false;
    try {
      const wp = await tmdb.watchProviders(kind, tmdbId);
      const region = wp.results[country] ?? wp.results["US"] ?? null;
      if (region) {
        const flatrate = region.flatrate ?? [];
        const free = region.free ?? [];
        const ads = region.ads ?? [];
        streaming = flatrate.length + free.length + ads.length > 0;
      }
    } catch {
      /* fail-silent */
    }
    const result = { streaming };
    tmdbCache.set(tmdbId, result);
    return result;
  }

  async function lookupJellyfin(tmdbId: number, kind: "movie" | "tv") {
    if (!jellyfinConn) return false;
    if (jellyfinIndexed.has(`${kind}:${tmdbId}`)) return true;
    // Index miss: try every enabled connection. Emby's AnyProviderIdEquals
    // is unreliable, so this is best-effort only.
    const conns = await prisma.jellyfinConnection.findMany({
      where: { userId, enabled: true },
      select: { serverUrl: true, apiKey: true },
      orderBy: { updatedAt: "desc" },
    });
    for (const c of conns) {
      const hit = await findJellyfinItemByTmdb(c.serverUrl, c.apiKey, tmdbId, kind);
      if (hit) return true;
    }
    return false;
  }

  const workers: Promise<void>[] = [];
  for (let i = 0; i < CONCURRENCY && queue.length > 0; i++) {
    workers.push((async () => {
      while (queue.length > 0) {
        const e = queue.shift()!;
        const result: AnticipatedAvailability = {
          jellyfin: false,
          netflix: false,
          streaming: false,
          inCinemas: false, // TODO: wire when we have a reliable source
        };
        if (e.chain === "tmdb" && e.tmdbId && e.tmdbId > 0) {
          const tmdbKind: "movie" | "tv" = e.mediaType === "tv" ? "tv" : "movie";
          const [tmdbRes, jellyfinHit] = await Promise.all([
            lookupTmdbOnce(e.tmdbId, tmdbKind),
            lookupJellyfin(e.tmdbId, tmdbKind),
          ]);
          result.streaming = tmdbRes.streaming;
          result.jellyfin = jellyfinHit;
          result.netflix = netflixAvailable?.has(e.tmdbId) ?? false;
        }
        out.set(e.mediaItemId, result);
      }
    })());
  }
  await Promise.all(workers);

  return out;
}
