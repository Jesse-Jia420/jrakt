import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import {
  downloadAndCacheImage,
  getImageRoot,
} from "@/lib/cache/image-store";

/**
 * GET /api/image/[...path]
 *
 * Streams a locally cached image (posters/backdrops/profiles written by
 * `downloadAndCacheImage()`) with aggressive immutable caching. The path
 * argument is the relative path stored on MediaItem.localPosterPath /
 * MediaItem.localBackdropPath / Person.localProfilePath — e.g.
 * "movie/tmdb/550_poster.webp" or "person/tmdb/138_profile.webp".
 *
 * Path traversal is rejected by resolving against `JRACT_IMAGE_DIR` and
 * checking that the result is contained within the root.
 *
 * When the file is missing but the relative path still points at a known
 * TMDB person/media row (stale DB pointer after an image-root wipe), we
 * re-download from TMDB once and serve the recovered WebP instead of a
 * permanent 404 — that is what was breaking Home Completion avatars.
 */

const IMAGE_ROOT = getImageRoot();

function contentTypeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".webp") return "image/webp";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".gif") return "image/gif";
  if (ext === ".avif") return "image/avif";
  return "application/octet-stream";
}

function serveFile(resolved: string, body: Buffer): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentTypeFor(resolved),
      "Content-Length": String(body.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

/**
 * person/tmdb/138_profile.webp → re-fetch TMDB profile and rewrite DB.
 * movie|tv/tmdb/550_poster.webp (and _backdrop) → same for MediaItem.
 */
async function tryRecoverMissing(joined: string): Promise<string | null> {
  const personMatch = /^person\/([^/]+)\/([^/_]+)_profile\.webp$/.exec(joined);
  if (personMatch) {
    const [, source, sourceId] = personMatch;
    if (source !== "tmdb") return null;
    const person = await prisma.person
      .findFirst({
        where: { source, sourceId },
        select: { id: true, profilePath: true },
      })
      .catch(() => null);
    if (!person?.profilePath) return null;
    const relative = await downloadAndCacheImage(
      `https://image.tmdb.org/t/p/original${person.profilePath}`,
      "person",
      "tmdb",
      sourceId,
      "profile"
    );
    if (!relative) return null;
    await prisma.person
      .update({
        where: { id: person.id },
        data: {
          localProfilePath: relative,
          profileDownloadedAt: new Date(),
        },
      })
      .catch(() => {
        /* best-effort */
      });
    return relative;
  }

  const mediaMatch =
    /^(movie|tv)\/tmdb\/(\d+)_(poster|backdrop)\.webp$/.exec(joined);
  if (mediaMatch) {
    const [, kind, tmdbIdStr, variant] = mediaMatch;
    const tmdbId = Number(tmdbIdStr);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
    const item = await prisma.mediaItem
      .findFirst({
        where: { mediaType: kind, tmdbId },
        select: {
          id: true,
          posterPath: true,
          backdropPath: true,
        },
      })
      .catch(() => null);
    if (!item) return null;
    const remote =
      variant === "poster" ? item.posterPath : item.backdropPath;
    if (!remote) return null;
    const relative = await downloadAndCacheImage(
      `https://image.tmdb.org/t/p/original${remote}`,
      kind as "movie" | "tv",
      "tmdb",
      String(tmdbId),
      variant as "poster" | "backdrop"
    );
    if (!relative) return null;
    await prisma.mediaItem
      .update({
        where: { id: item.id },
        data:
          variant === "poster"
            ? { localPosterPath: relative, posterDownloadedAt: new Date() }
            : {
                localBackdropPath: relative,
                backdropDownloadedAt: new Date(),
              },
      })
      .catch(() => {
        /* best-effort */
      });
    return relative;
  }

  return null;
}

export async function GET(
  _req: Request,
  ctx: { params: { path?: string[] } }
) {
  const segments = ctx.params?.path;
  if (!segments || segments.length === 0) {
    return new Response(null, { status: 404 });
  }

  const joined = segments.join("/");
  let resolved = path.resolve(IMAGE_ROOT, joined);
  const rootResolved = path.resolve(IMAGE_ROOT);

  // Reject any path that escapes the image root.
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return new Response(null, { status: 404 });
  }

  if (!fs.existsSync(resolved)) {
    const recovered = await tryRecoverMissing(joined).catch(() => null);
    if (!recovered) {
      return new Response(null, { status: 404 });
    }
    resolved = path.resolve(IMAGE_ROOT, recovered);
    if (
      resolved !== rootResolved &&
      !resolved.startsWith(rootResolved + path.sep)
    ) {
      return new Response(null, { status: 404 });
    }
  }

  const stat = await fs.promises.stat(resolved).catch(() => null);
  if (!stat || !stat.isFile()) {
    return new Response(null, { status: 404 });
  }

  const body = await fs.promises.readFile(resolved).catch(() => null);
  if (!body) {
    return new Response(null, { status: 404 });
  }

  return serveFile(resolved, body);
}
