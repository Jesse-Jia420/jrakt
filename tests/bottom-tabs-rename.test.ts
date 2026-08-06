import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("bottom-tabs relabel", () => {
  it("BottomTabs now uses a 4-tab grid (Home / Discover / Favorites / My)", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/nav/bottom-tabs.tsx"),
      "utf8"
    );
    expect(src).toMatch(/grid-cols-4/);
    expect(src).not.toMatch(/grid-cols-5/);
    // The history tab is gone.
    expect(src).not.toMatch(/"\/history"/);
  });

  it("BottomTabs labels use nav.discover / nav.favorites", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/nav/bottom-tabs.tsx"),
      "utf8"
    );
    expect(src).toMatch(/label:\s*"discover"/);
    expect(src).toMatch(/label:\s*"favorites"/);
    // Old labels removed.
    expect(src).not.toMatch(/label:\s*"media"/);
    expect(src).not.toMatch(/label:\s*"lists"/);
    expect(src).not.toMatch(/label:\s*"history"/);
  });

  it("BottomTabs uses Sparkles for Discover and Star for Favorites", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/nav/bottom-tabs.tsx"),
      "utf8"
    );
    expect(src).toMatch(/Sparkles/);
    expect(src).toMatch(/Star/);
    // Old icons no longer imported.
    expect(src).not.toMatch(/LayoutGrid/);
    expect(src).not.toMatch(/History[^a-zA-Z]/);
    expect(src).not.toMatch(/ListPlus/);
  });

  it("layout.tsx top-nav mirrors the bottom-tabs relabel", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/layout.tsx"),
      "utf8"
    );
    expect(src).toMatch(/label:\s*"discover"/);
    expect(src).toMatch(/label:\s*"favorites"/);
    expect(src).not.toMatch(/"\/history"/);
  });

  it("search-bar topLevelHref no longer treats /history as a top-level hub", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/global-search-bar.tsx"),
      "utf8"
    );
    // The hub list must NOT include /history.
    expect(src).not.toMatch(/hubs\s*=\s*\[\s*"\/home"\s*,\s*"\/library"\s*,\s*"\/lists"\s*,\s*"\/history"\s*,\s*"\/me"\s*\]/);
    // tabFor must not return a History icon entry.
    expect(src).not.toMatch(/case\s*"\/history":/);
  });

  it("home dictionary gains 'viewAll' in both locales", async () => {
    const en = await readFile(
      path.join(process.cwd(), "src/i18n/dictionaries/en.ts"),
      "utf8"
    );
    const zh = await readFile(
      path.join(process.cwd(), "src/i18n/dictionaries/zh.ts"),
      "utf8"
    );
    expect(en).toMatch(/viewAll:\s*"View all"/);
    expect(zh).toMatch(/viewAll:\s*"查看全部"/);
  });

  it("home page shows a 'View all' link on the recentlyWatched row, pointing at /history", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/app/(app)/home/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/href="\/history"/);
    expect(src).toMatch(/t\("viewAll"\)/);
  });

  it("nav dictionary gains 'favorites' in both locales", async () => {
    const en = await readFile(
      path.join(process.cwd(), "src/i18n/dictionaries/en.ts"),
      "utf8"
    );
    const zh = await readFile(
      path.join(process.cwd(), "src/i18n/dictionaries/zh.ts"),
      "utf8"
    );
    expect(en).toMatch(/favorites:\s*"Favorites"/);
    expect(zh).toMatch(/favorites:\s*"收藏"/);
  });
});
