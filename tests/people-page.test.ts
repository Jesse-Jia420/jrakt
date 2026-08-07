import { describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Smoke tests for the /people/[source]/[id] detail page.
 */

describe("/people/[source]/[id] page", () => {
  const root = path.resolve(__dirname, "..");

  test("page file exists with the right export shape", () => {
    const page = path.join(root, "src/app/(app)/people/[source]/[id]/page.tsx");
    expect(fs.existsSync(page)).toBe(true);
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/export default async function PersonPage/);
    expect(src).toMatch(/VALID_SOURCES/);
  });

  test("page has Person body, Company body, and not-found branches", () => {
    const page = path.join(root, "src/app/(app)/people/[source]/[id]/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/function PersonBody/);
    expect(src).toMatch(/function CompanyBody/);
    expect(src).toMatch(/notFoundBody/);
  });

  test("page calls person-cache helpers for cached/refresh logic", () => {
    const page = path.join(root, "src/app/(app)/people/[source]/[id]/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/findCachedPerson/);
    expect(src).toMatch(/getOrFetchTmdbPerson/);
    expect(src).toMatch(/findCachedCompany/);
  });

  test("page renders bio + filmography + completion + known-for-dept", () => {
    const page = path.join(root, "src/app/(app)/people/[source]/[id]/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/\{t\("bio"\)\}/);
    expect(src).toMatch(/FilmographySection/);
    expect(src).toMatch(/CompletionSection/);
    expect(src).toMatch(/knownForDepartment/);
  });

  test("person-page lib exports filmography + completion helpers", () => {
    const lib = path.join(root, "src/lib/person-page.ts");
    expect(fs.existsSync(lib)).toBe(true);
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/export async function getPersonFilmography/);
    expect(src).toMatch(/export async function getPersonCompletionFor/);
    expect(src).toMatch(/export interface PersonFilmography/);
  });

  test("filmography groups by role and sorts watched-first", () => {
    const lib = path.join(root, "src/lib/person-page.ts");
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/byRole/);
    expect(src).toMatch(/roleOrder/);
    expect(src).toMatch(/a.watched \? -1 : 1/);
  });

  test("completion percent is rounded", () => {
    const lib = path.join(root, "src/lib/person-page.ts");
    const src = fs.readFileSync(lib, "utf8");
    expect(src).toMatch(/Math\.round/);
  });

  test("i18n people namespace exists with bio / filmography / completion", () => {
    for (const file of ["src/i18n/dictionaries/zh.ts", "src/i18n/dictionaries/en.ts"]) {
      const src = fs.readFileSync(path.join(root, file), "utf8");
      expect(src, file).toMatch(/people:\s*\{/);
      expect(src, file).toMatch(/bio:/);
      expect(src, file).toMatch(/filmography:/);
      expect(src, file).toMatch(/completionBody:/);
      expect(src, file).toMatch(/role:.*director:/);
    }
  });

  test("page renders per-role posters via the FilmographyCard component", () => {
    const page = path.join(root, "src/app/(app)/people/[source]/[id]/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/function FilmographyCard/);
    expect(src).toMatch(/poster-aspect/);
    expect(src).toMatch(/characterName/);
  });
});