import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Sanity checks that the cast/crew avatar row was wired into the
 * detail pages after the E2E functional test caught it missing.
 *
 * These are static checks on source — they confirm the regression
 * does not return without rendering a full runtime test against a
 * browser.
 */

describe("detail page author row", () => {
  const root = join(__dirname, "..");

  it("renders <AuthorRow> on /movies/[id]", () => {
    const src = readFileSync(
      join(root, "src/app/(app)/movies/[id]/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/import\s+\{[^}]*AuthorRow/);
    expect(src).toMatch(/<AuthorRow/);
    // Should be placed after the Overview section, before WatchProviders.
    const overviewIdx = src.indexOf("overview");
    const authorIdx = src.indexOf("<AuthorRow");
    const wpIdx = src.indexOf("WatchProviders tmdbId");
    expect(authorIdx).toBeGreaterThan(overviewIdx);
    expect(authorIdx).toBeLessThan(wpIdx);
  });

  it("renders <AuthorRow> on /shows/[id]", () => {
    const src = readFileSync(
      join(root, "src/app/(app)/shows/[id]/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/import\s+\{[^}]*AuthorRow/);
    expect(src).toMatch(/<AuthorRow/);
  });

  it("loads + lazily persists credits via loadMediaItemCredits / persistMovieCredits", () => {
    const movieSrc = readFileSync(
      join(root, "src/app/(app)/movies/[id]/page.tsx"),
      "utf8"
    );
    expect(movieSrc).toMatch(/loadMediaItemCredits/);
    expect(movieSrc).toMatch(/persistMovieCredits/);
  });

  it("has i18n keys in both dictionaries", () => {
    const en = readFileSync(
      join(root, "src/i18n/dictionaries/en.ts"),
      "utf8"
    );
    const zh = readFileSync(
      join(root, "src/i18n/dictionaries/zh.ts"),
      "utf8"
    );
    expect(en).toMatch(/castAndCrew:\s*"Cast & Crew"/);
    expect(en).toMatch(/director:\s*"Director"/);
    expect(en).toMatch(/actor:\s*"Cast"/);
    expect(en).toMatch(/writer:\s*"Writer"/);
    expect(zh).toMatch(/castAndCrew:\s*"演职人员"/);
    expect(zh).toMatch(/director:\s*"导演"/);
    expect(zh).toMatch(/actor:\s*"演员"/);
    expect(zh).toMatch(/writer:\s*"编剧"/);
  });

  it("fixes the kind namespace fallthrough in /people/[source]/[id]", () => {
    const src = readFileSync(
      join(root, "src/app/(app)/people/[source]/[id]/page.tsx"),
      "utf8"
    );
    // After the fix, the page should resolve `kind.*` keys via the
    // common translator instead of asking for a top-level "kind"
    // namespace that doesn't exist.
    expect(src).toMatch(/tc\(`kind\.\$\{mt\}/);
  });

  it("/shows/[id] uses persistTvCredits (not the movie variant)", () => {
    const src = readFileSync(
      join(root, "src/app/(app)/shows/[id]/page.tsx"),
      "utf8"
    );
    expect(src).toMatch(/persistTvCredits/);
    expect(src).not.toMatch(/persistMovieCredits/);
  });

  it("person-cache exposes persistTvCredits and tmdb exposes tvCredits", () => {
    const cache = readFileSync(
      join(root, "src/lib/person-cache.ts"),
      "utf8"
    );
    const tmdb = readFileSync(join(root, "src/lib/tmdb.ts"), "utf8");
    expect(cache).toMatch(/export\s+async\s+function\s+persistTvCredits/);
    expect(tmdb).toMatch(/tvCredits:/);
    expect(tmdb).toMatch(/aggregate_credits/);
  });

  it("AuthorRow renders directors → writers → actors in ONE horizontally scrollable row", () => {
    const src = readFileSync(
      join(root, "src/components/media/author-row.tsx"),
      "utf8"
    );
    // Single scrollable strip: one overflow-x-auto container.
    expect(src).toMatch(/overflow-x-auto/);
    expect((src.match(/overflow-x-auto/g) || []).length).toBe(1);
    // The old per-role grouping helper is gone.
    expect(src).not.toMatch(/function\s+groupCredits/);
    expect(src).not.toMatch(/AvatarGroup/);
    // The flatten helper orders directors before writers before actors.
    // Use a [\s\S] form so the regex tolerates the multi-line `?? ROLE_RANK.other`
    // guards that were added so unmapped roles no longer collapse to NaN.
    expect(src).toMatch(/ROLE_RANK\[a\.role\][\s\S]*?ROLE_RANK\[b\.role\]/);
    expect(src).toMatch(/ROLE_RANK\.other/);
    expect(src).toMatch(/director:\s*0/);
    expect(src).toMatch(/writer:\s*1/);
    expect(src).toMatch(/actor:\s*2/);
    // Each avatar renders a role tag for non-actor roles so the user
    // can tell what job they did in the unified row.
    expect(src).toMatch(/subtitleFor/);
    expect(src).toMatch(/data-author-role/);
  });
});