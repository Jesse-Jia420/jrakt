import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("history page status filters", () => {
  it("always keeps only finished books and completed games (including type=all)", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/history/page.tsx"),
      "utf8"
    );
    // Must not gate the filter on filterType === "book"|"game" alone —
    // that leaked want/reading into the default 全部 tab.
    expect(src).not.toMatch(
      /filterType === "book"[\s\S]*?bookStatus === "finished"[\s\S]*?filterType === "game"/
    );
    expect(src).toMatch(/kind === "book_progress".*bookStatus === "finished"/s);
    expect(src).toMatch(/kind === "game_progress".*gameStatus === "completed"/s);
  });
});
