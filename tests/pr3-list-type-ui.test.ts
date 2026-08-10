import { describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * PR-3 smoke tests for the list-mediaType UI refinements.
 */

describe("PR-3 list mediaType UI", () => {
  const root = path.resolve(__dirname, "..");

  test("/lists/new reads ?type query param to preselect kind", () => {
    const page = path.join(root, "src/app/(app)/lists/new/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/searchParams\?:\s*\{\s*type\?: string/);
    // Falls back to the global jrakt:type cookie so the form picks up
    // the user's last selected tab across pages.
    expect(src).toMatch(/resolveActiveType/);
    expect(src).toMatch(/defaultValue=\{initialMediaType\}/);
  });

  test("/lists index links newList with current type when filter active", () => {
    const page = path.join(root, "src/app/(app)/lists/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/\/lists\/new\?type=/);
    expect(src).toMatch(/filterType === "all"/);
  });

  test("/lists index filters by mediaType pin AND legacy content match", () => {
    const page = path.join(root, "src/app/(app)/lists/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/pinMatches/);
    expect(src).toMatch(/mixedLists/);
  });

  test("/lists/[id] shows mediaType chip in header", () => {
    const page = path.join(root, "src/app/(app)/lists/[id]/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/list\.mediaType &&/);
    expect(src).toMatch(/tc\(`kind\.\$\{list\.mediaType\}/);
  });

  test("/lists/[id] surfaces mediaType mismatch banner + per-entry warning", () => {
    const page = path.join(root, "src/app/(app)/lists/[id]/page.tsx");
    const src = fs.readFileSync(page, "utf8");
    expect(src).toMatch(/mismatchedEntries/);
    expect(src).toMatch(/isMismatch/);
    expect(src).toMatch(/mediaTypeMismatch/);
    expect(src).toMatch(/AlertTriangle/);
  });

  test("i18n keys added in zh and en for list mediaType", () => {
    for (const file of ["src/i18n/dictionaries/zh.ts", "src/i18n/dictionaries/en.ts"]) {
      const src = fs.readFileSync(path.join(root, file), "utf8");
      expect(src, file).toMatch(/preselectedHint:/);
      expect(src, file).toMatch(/mediaTypeMismatch:/);
      expect(src, file).toMatch(/entryMismatchTooltip:/);
    }
  });
});