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

  it("search bar in dock mode leaves room for the back button on mobile", () => {
    const path = join(root, "src/components/search/global-search-bar.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/pl-\[3\.75rem\]/);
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