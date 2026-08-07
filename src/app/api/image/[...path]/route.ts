import fs from "node:fs";
import path from "node:path";

/**
 * GET /api/image/[...path]
 *
 * Streams a locally cached image (posters/backdrops written by
 * `downloadAndCacheImage()`) with aggressive immutable caching. The path
 * argument is the relative path stored on MediaItem.localPosterPath /
 * MediaItem.localBackdropPath — e.g. "movie/tmdb/550_poster.webp".
 *
 * Path traversal is rejected by resolving against `JRACT_IMAGE_DIR` and
 * checking that the result is contained within the root. 404 returns an
 * empty body so Next.js doesn't try to render an error page on missing
 * images.
 */

const IMAGE_ROOT =
  process.env.JRACT_IMAGE_DIR?.trim() || path.resolve(process.cwd(), "data/images");

function contentTypeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".webp") return "image/webp";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".gif") return "image/gif";
  if (ext === ".avif") return "image/avif";
  return "application/octet-stream";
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
  const resolved = path.resolve(IMAGE_ROOT, joined);
  const rootResolved = path.resolve(IMAGE_ROOT);

  // Reject any path that escapes the image root.
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return new Response(null, { status: 404 });
  }

  if (!fs.existsSync(resolved)) {
    return new Response(null, { status: 404 });
  }

  const stat = await fs.promises.stat(resolved).catch(() => null);
  if (!stat || !stat.isFile()) {
    return new Response(null, { status: 404 });
  }

  const body = await fs.promises.readFile(resolved).catch(() => null);
  if (!body) {
    return new Response(null, { status: 404 });
  }

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentTypeFor(resolved),
      "Content-Length": String(body.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}