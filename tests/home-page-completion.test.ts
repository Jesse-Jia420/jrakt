import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Sanity checks for the home page's "completion" section:
 *   - the section is rendered below the 观看记录 ("recentlyWatched") section
 *   - the right component is wired in
 *   - i18n keys exist in both dictionaries
 */

describe("home page completion section", () => {
  const root = join(__dirname, "..");

  it("renders the completion section after recently watched", () => {
    const src = readFileSync(join(root, "src/app/(app)/home/page.tsx"), "utf8");
    const recentlyIdx = src.indexOf("recentlyWatched");
    // Look for the section header "{t(\"completion\")}" — guards against
    // matching the unrelated `directorCompletionEnabled` flag.
    const completionIdx = src.indexOf('t("completion")');
    const recommendedIdx = src.indexOf("recommended");
    expect(recentlyIdx).toBeGreaterThan(-1);
    expect(completionIdx).toBeGreaterThan(recentlyIdx);
    expect(completionIdx).toBeLessThan(recommendedIdx);
  });

  it("wires in the DirectorCompletionRowView component", () => {
    const src = readFileSync(join(root, "src/app/(app)/home/page.tsx"), "utf8");
    expect(src).toMatch(/import\s+\{[^}]*DirectorCompletionRowView/);
    expect(src).toMatch(/<DirectorCompletionRowView/);
  });

  it("calls getDirectorCompletions in the data fetch", () => {
    const src = readFileSync(join(root, "src/app/(app)/home/page.tsx"), "utf8");
    expect(src).toMatch(/getDirectorCompletions/);
  });

  it("has i18n keys in zh and en dictionaries", () => {
    const en = readFileSync(join(root, "src/i18n/dictionaries/en.ts"), "utf8");
    const zh = readFileSync(join(root, "src/i18n/dictionaries/zh.ts"), "utf8");
    expect(en).toMatch(/completion:\s*"Completion"/);
    expect(en).toMatch(/emptyCompletion:\s*"/);
    expect(zh).toMatch(/completion:\s*"补完"/);
    expect(zh).toMatch(/emptyCompletion:\s*"/);
  });

  it("emits 5 directors max", () => {
    const src = readFileSync(join(root, "src/lib/director-completion.ts"), "utf8");
    expect(src).toMatch(/getDirectorCompletions\s*\(\s*[^,]+,\s*limit\s*=\s*5\s*\)/);
  });

  it("filters directors with < 2 watched", () => {
    const src = readFileSync(join(root, "src/lib/director-completion.ts"), "utf8");
    // PR-C switched the filter from a `watchedCount < 2` literal to a
    // watched-count check on the sorted filmography. Match either form.
    expect(src).toMatch(/(watchedCount\s*<\s*2|watched\s*<\s*2)/);
  });

  it("runs entirely off local cache (no TMDB calls)", () => {
    const src = readFileSync(join(root, "src/lib/director-completion.ts"), "utf8");
    // After PR-C the function should not import tmdb at all.
    expect(src).not.toMatch(/from\s+["']@\/lib\/tmdb["']/);
  });
});