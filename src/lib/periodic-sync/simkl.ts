/**
 * Simkl periodic sync adapter — STUB.
 *
 * Simkl's OAuth flow + sync API are NOT YET implemented. The connect action
 * records the access token and refresh token; this sync function returns a
 * no-op success so the worker doesn't spam errors.
 *
 * Production implementation outline:
 *   - GET https://api.simkl.com/sync/watchlist    (movies, shows, episodes)
 *   - GET https://api.simkl.com/sync/history
 *   - GET https://api.simkl.com/sync/ratings
 *   - Rate limit: 60 req / hour — use a dedicated rateLimit() bucket.
 *
 * Docs: https://simkl.docs.apiary.io/
 */

import { prisma } from "@/lib/db";

export interface SimklSyncResult {
  source: "simkl";
  added: number;
  skipped: number;
  errors: string[];
  stub: true;
}

export async function syncSimklForUser(
  userId: string,
  accessToken: string
): Promise<SimklSyncResult> {
  // Verify the row exists so a stale call doesn't crash the worker.
  await prisma.externalSourceConnection.findFirst({
    where: { userId, source: "simkl" },
  });
  return {
    source: "simkl",
    added: 0,
    skipped: 0,
    errors: ["Simkl sync is not implemented yet. See docs/periodic-sync.md."],
    stub: true,
  };
}

export function getSimklAuthorizeUrl(redirectUri: string, state: string): string {
  const clientId = process.env.SIMKL_CLIENT_ID ?? "";
  return (
    `https://simkl.com/oauth/authorize?` +
    `client_id=${encodeURIComponent(clientId)}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${encodeURIComponent(state)}`
  );
}