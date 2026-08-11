/**
 * Targeted MediaItem refresh.
 *
 * Re-fetches one or more (tmdbId, mediaType) tuples from TMDB and writes the
 * canonical payload back through `cacheMediaItem()`. Use to repair rows whose
 * `title`/`posterPath`/`year` got polluted by an upstream bug or a stale
 * cache write.
 *
 *   Usage:
 *     # Single id, comma-separated, slash-separated kind:
 *     TMDB_REFRESH=393/movie tsx prisma/refresh-one.ts
 *     TMDB_REFRESH=393/movie,313/movie,414419/movie tsx prisma/refresh-one.ts
 *
 *   Optional:
 *     TMDB_REFRESH_DRY_RUN=1 — log before/after without writing.
 */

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

const DRY_RUN = process.env.TMDB_REFRESH_DRY_RUN === "1";

type Target = { tmdbId: number; mediaType: "movie" | "tv" };

function parseTargets(raw: string | undefined): Target[] {
  if (!raw) {
    throw new Error(
      "TMDB_REFRESH env var is required, e.g. TMDB_REFRESH=393/movie,313/movie"
    );
  }
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map((p) => {
    const [idRaw, kindRaw] = p.split("/");
    const tmdbId = Number(idRaw);
    const mediaType = kindRaw ?? "movie";
    if (!Number.isFinite(tmdbId)) {
      throw new Error(`Bad tmdbId in "${p}"`);
    }
    if (mediaType !== "movie" && mediaType !== "tv") {
      throw new Error(`mediaType must be movie|tv, got "${mediaType}"`);
    }
    return { tmdbId, mediaType };
  });
}

async function refreshOne(target: Target): Promise<void> {
  const { tmdbId, mediaType } = target;
  const before = await prisma.mediaItem.findUnique({
    where: { source_sourceId: { source: "tmdb", sourceId: String(tmdbId) } },
    select: { id: true, title: true, year: true, posterPath: true },
  });
  console.log(
    `[${tmdbId}/${mediaType}] before: ${before ? `"${before.title}" (${before.year})` : "NO ROW"}`
  );

  if (DRY_RUN) {
    console.log(`  [dry-run] would fetch and overwrite`);
    return;
  }

  const detail =
    mediaType === "movie"
      ? await tmdb.movieDetail(tmdbId)
      : await tmdb.tvDetail(tmdbId);

  await cacheMediaItem(detail, mediaType);

  const after = await prisma.mediaItem.findUnique({
    where: { source_sourceId: { source: "tmdb", sourceId: String(tmdbId) } },
    select: { id: true, title: true, year: true, posterPath: true },
  });
  console.log(
    `[${tmdbId}/${mediaType}] after:  ${after ? `"${after.title}" (${after.year})` : "NO ROW"}`
  );
}

async function main() {
  const targets = parseTargets(process.env.TMDB_REFRESH);
  console.log(`Refresh targets: ${targets.length}`);
  for (const t of targets) {
    try {
      await refreshOne(t);
    } catch (err) {
      console.error(`[${t.tmdbId}/${t.mediaType}] failed:`, err);
    }
  }
  console.log("Done.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });