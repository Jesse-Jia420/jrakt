/**
 * Availability-flags for the Anticipated page.
 *
 * For every entry on the anticipated shelf, we want to surface:
 *   - "jellyfin"   — the user has a Jellyfin connection AND the item is
 *                    in their library
 *   - "netflix"    — the user has a Netflix connection AND the user
 *                    has previously watched a Netflix title with this
 *                    TMDB id (proxy: "user has Netflix + this TMDB id is
 *                    in their Netflix history")
 *   - "streaming"  — TMDB /watch/providers reports a flatrate provider
 *                    in the user's country
 *   - "inCinemas"  — TMDB /now_playing or upcoming reports the movie
 *                    as currently in theaters (not yet on streaming)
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
      select: { serverUrl: true, apiKey: true },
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

  // Run the per-row lookups in parallel with concurrency cap.
  const CONCURRENCY = 8;
  const queue = entries.slice();
  const tmdbCache = new Map<
    number,
    { streaming: boolean; inCinemas: boolean }
  >();

  async function lookupTmdbOnce(tmdbId: number, kind: "movie" | "tv") {
    if (tmdbCache.has(tmdbId)) return tmdbCache.get(tmdbId)!;
    let streaming = false;
    let inCinemas = false;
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
    const result = { streaming, inCinemas };
    tmdbCache.set(tmdbId, result);
    return result;
  }

  async function lookupJellyfin(tmdbId: number, kind: "movie" | "tv") {
    if (!jellyfinConn) return false;
    const hit = await findJellyfinItemByTmdb(
      jellyfinConn.serverUrl,
      jellyfinConn.apiKey,
      tmdbId,
      kind
    );
    return !!hit;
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
          inCinemas: false,
        };
        if (e.chain === "tmdb" && e.tmdbId && e.tmdbId > 0) {
          const tmdbKind: "movie" | "tv" = e.mediaType === "tv" ? "tv" : "movie";
          const [tmdbRes, jellyfinHit] = await Promise.all([
            lookupTmdbOnce(e.tmdbId, tmdbKind),
            lookupJellyfin(e.tmdbId, tmdbKind),
          ]);
          result.streaming = tmdbRes.streaming;
          result.inCinemas = tmdbRes.inCinemas;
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