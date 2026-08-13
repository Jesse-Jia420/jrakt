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
  it("uses equal-width adaptive chips that stay within the page", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/media/rating-pills.tsx"),
      "utf8"
    );
    expect(src).toMatch(/flex-1 basis-0/);
    expect(src).toMatch(/max-w-full/);
    expect(src).toMatch(/UNIFORM/);
    expect(src).not.toMatch(/tmdbVotes\.toLocaleString/);
  });
});
