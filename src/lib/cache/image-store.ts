import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { MediaSource, MediaKind } from "@/lib/cache/media-item-cache";

/**
 * `MediaKind` is "movie" | "tv" | "anime" | "manga" | "book" | "game".
 * Person avatars are not a media kind but share the same image-store
 * machinery, so we extend it here. Kept loose so the helper signatures
 * stay compatible with both MediaItem rows and Person rows.
 */
export type ImageKind = MediaKind | "person";

export type ImageVariant = "poster" | "backdrop" | "profile";

/**
 * Local-first image store for posters, backdrops, and profile pictures.
 *
 * Layout under JRACT_IMAGE_DIR (default ./data/images):
 *
 *   <kind>/<source>/<sourceId>_<variant>.webp
 *
 * The same `local*` relative path is stored on MediaItem.localPosterPath /
 * MediaItem.localBackdropPath / Person.localProfilePath. The
 * /api/image/[...path] route streams it with
 * `Cache-Control: public, max-age=31536000, immutable`.
 *
 * Failed downloads return null — the caller falls back to the upstream URL
 * via `mediaImage()` / `personImage()`. The MediaItem.posterDownloadedAt /
 * backdropDownloadedAt fields (and Person.profileDownloadedAt) let the
 * runtime throttle retries.
 */

const IMAGE_ROOT =
  process.env.JRACT_IMAGE_DIR?.trim() || path.resolve(process.cwd(), "data/images");

function relativePath(
  kind: ImageKind,
  source: MediaSource,
  sourceId: string,
  variant: ImageVariant
): string {
  return `${kind}/${source}/${sourceId}_${variant}.webp`;
}

function absolutePath(
  kind: ImageKind,
  source: MediaSource,
  sourceId: string,
  variant: ImageVariant
): string {
  return path.join(IMAGE_ROOT, relativePath(kind, source, sourceId, variant));
}

/**
 * Compute the relative path the caller should store on MediaItem.localPosterPath,
 * MediaItem.localBackdropPath, or Person.localProfilePath. Pure function — no
 * filesystem check.
 */
export function localImagePath(
  kind: ImageKind,
  source: MediaSource,
  sourceId: string,
  variant: ImageVariant
): string {
  return relativePath(kind, source, sourceId, variant);
}

// --- Single-flight per URL --------------------------------.
// *
// Concurrent first-render requests for the same image share one upstream fetch.
// Mirrors the pattern in `findCachedPerson`.

const inFlight = new Map<string, Promise<string | null>>();

function flightKey(url: string): string {
  return url;
}

function singleFlight(
  url: string,
  doFetch: () => Promise<string | null>
): Promise<string | null> {
  const key = flightKey(url);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const promise = doFetch().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

/**
 * Download `url`, transcode to webp, write to the local image store, and
 * return the relative path. Returns null on any failure (empty url, HTTP
 * error, decode error, fs error) — caller falls back to the upstream URL.
 */
export async function downloadAndCacheImage(
  url: string,
  kind: ImageKind,
  source: MediaSource,
  sourceId: string,
  variant: ImageVariant
): Promise<string | null> {
  if (!url || !url.trim()) return null;

  return singleFlight(url, async () => {
    const targetAbs = absolutePath(kind, source, sourceId, variant);
    const targetRel = relativePath(kind, source, sourceId, variant);

    // If the file already exists on disk, skip the upstream fetch.
    try {
      await fs.access(targetAbs);
      return targetRel;
    } catch {
      // Not cached — fall through to download.
    }

    let response: Response;
    try {
      response = await fetch(url, {
        next: {
          revalidate: 86_400 * 30,
          tags: [`image:${url}`],
        },
      });
    } catch {
      return null;
    }
    if (!response.ok) return null;

    const arrayBuffer = await response.arrayBuffer().catch(() => null);
    if (!arrayBuffer) return null;
    const buffer = Buffer.from(arrayBuffer);

    await fs.mkdir(path.dirname(targetAbs), { recursive: true });

    try {
      await sharp(buffer).webp({ quality: 82 }).toFile(targetAbs);
    } catch {
      return null;
    }

    return targetRel;
  });
}

/**
 * True when the relative path under JRACT_IMAGE_DIR points at an existing
 * file. Used by after* cache helpers to detect stale DB pointers (row has
 * localProfilePath / localPosterPath but the WebP was deleted or never
 * written under the current image root).
 */
export async function localImageFileExists(relative: string): Promise<boolean> {
  if (!relative || relative.includes("..")) return false;
  const resolved = path.resolve(IMAGE_ROOT, relative);
  const rootResolved = path.resolve(IMAGE_ROOT);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return false;
  }
  try {
    await fs.access(resolved);
    return true;
  } catch {
    return false;
  }
}

/**
 * Absolute filesystem path for a stored relative image path, or null when
 * the relative path would escape IMAGE_ROOT.
 */
export function resolveLocalImageAbsolute(relative: string): string | null {
  if (!relative || relative.includes("..")) return null;
  const resolved = path.resolve(IMAGE_ROOT, relative);
  const rootResolved = path.resolve(IMAGE_ROOT);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return null;
  }
  return resolved;
}

export function getImageRoot(): string {
  return IMAGE_ROOT;
}

/**
 * Remove a locally cached image. Swallows ENOENT — deleting a missing file
 * is fine. Used by Phase 3's cleanup path when an item is removed from the
 * DB.
 */
export async function deleteLocalImage(
  kind: ImageKind,
  source: MediaSource,
  sourceId: string,
  variant: ImageVariant
): Promise<void> {
  const target = absolutePath(kind, source, sourceId, variant);
  try {
    await fs.unlink(target);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    // Other errors: ignore. Image cleanup is best-effort.
  }
}