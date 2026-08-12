/**
 * Standalone Jellyfin pull-sync worker.
 *
 * Polls every enabled `JellyfinConnection` on a fixed interval and runs
 * `syncJellyfinForConnection`. Runs in its own Docker container with a
 * profile, NOT inside the Next.js process.
 *
 *   docker compose --profile jellyfin up -d
 *   # alias: --profile jellyfin-sync
 *
 * Prereqs:
 *  - DEPLOYMENT_TARGET=self-hosted in the environment.
 *  - DATABASE_URL pointing at the same DB the web app uses.
 *  - TMDB_API_KEY so the worker can resolve Jellyfin items to TMDB.
 *
 * Logs:
 *   [jellyfin-sync] user=jessejia server=http://... sessions=3 resumes=12 played=2 errors=0
 */
import { prisma } from "../src/lib/db";
import { syncJellyfinForConnection } from "../src/lib/jellyfin/sync";

const INTERVAL_MS = Number(process.env.JELLYFIN_SYNC_INTERVAL_MS ?? 5 * 60 * 1000);
const ENABLED = process.env.DEPLOYMENT_TARGET === "self-hosted";

async function tick(): Promise<void> {
  if (!ENABLED) {
    // Safety net: worker container started without self-hosted mode. Skip.
    return;
  }
  const conns = await prisma.jellyfinConnection.findMany({
    where: { enabled: true },
    select: {
      id: true,
      userId: true,
      serverUrl: true,
      username: true,
    },
  });
  if (conns.length === 0) {
    console.log("[jellyfin-sync] no enabled connections — idle");
    return;
  }
  console.log(`[jellyfin-sync] tick: ${conns.length} connection(s)`);
  for (const c of conns) {
    const label = c.username ?? c.userId;
    try {
      const r = await syncJellyfinForConnection(c.id);
      console.log(
        `[jellyfin-sync] user=${label} server=${c.serverUrl} status=${r.status} sessions=${r.sessions} resumes=${r.resumes} played=${r.played} errors=${r.errors.length}`
      );
      if (r.errors.length > 0) {
        for (const e of r.errors.slice(0, 3)) {
          console.log(`[jellyfin-sync]   ↳ ${e}`);
        }
      }
    } catch (err) {
      console.error(`[jellyfin-sync] user=${label} crashed:`, err);
    }
  }
}

async function main(): Promise<void> {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    console.error(
      "DEPLOYMENT_TARGET must be 'self-hosted' for Jellyfin pull sync. Aborting."
    );
    process.exit(1);
  }
  if (!process.env.TMDB_API_KEY) {
    console.warn(
      "[jellyfin-sync] TMDB_API_KEY is empty — items will be looked up but cache enrichment will fail."
    );
  }
  console.log(`[jellyfin-sync] starting, interval=${INTERVAL_MS}ms`);

  // Run once on boot, then on interval.
  await tick().catch((e) => console.error("[jellyfin-sync] initial tick failed", e));
  setInterval(() => {
    tick().catch((e) => console.error("[jellyfin-sync] tick failed", e));
  }, INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
