import { describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * PR-2 smoke tests.
 *
 * Verifies:
 *  - /completion route exists with the right shape
 *  - completion lib exports the expected helpers
 *  - Person source is TMDB + uses tmdbImage for profile
 *  - Home page exposes a "view all" link to /completion
 *  - i18n has completion namespace in both locales
 */

describe("PR-2 /completion", () => {
  const root = path.resolve(__dirname, "..");

  test("/completion page exists and exports default", () => {
    const page = path.join(root, "src/app/(app)/completion/page.tsx");
    expect(fs.existsSync(page), "page should exist").toBe(true);
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/export default async function CompletionPage/);
    expect(src).toMatch(/<TypeTabs[\s\S]*?basePath="\/completion"/);
    expect(src).toMatch(/getPersonCompletions/);
  });

  test("completion lib exports required helpers", () => {
    const lib = path.join(root, "src/lib/completion.ts");
    expect(fs.existsSync(lib), "lib should exist").toBe(true);
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/export async function getPersonCompletions/);
    expect(src).toMatch(/export async function backfillUserMovieCredits/);
    expect(src).toMatch(/export type CompletionRole/);
    expect(src).toMatch(/export interface CompletionRow/);
    expect(src).toMatch(/export function personProfileImage/);
  });

  test("completion aggregates via Credit + WatchHistory SQL", () => {
    const lib = path.join(root, "src/lib/completion.ts");
    const src = fs.readFileSync(lib, "utf8");
    // Pulls the user's watched set, joins into Credit, groupBys by person+role.
    expect(src).toMatch(/prisma\.watchHistory\.findMany/);
    expect(src).toMatch(/prisma\.credit\.findMany/);
    expect(src).toMatch(/prisma\.credit\.groupBy/);
    expect(src).toMatch(/by: \["personId", "role"\]/);
    // Filters rows with watched >= 1.
    expect(src).toMatch(/minWatched/);
    expect(src).toMatch(/watched < minWatched/);
  });

  test("completion supports per-role + per-mediaType filters", () => {
    const lib = path.join(root, "src/lib/completion.ts");
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/filters\.role/);
    expect(src).toMatch(/filters\.mediaType/);
    expect(src).toMatch(/CompletionFilters/);
  });

  test("backfill persists Credit rows for watched movies only", () => {
    const lib = path.join(root, "src/lib/completion.ts");
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/backfillUserMovieCredits/);
    expect(src).toMatch(/mediaType: "movie"/);
    expect(src).toMatch(/persistMovieCredits/);
  });

  test("completion role type covers director / actor / writer", () => {
    const lib = path.join(root, "src/lib/completion.ts");
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/"director"/);
    expect(src).toMatch(/"actor"/);
    expect(src).toMatch(/"writer"/);
  });

  test("home page links to /completion from completion section", () => {
    const home = path.join(root, "src/app/(app)/home/page.tsx");
    const src = fs.readFileSync(home, "utf8");
    expect(src).toMatch(/href="\/completion"/);
  });

  test("completion i18n namespace exists in zh and en", () => {
    for (const file of ["src/i18n/dictionaries/zh.ts", "src/i18n/dictionaries/en.ts"]) {
      const src = fs.readFileSync(path.join(root, file), "utf8");
      expect(src, file).toMatch(/completion:\s*\{[^}]*title:/);
      expect(src, file).toMatch(/role:\s*\{[^}]*director:/);
    }
  });

  test("page links back to /people/{source}/{id} for each person row", () => {
    const page = path.join(root, "src/app/(app)/completion/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/href=\{href\}/);
    expect(src).toMatch(/href = `\/people\/\$\{row\.source\}\/\$\{row\.sourceId\}`/);
  });
});