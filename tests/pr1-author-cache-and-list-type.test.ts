import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("PR-1 author cache + list type", () => {
  it("exposes Person + Company + Credit + CompanyCredit models", () => {
    const schema = readFileSync(
      resolve(__dirname, "../prisma/schema.prisma"),
      "utf8"
    );
    expect(schema).toMatch(/^model Person \{[\s\S]*source\s+String/m);
    expect(schema).toMatch(/^model Company \{/m);
    expect(schema).toMatch(/^model Credit \{/m);
    expect(schema).toMatch(/^model CompanyCredit \{/m);
    // Credit carries role + sourceCreditId for dedupe
    expect(schema).toMatch(/role\s+String/);
    expect(schema).toMatch(/sourceCreditId\s+String\?/);
  });

  it("CustomList gained an optional mediaType column", () => {
    const schema = readFileSync(
      resolve(__dirname, "../prisma/schema.prisma"),
      "utf8"
    );
    const customList = schema.split(/^model CustomList \{/m)[1].split(/^}/m)[0];
    expect(customList).toContain("mediaType");
  });

  it("person-cache helpers cover all four roles we ship today", () => {
    const src = readFileSync(
      resolve(__dirname, "../src/lib/person-cache.ts"),
      "utf8"
    );
    expect(src).toMatch(/getOrFetchTmdbPerson|findCachedPerson/);
    expect(src).toMatch(/upsertTmdbPersonShallow/);
    expect(src).toMatch(/upsertAniListStaff/);
    expect(src).toMatch(/upsertOpenLibraryAuthor/);
    expect(src).toMatch(/persistMovieCredits/);
    expect(src).toMatch(/loadMediaItemCredits/);
    // Default scope persists director + actor + writer — these are the
    // roles that drive Completion and the detail-page authors strip.
    const persistBlock = src.split(/export async function persistMovieCredits/)[1].split(/^}/m)[0];
    expect(persistBlock).toMatch(/Director/);
    expect(persistBlock).toMatch(/Actor|actor/);
    expect(persistBlock).toMatch(/Writer|Screenplay/);
  });

  it("BackButton is unified globally, not per detail page", () => {
    const layout = readFileSync(
      resolve(__dirname, "../src/app/(app)/layout.tsx"),
      "utf8"
    );
    expect(layout, "layout must mount GlobalBackButton").toContain("GlobalBackButton");
    // Every detail page used to import & render the legacy BackButton. Now
    // they don't, since the back affordance is unified in the layout.
    const pages = [
      "src/app/(app)/movies/[id]/page.tsx",
      "src/app/(app)/shows/[id]/page.tsx",
      "src/app/(app)/anime/[id]/page.tsx",
      "src/app/(app)/manga/[id]/page.tsx",
      "src/app/(app)/books/[id]/page.tsx",
      "src/app/(app)/games/[id]/page.tsx",
    ] as const;
    for (const rel of pages) {
      const src = readFileSync(resolve(__dirname, "..", rel), "utf8");
      expect(src, `${rel} must not import legacy BackButton`).not.toContain(
        'from "@/components/nav/back-button"'
      );
      expect(src, `${rel} must not render <BackButton`).not.toMatch(/<BackButton\b/);
    }
  });

  it("createList and updateList persist mediaType", () => {
    const actions = readFileSync(
      resolve(__dirname, "../src/app/(app)/lists/actions.ts"),
      "utf8"
    );
    expect(actions).toMatch(/formData\.get\("mediaType"\)/);
    expect(actions).toMatch(/data:\s*\{\s*userId:\s*user\.id,\s*name,\s*description,\s*isPublic,\s*mediaType/);
  });

  it("片单 → 列表 in zh dictionary (no remaining 片单)", () => {
    const zh = readFileSync(
      resolve(__dirname, "../src/i18n/dictionaries/zh.ts"),
      "utf8"
    );
    expect(zh).not.toMatch(/片单/);
    expect(zh).toContain('lists: "列表"');
  });
});