/**
 * Pure-function + wiring tests for IMDb metadata self-heal.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  mergeImdbIdIntoMetadata,
  metadataMissingImdbId,
  normalizeImdbId,
  parseImdbIdFromMetadata,
} from "@/lib/imdb-metadata";

describe("imdb-metadata helpers", () => {
  it("parses tt ids and rejects junk", () => {
    expect(parseImdbIdFromMetadata(null)).toBeNull();
    expect(parseImdbIdFromMetadata("{bad")).toBeNull();
    expect(parseImdbIdFromMetadata(JSON.stringify({ imdb_id: "tt1527793" }))).toBe(
      "tt1527793"
    );
    expect(parseImdbIdFromMetadata(JSON.stringify({ imdb_id: "1527793" }))).toBeNull();
    expect(normalizeImdbId(" tt0903747 ")).toBe("tt0903747");
    expect(normalizeImdbId("nm123")).toBeNull();
  });

  it("detects missing imdb_id", () => {
    expect(metadataMissingImdbId(null)).toBe(true);
    expect(metadataMissingImdbId(JSON.stringify({ imdbRating: "7.5" }))).toBe(true);
    expect(
      metadataMissingImdbId(JSON.stringify({ imdb_id: "tt1527793", imdbRating: "7.5" }))
    ).toBe(false);
  });

  it("merges imdb_id without wiping sibling keys", () => {
    const merged = mergeImdbIdIntoMetadata(
      JSON.stringify({ imdbRating: "8.1", rottenTomatoes: "92%" }),
      "tt1375666"
    );
    const parsed = JSON.parse(merged);
    expect(parsed.imdb_id).toBe("tt1375666");
    expect(parsed.imdbRating).toBe("8.1");
    expect(parsed.rottenTomatoes).toBe("92%");
  });
});

describe("imdb self-heal wiring", () => {
  it("cron runner includes backfill-imdb", () => {
    const src = readFileSync(
      join(process.cwd(), "worker/cron-runner.ts"),
      "utf8"
    );
    expect(src).toMatch(/\/api\/cron\/backfill-imdb/);
    expect(src).toMatch(/label:\s*"backfill-imdb"/);
  });

  it("dispatcher schedules ensure on cache hits", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/cache/media-item-cache.ts"),
      "utf8"
    );
    expect(src).toMatch(/scheduleEnsureImdbIdFromItem/);
  });

  it("cacheMediaItem no longer blank-writes metadata on update", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/media.ts"), "utf8");
    expect(src).toMatch(/mergeImdbIdIntoMetadata/);
    expect(src).toMatch(/scheduleEnsureImdbId/);
    // Old wipe pattern: update always set metadata to null for TV / missing id
    expect(src).not.toMatch(
      /mediaType === "movie" && item\.imdb_id\s*\?\s*JSON\.stringify\(\{\s*imdb_id/
    );
  });

  it("movie detail falls back to TMDB imdb_id and persists", () => {
    const src = readFileSync(
      join(process.cwd(), "src/app/(app)/movies/[id]/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/persistImdbIdToMediaItem/);
    expect(src).toMatch(/normalizeImdbId\(detail\.imdb_id\)/);
  });
});

describe("backfillMissingImdbIds module exports", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("exports the batch entry used by cron", async () => {
    const mod = await import("@/lib/imdb-metadata");
    expect(typeof mod.backfillMissingImdbIds).toBe("function");
    expect(typeof mod.ensureImdbIdForMediaItem).toBe("function");
    expect(typeof mod.scheduleEnsureImdbId).toBe("function");
  });
});
