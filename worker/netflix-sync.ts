/**
 * Standalone worker process that polls every user's NetflixConnection on a
 * fixed interval and runs the sync orchestrator. Runs in its own Docker
 * container with a profile, NOT inside the Next.js process.
 *
 * Run with: `npm run netflix:sync` (uses tsx).
 *
 * Prereqs:
 *  - DEPLOYMENT_TARGET=self-hosted in the environment.
 *  - `playwright` installed locally with chromium browsers (`npx playwright install chromium`).
 *  - DATABASE_URL pointing at the same Postgres the web app uses.
 */
import { runSyncForUser } from "../src/lib/netflix/sync";
import { prisma } from "../src/lib/db";

const INTERVAL_MS = Number(process.env.NETFLIX_SYNC_INTERVAL_MS ?? 30 * 60 * 1000);

async function tick() {
  const conns = await prisma.netflixConnection.findMany({
    select: { id: true, userId: true },
  });
  if (conns.length === 0) {
    console.log("[netflix-sync] no connections — idle");
    return;
  }
  console.log(`[netflix-sync] tick: ${conns.length} connection(s)`);
  for (const c of conns) {
    try {
      const result = await runSyncForUser(c.userId);
      console.log(
        `[netflix-sync] user=${c.userId} status=${result.status} added=${result.added} skipped=${result.skipped} errors=${result.errors.length}`
      );
    } catch (err) {
      console.error(`[netflix-sync] user=${c.userId} crashed:`, err);
    }
  }
}

async function main() {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    console.error(
      "DEPLOYMENT_TARGET must be 'self-hosted' for Netflix sync. Aborting."
    );
    process.exit(1);
  }
  console.log(`[netflix-sync] starting, interval=${INTERVAL_MS}ms`);

  // Run once on boot, then on interval.
  await tick().catch((e) => console.error("[netflix-sync] initial tick failed", e));
  setInterval(() => {
    tick().catch((e) => console.error("[netflix-sync] tick failed", e));
  }, INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
