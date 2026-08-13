import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("unwatch restores 想看", () => {
  it("markUnwatched adds the title back to the default list", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/actions.ts"),
      "utf8"
    );
    expect(src).toMatch(/export async function markUnwatched/);
    expect(src).toMatch(/addMediaItemToDefaultList/);
    // markWatched should leave 想看
    expect(src).toMatch(
      /export async function markWatched[\s\S]*?removeMediaItemFromDefaultList/
    );
  });
});

describe("detail rating pills are full-width labeled", () => {
  it("defaults to non-compact labeled TMDB/IMDb/RT/Douban strip", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/media/rating-pills.tsx"),
      "utf8"
    );
    expect(src).toMatch(/compact = false/);
    expect(src).toMatch(/SourceLabel>TMDB/);
    expect(src).toMatch(/SourceLabel>IMDb/);
    expect(src).toMatch(/SourceLabel>RT/);
    expect(src).toMatch(/SourceLabel>豆瓣/);
  });
});
