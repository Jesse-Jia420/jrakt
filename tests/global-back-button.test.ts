import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

describe("global back button", () => {
  const root = join(__dirname, "..");

  it("ships a GlobalBackButton component", () => {
    const path = join(root, "src/components/nav/global-back-button.tsx");
    expect(existsSync(path)).toBe(true);
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/usePathname/);
    expect(src).toMatch(/router\.back/);
    expect(src).toMatch(/ArrowLeft/);
    expect(src).toMatch(/fixed left-2/);
  });

  it("treats /home /library /lists /me as top-level hubs (no back button)", () => {
    const path = join(root, "src/components/nav/global-back-button.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/TOP_LEVEL_HUBS.*Set\(\[.*\/home.*\/library.*\/lists.*\/me/);
  });

  it("suppresses the button on /search (which owns its own focus UI)", () => {
    const path = join(root, "src/components/nav/global-back-button.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/pathname === "\/search"/);
  });

  it("mounts the button in (app)/layout.tsx", () => {
    const path = join(root, "src/app/(app)/layout.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/GlobalBackButton/);
    expect(src).toMatch(/@\/components\/nav\/global-back-button/);
  });

  it("search bar conditionally reserves a left gutter only when back button is visible", () => {
    const path = join(root, "src/components/search/global-search-bar.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/useHasBackButton/);
    expect(src).toMatch(/hasBackButton \? "pl-\[3\.75rem\]" : "pl-2"/);
  });

  it("back button publishes its visibility via the search-mode store", () => {
    const path = join(root, "src/components/nav/global-back-button.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/searchModeStore\.setHasBackButton/);
  });

  it("search bar and back button share matching mobile/desktop heights", () => {
    const bar = readFileSync(join(root, "src/components/search/global-search-bar.tsx"), "utf8");
    const back = readFileSync(join(root, "src/components/nav/global-back-button.tsx"), "utf8");
    // Both must use h-11 on mobile and h-12 on desktop so they sit in the
    // same row as a unified dock strip.
    expect(bar).toMatch(/h-11.*md:h-12/);
    expect(back).toMatch(/h-11 w-11/);
    expect(back).toMatch(/md:h-12 md:w-12/);
  });

  it("search mode store tracks hasBackButton", () => {
    const path = join(root, "src/lib/stores/search-mode.ts");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/hasBackButton/);
    expect(src).toMatch(/setHasBackButton/);
  });

  it("no detail page renders the legacy BackButton anymore", () => {
    const detailPages = [
      "src/app/(app)/movies/[id]/page.tsx",
      "src/app/(app)/shows/[id]/page.tsx",
      "src/app/(app)/anime/[id]/page.tsx",
      "src/app/(app)/manga/[id]/page.tsx",
      "src/app/(app)/books/[id]/page.tsx",
      "src/app/(app)/games/[id]/page.tsx",
    ];
    for (const rel of detailPages) {
      const src = readFileSync(join(root, rel), "utf8");
      expect(src, rel).not.toMatch(/<BackButton\b/);
      expect(src, rel).not.toMatch(/from "@\/components\/nav\/back-button"/);
    }
  });
});