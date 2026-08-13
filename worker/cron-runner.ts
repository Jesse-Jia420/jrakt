/**
 * Scheduled cron worker.
 *
 * Polls the Next.js `/api/cron/*` routes on a fixed 24h cadence (configurable
 * via CRON_INTERVAL_MS, default 86_400_000). Runs in its own Docker container
 * via the `cron` profile (see docker-compose.yml).
 *
 *   Env:
 *     - CRON_BASE_URL   — root URL of the running jrakt web app, default
 *                          http://app:3000 in docker, http://localhost:3000
 *                          locally.
 *     - CRON_SECRET     — required. Must match the web app's CRON_SECRET.
 *     - CRON_INTERVAL_MS — default 86_400_000 (24h).
 *
 * Cron jobs invoked (one POST per job, best-effort):
 *   - /api/cron/completion      — refresh completion Credit caches.
 *   - /api/cron/refresh-airing  — refresh airing calendar cache.
 *   - /api/cron/calendar-reminders — send calendar-reminder notifications.
 *   - /api/cron/backfill-imdb   — fill missing MediaItem.metadata.imdb_id.
 */
import { prisma } from "../src/lib/db";

const BASE_URL = process.env.CRON_BASE_URL ?? "http://localhost:3000";
const SECRET = process.env.CRON_SECRET ?? "";
const INTERVAL_MS = Number(
  process.env.CRON_INTERVAL_MS ?? 24 * 60 * 60 * 1000
);

interface CronJob {
  path: string;
  label: string;
}

const JOBS: CronJob[] = [
  { path: "/api/cron/completion", label: "completion" },
  { path: "/api/cron/refresh-airing", label: "refresh-airing" },
  { path: "/api/cron/calendar-reminders", label: "calendar-reminders" },
  { path: "/api/cron/backfill-imdb", label: "backfill-imdb" },
];

async function fire(job: CronJob): Promise<void> {
  if (!SECRET) {
    console.error(
      `[cron] CRON_SECRET is unset — skipping ${job.label}. Set it in the worker env.`
    );
    return;
  }
  const url = `${BASE_URL}${job.path}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${SECRET}` },
      // Don't hang forever on a stuck web app.
      signal: AbortSignal.timeout(5 * 60_000),
    });
    const text = await res.text();
    console.log(
      `[cron] ${job.label} → ${res.status} ${text.slice(0, 200)}`
    );
  } catch (err) {
    console.error(`[cron] ${job.label} crashed:`, err);
  }
}

async function tick(): Promise<void> {
  console.log(
    `[cron] tick: ${JOBS.length} job(s), base=${BASE_URL}, interval=${INTERVAL_MS}ms`
  );
  for (const job of JOBS) {
    await fire(job);
  }
}

async function main() {
  console.log("[cron] starting");
  // Sanity check: do not start if the database is unreachable.
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (err) {
    console.error("[cron] DB ping failed, exiting", err);
    process.exit(1);
  }
  await tick().catch((e) => console.error("[cron] initial tick failed", e));
  setInterval(() => {
    tick().catch((e) => console.error("[cron] tick failed", e));
  }, INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});