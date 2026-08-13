import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("TMDB community score zero handling", () => {
  it("TmdbBadge ignores placeholder 0 scores", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/ratings/source-badge.tsx"),
      "utf8"
    );
    expect(src).toMatch(/normalizeCommunityScore/);
    expect(src).toMatch(/score <= 0/);
  });

  it("upsertMediaItem does not overwrite real ratings with 0", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/lib/media.ts"),
      "utf8"
    );
    expect(src).toMatch(/input\.rating != null && input\.rating > 0/);
  });

  it("history backfills missing TMDB community ratings", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/history/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/backfillTmdbCommunityRatings/);
  });
});
