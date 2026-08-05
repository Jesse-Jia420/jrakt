/**
 * Smoke tests for the AniList and OpenLibrary adapters.
 * Run with: DATABASE_URL="file:./prisma/dev.db" pnpm dlx tsx scripts/smoke-source-adapters.ts
 */
import { popular as anilistPopular, topRated as anilistTopRated, search as anilistSearch } from "../src/lib/sources/anilist";
import { search as olSearch, byISBN as olByISBN, work as olWork } from "../src/lib/sources/openlibrary";
import { search as igdbSearch, detail as igdbDetail, popular as igdbPopular, upcoming as igdbUpcoming, IGDBNotConfiguredError } from "../src/lib/sources/igdb";

async function check(name: string, fn: () => Promise<unknown>) {
  try {
    const out = await fn();
    const count = Array.isArray(out) ? out.length : out ? 1 : 0;
    const first = Array.isArray(out) ? out[0] : out;
    console.log(`[OK]   ${name} — returned ${count} items${first ? ` (first: ${(first as { title?: string }).title ?? "(no title)"})` : ""}`);
    return true;
  } catch (e) {
    console.error(`[FAIL] ${name} — ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

async function main() {
  let ok = 0;
  let fail = 0;

  console.log("== AniList ==");
  if (await check("popular ANIME", () => anilistPopular("ANIME", 1))) ok++; else fail++;
  if (await check("popular MANGA", () => anilistPopular("MANGA", 1))) ok++; else fail++;
  if (await check("topRated ANIME", () => anilistTopRated("ANIME", 1))) ok++; else fail++;
  if (await check("topRated MANGA", () => anilistTopRated("MANGA", 1))) ok++; else fail++;
  if (await check("search ANIME 'cowboy'", () => anilistSearch("cowboy", "ANIME"))) ok++; else fail++;
  if (await check("search MANGA 'berserk'", () => anilistSearch("berserk", "MANGA"))) ok++; else fail++;

  console.log("\n== OpenLibrary ==");
  if (await check("search 'Hobbit'", () => olSearch("Hobbit", 5))) ok++; else fail++;
  if (await check("search 'Pratchett'", () => olSearch("Pratchett", 5))) ok++; else fail++;
  if (await check("byISBN 9780262033848 (CLRS)", async () => {
    const r = await olByISBN("9780262033848");
    console.log("   →", r?.title ?? "(none)");
    return r;
  })) ok++; else fail++;
  if (await check("work /works/OL45804W", async () => {
    const r = await olWork("/works/OL45804W");
    console.log("   →", r?.title ?? "(none)");
    return r;
  })) ok++; else fail++;

  console.log("\n== IGDB ==");
  if (!process.env.IGDB_CLIENT_ID || !process.env.IGDB_CLIENT_SECRET) {
    console.log("[SKIP] IGDB_CLIENT_ID / IGDB_CLIENT_SECRET not set; skipping IGDB smoke tests.");
  } else {
    if (await check("search 'Zelda' (≥3)", async () => {
      const r = await igdbSearch("Zelda", 5);
      console.log("   →", r.slice(0, 3).map((g) => g.name).join(", ") || "(no results)");
      return r;
    })) ok++; else fail++;
    if (await check("detail 1942 (The Witcher 3)", async () => {
      const r = await igdbDetail(1942);
      console.log("   →", r.name);
      return r;
    })) ok++; else fail++;
    if (await check("popular (≥5)", async () => {
      const r = await igdbPopular(5);
      console.log("   →", r.slice(0, 3).map((g) => g.name).join(", ") || "(no results)");
      return r;
    })) ok++; else fail++;
    if (await check("upcoming (≥1)", async () => {
      const r = await igdbUpcoming(5);
      console.log("   →", r.slice(0, 3).map((g) => g.name).join(", ") || "(no results)");
      return r;
    })) ok++; else fail++;
  }

  console.log(`\n${ok} ok, ${fail} fail`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
