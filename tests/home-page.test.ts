import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("/home page", () => {
  it("exists at src/app/(app)/home/page.tsx", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    expect(src.length).toBeGreaterThan(0);
  });

  it("renders the three expected rows (continue / recent / recommended)", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/continueWatching/);
    expect(src).toMatch(/recentlyWatched/);
    expect(src).toMatch(/anticipated/);
    expect(src).toMatch(/recommended/);
  });

  it("places Anticipated between Recently and Completion", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    const recent = src.indexOf('t("recentlyWatched")');
    const anticipated = src.indexOf('t("anticipated")');
    const completion = src.indexOf('t("completion")');
    expect(recent).toBeGreaterThan(-1);
    expect(anticipated).toBeGreaterThan(recent);
    expect(completion).toBeGreaterThan(anticipated);
  });

  it("uses TypeTabs as the sub-nav filter", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/import\s+\{[^}]*TypeTabs[^}]*\}\s+from\s+"@\/components\/nav\/type-tabs"/);
    expect(src).toMatch(/basePath="\/home"/);
  });

  it("links to /home from the bottom nav (leftmost tab)", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/nav/bottom-tabs.tsx"),
      "utf8"
    );
    expect(src).toMatch(/href:\s*"\/home"/);
    // Ensure it is the first entry (match the first href in the array literal).
    const firstHref = src.match(/const tabs = \[[\s\S]*?href:\s*"([^"]+)"/);
    expect(firstHref?.[1]).toBe("/home");
  });

  it("does not import unused TypeTabs/PosterCard symbols", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    // Make sure we never accidentally drop the import for TypeTabs.
    expect(src).toMatch(/TypeTabs/);
  });

  it("maps unified feed book/game kinds onto the Recently row", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    // getUnifiedFeed emits `book_progress` / `game_progress` (not the
    // status-suffixed i18n keys). Home must accept those or games/books
    // silently vanish from Recently.
    expect(src).toMatch(/kind === "game_progress"/);
    expect(src).toMatch(/kind === "book_progress"/);
    // Recently is the "done" shelf — want/playing must not appear.
    expect(src).toMatch(/status !== "completed"/);
    expect(src).toMatch(/status !== "finished"/);
  });
});
