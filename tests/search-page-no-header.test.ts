import { describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Regression: the /search page must NOT render its own top-of-page header
 * search input. The search experience is now provided by the bottom-docked
 * SearchDock component, matching the global search bar's active state.
 */

describe("/search page dock mode", () => {
  const root = path.resolve(__dirname, "..");

  test("/search page server component has no title header", () => {
    const page = path.join(root, "src/app/(app)/search/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).not.toMatch(/font-serif text-3xl/);
    expect(src).not.toMatch(/tSearch\("pageTitle"\)/);
  });

  test("SearchPageClient activates dock mode on mount", () => {
    const client = path.join(root, "src/components/search/search-page-client.tsx");
    const src = fs.readFileSync(client, "utf8");
    expect(src).toMatch(/searchModeStore\.activate/);
    expect(src).toMatch(/searchModeStore\.deactivate/);
  });

  test("SearchPageClient no longer renders the inline top search header", () => {
    const client = path.join(root, "src/components/search/search-page-client.tsx");
    const src = fs.readFileSync(client, "utf8");
    // The old top-of-page search header block had a Search icon, an
    // input wrapped in a form, and an X close button. The new dock-mode
    // bar lives inside SearchDock.
    expect(src).toMatch(/function SearchDock/);
    expect(src).toMatch(/fixed left-0 right-0 z-50/);
    // No more Search icon usage outside the dock (icon now lives in dockFlank/Home).
    expect(src).not.toMatch(/<Search className/);
  });

  test("SearchDock renders at the bottom and includes an input + close", () => {
    const client = path.join(root, "src/components/search/search-page-client.tsx");
    const src = fs.readFileSync(client, "utf8");
    expect(src).toMatch(/forwardRef<HTMLInputElement, SearchDockProps>/);
    expect(src).toMatch(/bottom-\[env\(safe-area-inset-bottom\)\]/);
    expect(src).toMatch(/onClose/);
  });

  test("onClose returns user to the previous tab via searchModeStore", () => {
    const client = path.join(root, "src/components/search/search-page-client.tsx");
    const src = fs.readFileSync(client, "utf8");
    expect(src).toMatch(/searchModeStore\.deactivate\(\)/);
    expect(src).toMatch(/previousTabHref/);
  });
});