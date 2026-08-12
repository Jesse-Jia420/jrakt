/**
 * After-response image caching for TMDB-sourced detail pages.
 *
 * Phase 3: when a movie/show detail page renders, we want to opportunistically
 * mirror its poster + backdrop to the local image store so subsequent visits
 * don't have to hit `image.tmdb.org`. We use Next 14's `unstable_after` so the
 * download runs *after* the response stream is flushed — the user sees the
 * page immediately, the network round-trip happens in the background.
 *
 * Scope: TMDB only in this PR. AniList / OpenLibrary / IGDB image CDNs use
 * different URL shapes (AniList stores full URLs in `posterPath`, OpenLibrary
 * exposes `covers.openlibrary.org/b/id/<id>-L.jpg`, IGDB returns
 * `//images.igdb.com/...`) — the helpers for those land in Phase 5 alongside
 * the unified `mediaImage()` resolver.
 */
import { prisma } from "@/lib/db";
import {
  downloadAndCacheImage,
  localImageFileExists,
  type ImageVariant,
} from "@/lib/cache/image-store";

/**
 * Minimum payload we need from a MediaItem row to drive the image cache.
 * Lets callers pass either a full Prisma row or a hand-picked subset
 * (e.g. a `select` projection).
 */
export interface CacheableTmdbItem {
  id: string;
  tmdbId: number;
  posterPath: string | null;
  backdropPath: string | null;
  localPosterPath: string | null;
  localBackdropPath: string | null;
}

interface AfterRunOptions {
  /** Override "now" — used by tests. */
  now?: () => Date;
}

/**
 * Schedule a fire-and-forget background task that downloads `local`'s poster
 * and backdrop into `./data/images/{kind}/tmdb/<tmdbId>_<variant>.webp` and
 * writes the resulting relative path back to MediaItem.localPosterPath /
 * localBackdropPath.
 *
 * No-op when:
 *   - the runtime doesn't expose `globalThis.unstable_after` (older Next).
 *   - the item already has a local path for the variant.
 *   - the upstream `posterPath` / `backdropPath` is null.
 *
 * Errors during fetch/decode/update are swallowed — image caching is
 * best-effort and the page already renders fine via the upstream URL.
 */
export function afterCacheTmdbImages(
  local: CacheableTmdbItem,
  kind: "movie" | "tv" = "movie",
  opts: AfterRunOptions = {}
): void {
  const after = (globalThis as {
    unstable_after?: (cb: () => Promise<unknown>) => void;
  }).unstable_after;
  if (typeof after !== "function") return;

  after(async () => {
    await cacheVariantIfMissing(local, kind, "poster", opts);
    await cacheVariantIfMissing(local, kind, "backdrop", opts);
  });
}

async function cacheVariantIfMissing(
  local: CacheableTmdbItem,
  kind: "movie" | "tv",
  variant: ImageVariant,
  opts: AfterRunOptions
): Promise<void> {
  const remote = variant === "poster" ? local.posterPath : local.backdropPath;
  const alreadyLocal =
    variant === "poster" ? local.localPosterPath : local.localBackdropPath;
  if (!remote) return;
  // Stale DB pointer (path set, file gone) must not skip re-download —
  // otherwise /api/image/... 404s forever and the UI shows broken imgs.
  if (alreadyLocal && (await localImageFileExists(alreadyLocal))) return;

  // TMDB serves both posters and backdrops from the same CDN with the
  // `/original` size giving us the source image; `downloadAndCacheImage`
  // transcodes to WebP regardless of source format.
  const url = `https://image.tmdb.org/t/p/original${remote}`;
  const sourceId = String(local.tmdbId);

  const relative = await downloadAndCacheImage(url, kind, "tmdb", sourceId, variant);
  if (!relative) {
    // Mark the attempt so we don't repeatedly retry a known-broken URL.
    await prisma.mediaItem
      .update({
        where: { id: local.id },
        data: {
          [variant === "poster" ? "posterDownloadedAt" : "backdropDownloadedAt"]:
            (opts.now ?? (() => new Date()))(),
        },
      })
      .catch(() => {
        /* swallow — best-effort throttling hint */
      });
    return;
  }

  await prisma.mediaItem
    .update({
      where: { id: local.id },
      data: {
        [variant === "poster" ? "localPosterPath" : "localBackdropPath"]: relative,
        [variant === "poster" ? "posterDownloadedAt" : "backdropDownloadedAt"]:
          (opts.now ?? (() => new Date()))(),
      },
    })
    .catch(() => {
      /* swallow — best-effort write */
    });
}

// ---------------------------------------------------------------------------
// Person profile avatars
// ---------------------------------------------------------------------------

/**
 * Minimum payload we need from a Person row to drive the image cache.
 * Lets callers pass either a full Prisma row or a hand-picked subset.
 */
export interface CacheablePerson {
  id: string;
  source: string;
  sourceId: string;
  profilePath: string | null;
  localProfilePath: string | null;
}

/**
 * Schedule a fire-and-forget background task that downloads `local`'s
 * TMDB profile picture into the local image store and writes the
 * resulting relative path back to `Person.localProfilePath`.
 *
 * Mirrors `afterCacheTmdbImages` — same single-flight, same best-effort
 * error handling. Throttled via `profileDownloadedAt`.
 *
 * No-op when:
 *   - the runtime doesn't expose `globalThis.unstable_after`
 *   - the local WebP already exists on disk for `localProfilePath`
 *   - the upstream `profilePath` is null
 *   - the source is not TMDB (other sources don't expose a profile CDN we
 *     currently know how to fetch — fall through to the upstream URL via
 *     `personImage()`)
 */
export function afterCachePersonProfile(
  local: CacheablePerson,
  opts: AfterRunOptions = {}
): void {
  const after = (globalThis as {
    unstable_after?: (cb: () => Promise<unknown>) => void;
  }).unstable_after;
  if (typeof after !== "function") return;
  if (local.source !== "tmdb") return;

  after(async () => {
    if (!local.profilePath) return;
    // Stale DB pointer (path set, file gone under the current image root)
    // must re-download — otherwise Home Completion avatars stay broken.
    if (
      local.localProfilePath &&
      (await localImageFileExists(local.localProfilePath))
    ) {
      return;
    }

    const url = `https://image.tmdb.org/t/p/original${local.profilePath}`;
    const relative = await downloadAndCacheImage(
      url,
      "person",
      "tmdb",
      local.sourceId,
      "profile"
    );
    if (!relative) {
      await prisma.person
        .update({
          where: { id: local.id },
          data: { profileDownloadedAt: (opts.now ?? (() => new Date()))() },
        })
        .catch(() => {
          /* swallow — best-effort throttling hint */
        });
      return;
    }

    await prisma.person
      .update({
        where: { id: local.id },
        data: {
          localProfilePath: relative,
          profileDownloadedAt: (opts.now ?? (() => new Date()))(),
        },
      })
      .catch(() => {
        /* swallow — best-effort write */
      });
  });
}