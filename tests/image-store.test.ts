/**
 * Tests for src/lib/cache/image-store.ts and /api/image/[...path]/route.ts.
 *
 * Strategy: stub `sharp` to a no-op, point JRACT_IMAGE_DIR at a tmp
 * directory, and stub `globalThis.fetch` so the downloader doesn't hit
 * the network. We then exercise:
 *
 *   - localImagePath() — pure function layout
 *   - downloadAndCacheImage() — happy path + failure path
 *   - GET /api/image/[...path] — path traversal rejection + 404
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Stub sharp so we don't need a native lib roundtrip. The image-store
// file does `import sharp from "sharp"` (default import) and then calls
// `sharp(buffer).webp({...}).toFile(target)`. The mock below exposes a
// `default` callable that returns the same chain.
const sharpWebpMock = vi.fn(() => ({
  toFile: vi.fn(async (target: string) => {
    await fs.writeFile(target, Buffer.from("RIFF_WEBP_SENTINEL"));
    return { format: "webp" };
  }),
}));
const sharpCallMock = vi.fn(() => ({
  webp: sharpWebpMock,
}));
const sharpDefault = sharpCallMock as unknown as (input: unknown) => unknown;
vi.mock("sharp", () => ({
  default: sharpDefault,
  sharp: sharpDefault,
}));

// Stub fetch so the downloader doesn't go to the network.
const realFetch = globalThis.fetch;
let fetchMock = vi.fn();

// The image-store module captures JRACT_IMAGE_DIR at import time, so we
// have to provision the tmp directory BEFORE we dynamically import it.
// Doing this at module top level keeps the test file sync.
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jrakt-image-"));
process.env.JRACT_IMAGE_DIR = tmpRoot;

const {
  downloadAndCacheImage,
  deleteLocalImage,
  localImagePath,
} = await import("@/lib/cache/image-store");
const { GET: imageRoute } = await import("@/app/api/image/[...path]/route");

beforeAll(() => {
  globalThis.fetch = fetchMock as any;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  if (tmpRoot) {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

beforeEach(() => {
  fetchMock.mockReset();
  sharpWebpMock.mockClear();
  sharpCallMock.mockClear();
});

function pngBytes(): Buffer {
  // 1x1 transparent PNG, valid for our stubbed `sharp`.
  return Buffer.from(
    "89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C636000000000050001A5F645400000000049454E44AE426082",
    "hex"
  );
}

describe("localImagePath", () => {
  it("lays out as <kind>/<source>/<sourceId>_<variant>.webp", () => {
    expect(localImagePath("movie", "tmdb", "550", "poster")).toBe(
      "movie/tmdb/550_poster.webp"
    );
    expect(localImagePath("tv", "tmdb", "1399", "backdrop")).toBe(
      "tv/tmdb/1399_backdrop.webp"
    );
    expect(localImagePath("book", "openlibrary", "OL45804W", "poster")).toBe(
      "book/openlibrary/OL45804W_poster.webp"
    );
  });
});

describe("downloadAndCacheImage", () => {
  it("downloads, transcodes, and writes the file on success", async () => {
    fetchMock.mockImplementationOnce(async () => {
      const ab = pngBytes();
      return {
        ok: true,
        arrayBuffer: async () => ab.buffer,
      };
    });

    const rel = await downloadAndCacheImage(
      "https://image.tmdb.org/t/p/original/abc.jpg",
      "movie",
      "tmdb",
      "550",
      "poster"
    );
    expect(rel).toBe("movie/tmdb/550_poster.webp");

    const abs = path.join(tmpRoot, "movie/tmdb/550_poster.webp");
    const stat = await fs.stat(abs);
    expect(stat.isFile()).toBe(true);
  });

  it("returns null on empty URL", async () => {
    expect(await downloadAndCacheImage("", "movie", "tmdb", "550", "poster")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null when upstream returns non-OK", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false } as any);
    const out = await downloadAndCacheImage(
      "https://image.tmdb.org/missing.jpg",
      "movie",
      "tmdb",
      "551",
      "poster"
    );
    expect(out).toBeNull();
  });

  it("returns null on fetch network failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNRESET"));
    const out = await downloadAndCacheImage(
      "https://image.tmdb.org/down.jpg",
      "movie",
      "tmdb",
      "552",
      "poster"
    );
    expect(out).toBeNull();
  });

  it("skips the network when the file is already on disk", async () => {
    // Pre-seed the file.
    const rel = "movie/tmdb/553_poster.webp";
    const abs = path.join(tmpRoot, rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, Buffer.from("cached"));

    const out = await downloadAndCacheImage(
      "https://image.tmdb.org/cached.jpg",
      "movie",
      "tmdb",
      "553",
      "poster"
    );
    expect(out).toBe(rel);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deleteLocalImage swallows ENOENT", async () => {
    await expect(
      deleteLocalImage("movie", "tmdb", "9999", "poster")
    ).resolves.toBeUndefined();
  });
});

describe("GET /api/image/[...path]", () => {
  it("returns 404 for an empty path", async () => {
    const res = await imageRoute(new Request("http://x/api/image"), {
      params: { path: [] },
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 for a missing file inside the root", async () => {
    const res = await imageRoute(new Request("http://x/api/image"), {
      params: { path: ["movie", "tmdb", "does_not_exist.webp"] },
    });
    expect(res.status).toBe(404);
  });

  it("rejects path traversal attempts", async () => {
    const res = await imageRoute(new Request("http://x/api/image"), {
      params: { path: ["..", "..", "package.json"] },
    });
    expect(res.status).toBe(404);
  });

  it("streams the file with immutable cache headers", async () => {
    const rel = "movie/tmdb/stream_poster.webp";
    const abs = path.join(tmpRoot, rel);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, Buffer.from("RENDERED"));

    const res = await imageRoute(new Request("http://x/api/image"), {
      params: { path: rel.split("/") },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable"
    );
    const body = Buffer.from(await res.arrayBuffer());
    expect(body.toString()).toBe("RENDERED");
  });
});
