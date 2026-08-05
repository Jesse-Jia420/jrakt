/**
 * Periodic re-import worker.
 *
 * Polls every user's ExternalSourceConnection and runs the source adapter
 * (currently Trakt full, Simkl/MAL stubs) to pull deltas since
 * lastSyncedAt. Runs in its own Docker container with the `periodic-sync`
 * profile, NOT inside the Next.js process.
 *
 * Run with: `npm run periodic:sync` (uses tsx).
 *
 * Env:
 *   - DATABASE_URL pointing at the same Postgres the web app uses.
 *   - TRAKT_CLIENT_ID required for Trakt calls (the Bearer token is per user).
 *   - PERIODIC_SYNC_INTERVAL_MS (default 6h = 21_600_000).
 *
 * To disable: don't run the worker at all. The web app reads from the DB,
 * so disabling periodic sync just means imported data freezes until the
 * next worker run.
 */
import { prisma } from "../src/lib/db";
import { syncTraktForUser } from "../src/lib/periodic-sync/trakt";
import { syncSimklForUser } from "../src/lib/periodic-sync/simkl";
import { syncMalForUser } from "../src/lib/periodic-sync/mal";

const INTERVAL_MS = Number(process.env.PERIODIC_SYNC_INTERVAL_MS ?? 6 * 60 * 60 * 1000);

export interface UserSyncOutcome {
  userId: string;
  source: string;
  added: number;
  skipped: number;
  errors: string[];
}

async function tick(): Promise<UserSyncOutcome[]> {
  const conns = await prisma.externalSourceConnection.findMany({
    where: { enabled: true },
  });
  if (conns.length === 0) {
    console.log("[periodic-sync] no enabled connections — idle");
    return [];
  }
  console.log(`[periodic-sync] tick: ${conns.length} connection(s)`);
  const outcomes: UserSyncOutcome[] = [];
  for (const c of conns) {
    try {
      let added = 0;
      let skipped = 0;
      let errors: string[] = [];
      if (c.source === "trakt") {
        const r = await syncTraktForUser(c.userId, c.accessToken, c.lastSyncedAt);
        added = r.added;
        skipped = r.skipped;
        errors = r.errors;
      } else if (c.source === "simkl") {
        const r = await syncSimklForUser(c.userId, c.accessToken);
        added = r.added;
        skipped = r.skipped;
        errors = r.errors;
      } else if (c.source === "mal") {
        const r = await syncMalForUser(c.userId, c.accessToken);
        added = r.added;
        skipped = r.skipped;
        errors = r.errors;
      } else {
        errors = [`Unknown source: ${c.source}`];
      }
      await prisma.externalSourceConnection.update({
        where: { id: c.id },
        data: { lastSyncedAt: new Date() },
      });
      outcomes.push({
        userId: c.userId,
        source: c.source,
        added,
        skipped,
        errors,
      });
      console.log(
        `[periodic-sync] user=${c.userId} source=${c.source} added=${added} skipped=${skipped} errors=${errors.length}`
      );

      // Fire-and-forget sync notification so this isn't blocked on
      // notification latency. The dispatcher is itself best-effort.
      try {
        const { dispatchToUser } = await import("../src/lib/notifications/dispatcher");
        const r = await dispatchToUser({
          userId: c.userId,
          kind: "sync",
          title: `${c.source} sync complete`,
          body: `Added ${added} item${added === 1 ? "" : "s"} · skipped ${skipped}${errors.length ? ` · ${errors.length} error${errors.length === 1 ? "" : "s"}` : ""}`,
        });
        console.log(`[periodic-sync] notify user=${c.userId} sent=${r.sent} skipped=${r.skipped}`);
      } catch (err) {
        console.error(`[periodic-sync] notify user=${c.userId} crashed`, err);
      }
      if (errors.length > 0) {
        for (const e of errors.slice(0, 5)) console.log(`  ⚠ ${e}`);
      }
    } catch (err) {
      console.error(`[periodic-sync] user=${c.userId} source=${c.source} crashed:`, err);
    }
  }
  return outcomes;
}

async function main() {
  console.log(`[periodic-sync] starting, interval=${INTERVAL_MS}ms`);
  // Single-shot run on boot, then on interval. The cron container will
  // restart the process when needed.
  await tick().catch((e) => console.error("[periodic-sync] initial tick failed", e));
  setInterval(() => {
    tick().catch((e) => console.error("[periodic-sync] tick failed", e));
  }, INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});