import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Wiring checks for the list-page prewarm pipeline.
 *
 * Browsing /library, /search, /history, or /lists should *write* to the
 * local cache (MediaItem + Credit + Person), not just *read* from it.
 * These tests assert that each list page wires in the prewarm helper
 * without blocking the response.
 */

describe("list-page prewarm wiring", () => {
  const root = join(__dirname, "..");

  it("exports a prewarm helper module", () => {
    expect(() =>
      readFileSync(join(root, "src/lib/prewarm.ts"), "utf8")
    ).not.toThrow();
  });

  it("helper exposes dedupe + schedule + prewarm", () => {
    const src = readFileSync(join(root, "src/lib/prewarm.ts"), "utf8");
    expect(src).toMatch(/export\s+function\s+dedupePrewarm/);
    expect(src).toMatch(/export\s+function\s+schedulePrewarm/);
    expect(src).toMatch(/export\s+async\s+function\s+prewarmMediaItem/);
    expect(src).toMatch(/export\s+async\s+function\s+prewarmMediaItems/);
  });

  it("skips persistMovieCredits when credits already exist", () => {
    // Avoids hitting the TMDB credits endpoint on every page load.
    const src = readFileSync(join(root, "src/lib/prewarm.ts"), "utf8");
    expect(src).toMatch(/credit\.count/);
    expect(src).toMatch(/have\s*===\s*0/);
  });

  it("uses unstable_after with setImmediate fallback", () => {
    const src = readFileSync(join(root, "src/lib/prewarm.ts"), "utf8");
    expect(src).toMatch(/unstable_after/);
    expect(src).toMatch(/setImmediate/);
  });

  it("library views wire in schedulePrewarm", () => {
    const files = [
      "src/components/library/all-browse.tsx",
      "src/components/library/movies-browse.tsx",
      "src/components/library/shows-browse.tsx",
      "src/components/library/anime-browse.tsx",
      "src/components/library/manga-browse.tsx",
      "src/components/library/books-browse.tsx",
      "src/components/library/games-browse.tsx",
    ];
    for (const f of files) {
      const src = readFileSync(join(root, f), "utf8");
      expect(src, `${f} should call schedulePrewarm`).toMatch(/schedulePrewarm\s*\(/);
    }
  });

  it("search APIs wire in schedulePrewarm", () => {
    const files = [
      "src/app/api/search/global/route.ts",
      "src/app/api/search/top/route.ts",
    ];
    for (const f of files) {
      const src = readFileSync(join(root, f), "utf8");
      expect(src, `${f} should call schedulePrewarm`).toMatch(/schedulePrewarm\s*\(/);
      expect(src, `${f} should build a prewarm list`).toMatch(/Prewarm/);
    }
  });

  it("history and lists pages already read from local DB so no prewarm needed", () => {
    // History (`getUnifiedFeed`) and lists (`prisma.customList.findUnique`)
    // already return MediaItem rows joined from the local DB. There is no
    // upstream API call to prewarm. Assert the read path stays local.
    const history = readFileSync(join(root, "src/lib/feed.ts"), "utf8");
    expect(history).toMatch(/mediaItem:\s*\{/);

    const lists = readFileSync(join(root, "src/app/(app)/lists/[id]/page.tsx"), "utf8");
    expect(lists).toMatch(/prisma\.customList/);
  });
});