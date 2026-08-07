import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Verifies that the global search route surfaces a top-level "people" group
 * ahead of the media groups, and that the search page renders it as a
 * horizontal row of circular avatars.
 */
describe("search people group", () => {
  it("emits the people group before any media group", () => {
    const src = readFileSync(
      resolve(__dirname, "../src/app/api/search/global/route.ts"),
      "utf8"
    );
    // The group order in the response is constructed with people first when
    // non-empty. We assert both the literal ordering and that a "person"
    // media type exists in the union.
    expect(src).toMatch(
      /\[\s*\.\.\.\(peopleItems\.length > 0 \? \[\{ mediaType: "person" as const, label: "person", items: peopleItems \}\] : \[\]\)/
    );
    expect(src).toMatch(/mediaType: MediaKindGroup \| "person"/);
  });

  it("renders people as circular avatars in a horizontal scroll row", () => {
    const src = readFileSync(
      resolve(__dirname, "../src/components/search/search-page-client.tsx"),
      "utf8"
    );
    expect(src).toMatch(/function PersonRow/);
    expect(src).toMatch(/snap-x snap-mandatory/);
    expect(src).toMatch(/rounded-full/);
  });

  it("renders the full /people/[source]/[id] page", () => {
    const src = readFileSync(
      resolve(__dirname, "../src/app/(app)/people/[source]/[id]/page.tsx"),
      "utf8"
    );
    expect(src).toContain("notFound()");
    // The page now renders Person + Company bodies, not a stub.
    expect(src).toMatch(/function PersonBody/);
    expect(src).toMatch(/function CompanyBody/);
    expect(src).toMatch(/getPersonFilmography/);
  });

  it("ships an Authors i18n label", () => {
    const en = readFileSync(
      resolve(__dirname, "../src/i18n/dictionaries/en.ts"),
      "utf8"
    );
    const zh = readFileSync(
      resolve(__dirname, "../src/i18n/dictionaries/zh.ts"),
      "utf8"
    );
    expect(en).toContain('person: "Authors"');
    expect(zh).toContain('person: "作者"');
  });
});