/**
 * One-shot deduplication of Credit rows.
 *
 * Background:
 *   The `Credit` table has a compound unique constraint on
 *   `(personId, mediaItemId, role, sourceCreditId)`. SQL semantics treat
 *   NULLs as distinct, so two rows with the same (personId, mediaItemId, role)
 *   but `sourceCreditId = NULL` are both considered "unique" by the
 *   constraint and end up coexisting in the table.
 *
 *   Additionally, TMDB returns the same person multiple times in a movie's
 *   crew array with different `credit_id`s for different jobs (e.g. Story +
 *   Writer), but `persistMovieCredits` maps both jobs to `role="writer"`,
 *   so the same person can land multiple writer credits on the same movie
 *   — each with a different non-null `sourceCreditId`.
 *
 * What this script does:
 *   For every (personId, mediaItemId, role) group with more than one row,
 *   keep exactly one row (by the policy below) and delete the rest.
 *
 * Keep/delete policy (in priority order — pick the FIRST that applies):
 *   - Keep: a row with a non-empty `sourceCreditId` (real TMDB credit_id is
 *     the source of truth). Tie-break: keep the OLDEST one (smallest
 *     `cachedAt`, then smallest `id`).
 *   - If all rows have null/empty `sourceCreditId`: keep the oldest one
 *     by `cachedAt`, then `id`.
 *
 * Idempotent: re-running this script after a clean run is a no-op (every
 * group will have exactly one row, no duplicates to delete).
 */
import { prisma } from "../src/lib/db";

interface CreditRow {
  id: string;
  personId: string;
  mediaItemId: string;
  role: string;
  sourceCreditId: string | null;
  cachedAt: Date;
  orderIndex: number;
  characterName: string | null;
  mediaItemType: string;
}

async function main(): Promise<void> {
  console.log("Loading all Credit rows…");
  const all = await prisma.credit.findMany({
    select: {
      id: true,
      personId: true,
      mediaItemId: true,
      role: true,
      sourceCreditId: true,
      cachedAt: true,
      orderIndex: true,
      characterName: true,
      mediaItemType: true,
    },
  });
  console.log(`Loaded ${all.length} Credit rows.`);

  // Group by (personId, mediaItemId, role).
  const groups = new Map<string, CreditRow[]>();
  for (const r of all) {
    const key = `${r.personId}::${r.mediaItemId}::${r.role}`;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push(r);
  }

  // Identify groups with > 1 row and pick a survivor.
  const totalGroups = groups.size;
  const dupGroups: { key: string; rows: CreditRow[]; keep: CreditRow; deleteIds: string[] }[] = [];

  for (const [key, rows] of groups) {
    if (rows.length <= 1) continue;

    // Prefer a row with a non-empty sourceCreditId (real TMDB credit_id).
    const withRealCreditId = rows.filter(
      (r) => typeof r.sourceCreditId === "string" && r.sourceCreditId.length > 0
    );

    let keep: CreditRow;
    if (withRealCreditId.length > 0) {
      // Among rows with real sourceCreditId, keep the oldest.
      keep = withRealCreditId.slice().sort((a, b) => {
        const ta = a.cachedAt.getTime();
        const tb = b.cachedAt.getTime();
        if (ta !== tb) return ta - tb;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      })[0];
    } else {
      // All rows have null/empty sourceCreditId — keep the oldest.
      keep = rows.slice().sort((a, b) => {
        const ta = a.cachedAt.getTime();
        const tb = b.cachedAt.getTime();
        if (ta !== tb) return ta - tb;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      })[0];
    }

    const deleteIds = rows.filter((r) => r.id !== keep.id).map((r) => r.id);
    dupGroups.push({ key, rows, keep, deleteIds });
  }

  console.log(`\nTotal groups scanned: ${totalGroups}`);
  console.log(`Groups with duplicates: ${dupGroups.length}`);

  if (dupGroups.length === 0) {
    console.log("\nNothing to delete — Credit table is already deduped.");
    return;
  }

  // Per-group summary (only print the first 50 groups to keep noise down).
  const summaryLimit = 50;
  console.log(`\nPer-group summary (showing first ${Math.min(summaryLimit, dupGroups.length)}):`);
  for (const g of dupGroups.slice(0, summaryLimit)) {
    const personSnippet = g.keep.personId;
    const mediaSnippet = g.keep.mediaItemId;
    console.log(
      `  [person=${personSnippet} media=${mediaSnippet} role=${g.keep.role}] keeping id=${g.keep.id} (sourceCreditId=${JSON.stringify(g.keep.sourceCreditId)}, cachedAt=${g.keep.cachedAt.toISOString()}) — deleting ${g.deleteIds.length} other row(s):`
    );
    for (const r of g.rows) {
      if (r.id === g.keep.id) continue;
      console.log(
        `    - id=${r.id} sourceCreditId=${JSON.stringify(r.sourceCreditId)} cachedAt=${r.cachedAt.toISOString()}`
      );
    }
  }
  if (dupGroups.length > summaryLimit) {
    console.log(`  …and ${dupGroups.length - summaryLimit} more groups (omitted from preview).`);
  }

  // Collect all ids to delete (flattened, deduped against the keep list).
  const allDeleteIds = Array.from(new Set(dupGroups.flatMap((g) => g.deleteIds)));
  console.log(`\nTotal duplicate rows to delete: ${allDeleteIds.length}`);

  if (allDeleteIds.length === 0) {
    console.log("Nothing to delete.");
    return;
  }

  // Delete inside a transaction so a failure rolls everything back.
  console.log("Deleting duplicates in a single transaction…");
  await prisma.$transaction(
    allDeleteIds.map((id) => prisma.credit.delete({ where: { id } }))
  );

  const after = await prisma.credit.count();
  console.log(`\nDone. Deleted ${allDeleteIds.length} duplicate Credit row(s).`);
  console.log(`Total Credit rows remaining: ${after}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });