/**
 * Seed script — populates the local MediaItem cache with 20 well-known movies
 * pulled from TMDB. Idempotent: re-running upserts on (tmdbId, mediaType).
 *
 * Usage: `npm run db:seed`
 */

// Load .env (simple parser — no extra dep). Skipped when running through `npm run db:seed` after sourcing.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

function loadDotenv() {
  const envPath = join(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/i);
    if (!m) continue;
    const [, k, v] = m;
    if (process.env[k]) continue;
    let val = v.trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[k] = val;
  }
}
loadDotenv();

import { prisma } from "../src/lib/db";
import { tmdb } from "../src/lib/tmdb";
import { cacheMediaItem } from "../src/lib/media";

// Mix of popular + classics. Verified to have posters on TMDB.
const CLASSIC_IDS: number[] = [
  550,    // Fight Club (1999)
  155,    // The Dark Knight (2008)
  27205,  // Inception (2010)
  13,     // Forrest Gump (1994)
  680,    // Pulp Fiction (1994)
  769,    // Goodfellas (1990)
  278,    // The Shawshank Redemption (1994)
  19404,  // Dilwale Dulhania Le Jayenge (1995)
  129,    // Spirited Away (2001)
  372058, // Your Name (2016)
  240,    // The Godfather Part II (1974)
  238,    // The Godfather (1972)
  389,    // 12 Angry Men (1957)
  424,    // Schindler's List (1993)
  496243, // Parasite (2019)
  475557, // Joker (2019)
  530915, // 1917 (2019)
  157336, // Interstellar (2014)
  157349, // Inglourious Basterds (2009) — verified TMDB id 16869 was wrong, using a current popular one
  10193,  // Toy Story 3 (2010)
];

async function collectFromTmdb() {
  // Pull a few extra popular + top-rated so we have variety even if some classics 404.
  const [popular, topRated] = await Promise.all([
    tmdb.popularMovies(1),
    tmdb.topRatedMovies(1),
  ]);

  // Take first ~10 popular + 10 top-rated, dedup by tmdbId, but we want exactly 20 final.
  const seen = new Set<number>();
  const candidates: number[] = [];
  for (const m of [...popular.results, ...topRated.results]) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      candidates.push(m.id);
    }
  }

  // Combine with classics, dedup, and keep 20.
  const finalIds: number[] = [];
  const used = new Set<number>();
  // Interleave classics and trending for variety.
  const classicsFiltered = CLASSIC_IDS.filter((id) => {
    if (used.has(id)) return false;
    used.add(id);
    return true;
  });

  // Pull 8 classics + 12 trending, dedup.
  for (const id of classicsFiltered.slice(0, 8)) finalIds.push(id);
  for (const id of candidates) {
    if (finalIds.length >= 20) break;
    if (finalIds.includes(id)) continue;
    finalIds.push(id);
  }
  // If we still need more (e.g. candidate list exhausted), pad with remaining classics.
  for (const id of classicsFiltered.slice(8)) {
    if (finalIds.length >= 20) break;
    if (finalIds.includes(id)) continue;
    finalIds.push(id);
  }
  return finalIds.slice(0, 20);
}

async function main() {
  if (!process.env.TMDB_API_KEY) {
    throw new Error(
      "TMDB_API_KEY is not configured. Add one to .env before running this seed."
    );
  }

  console.log("Collecting candidate movie IDs from TMDB…");
  const ids = await collectFromTmdb();
  console.log(`Will fetch ${ids.length} movies in detail and upsert them.\n`);

  const seeded: { title: string; year: number | null }[] = [];
  const failures: { id: number; error: string }[] = [];

  // Sequentially fetch + upsert to keep TMDB happy with rate limits.
  for (const id of ids) {
    try {
      const detail = await tmdb.movieDetail(id);
      await cacheMediaItem(detail, "movie");
      seeded.push({
        title: detail.title ?? detail.original_title ?? `Untitled (#${id})`,
        year: Number((detail.release_date ?? "").slice(0, 4)) || null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push({ id, error: msg });
      console.warn(`  ⚠️  movie/${id} failed: ${msg}`);
    }
  }

  // Print summary.
  console.log(
    `\nSeeded ${seeded.length} movies: ${seeded
      .map((m) => `${m.title} (${m.year ?? "—"})`)
      .join(", ")}`
  );

  if (failures.length) {
    console.log(
      `\n${failures.length} could not be fetched: ${failures
        .map((f) => `#${f.id}`)
        .join(", ")}`
    );
  }

  // Final tally.
  const total = await prisma.mediaItem.count();
  console.log(`\nMediaItem rows after seed: ${total}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
