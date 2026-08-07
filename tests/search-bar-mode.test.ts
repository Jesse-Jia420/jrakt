import { describe, it, expect, beforeEach } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";

describe("search-bar dock mode", () => {
  it("creates a search-mode store at src/lib/stores/search-mode.ts", async () => {
    const { existsSync } = await import("node:fs");
    expect(
      existsSync(path.join(process.cwd(), "src/lib/stores/search-mode.ts"))
    ).toBe(true);
  });

  it("GlobalSearchBar wires activate/deactivate through the store", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/global-search-bar.tsx"),
      "utf8"
    );
    expect(src).toMatch(/searchModeStore\.activate/);
    expect(src).toMatch(/searchModeStore\.deactivate/);
    expect(src).toMatch(/data-search-bar/);
    expect(src).toMatch(/data-active/);
  });

  it("GlobalSearchBar no longer hides itself on /me", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/global-search-bar.tsx"),
      "utf8"
    );
    // The old behaviour was `pathname === "/me"`; the new behaviour keeps
    // the bar visible on /me (the personal hub).
    expect(src).not.toMatch(/pathname === "\/me"/);
  });

  it("GlobalSearchBar renders an X close button when active", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/global-search-bar.tsx"),
      "utf8"
    );
    expect(src).toMatch(/aria-label=\{tCommon\("close"\)\}/);
  });

  it("GlobalSearchBar shows the previous-tab icon as the left flank when active", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/global-search-bar.tsx"),
      "utf8"
    );
    expect(src).toMatch(/ActiveTabFlank/);
    expect(src).toMatch(/tabFor/);
  });

  it("ActiveTabFlank navigates back to the captured previous tab on click", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/global-search-bar.tsx"),
      "utf8"
    );
    // The flank must be a real interactive element (button or link),
    // not a passive <span>.
    expect(src).toMatch(/<button[\s\S]*ActiveTabFlank/);
    // It must perform a navigation to the captured href, not just an icon.
    expect(src).toMatch(/window\.location\.assign\(href\)/);
  });

  it("SearchDock's left flank navigates back to the previous tab", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/search/search-page-client.tsx"),
      "utf8"
    );
    // The dock on /search renders a button (not a span) that reads the
    // captured previousTabHref from the store and routes to it.
    expect(src).toMatch(/window\.location\.assign\(previousTabHref\)/);
    // dockFlank must accept an href arg so the icon matches the source.
    expect(src).toMatch(/function dockFlank\(href: string\)/);
  });

  it("BottomTabs subscribes to the search-mode store and fades out when active", async () => {
    const src = await readFile(
      path.join(process.cwd(), "src/components/nav/bottom-tabs.tsx"),
      "utf8"
    );
    expect(src).toMatch(/useSyncExternalStore/);
    expect(src).toMatch(/searchModeStore/);
    expect(src).toMatch(/data-search-active/);
    expect(src).toMatch(/opacity-0/);
    expect(src).toMatch(/transition-all/);
  });

  it("common dictionary gains a 'close' key in both locales", async () => {
    const en = await readFile(
      path.join(process.cwd(), "src/i18n/dictionaries/en.ts"),
      "utf8"
    );
    const zh = await readFile(
      path.join(process.cwd(), "src/i18n/dictionaries/zh.ts"),
      "utf8"
    );
    expect(en).toMatch(/close:\s*"Close"/);
    expect(zh).toMatch(/close:\s*"关闭"/);
  });
});
