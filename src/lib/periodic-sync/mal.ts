/**
 * MyAnimeList (MAL) periodic sync adapter — STUB.
 *
 * Same pattern as Simkl: connect flow is wired, sync body is a no-op.
 *
 * Production outline:
 *   - GET https://api.myanimelist.net/v2/users/{username}/animelist
 *   - GET https://api.myanimelist.net/v2/anime/{id}  (to map MAL id → TMDB)
 *   - Rate limit: 2 req/sec strict.
 *
 * Docs: https://myanimelist.net/apiconfig/references/api/v2
 */

import { prisma } from "@/lib/db";

export interface MalSyncResult {
  source: "mal";
  added: number;
  skipped: number;
  errors: string[];
  stub: true;
}

export async function syncMalForUser(
  userId: string,
  accessToken: string
): Promise<MalSyncResult> {
  await prisma.externalSourceConnection.findFirst({
    where: { userId, source: "mal" },
  });
  return {
    source: "mal",
    added: 0,
    skipped: 0,
    errors: ["MAL sync is not implemented yet. See docs/periodic-sync.md."],
    stub: true,
  };
}

export function getMalAuthorizeUrl(redirectUri: string, state: string, codeChallenge: string): string {
  const clientId = process.env.MAL_CLIENT_ID ?? "";
  return (
    `https://myanimelist.net/account/oauth2/authorize?` +
    `response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&code_challenge=${encodeURIComponent(codeChallenge)}` +
    `&code_challenge_method=plain` +
    `&state=${encodeURIComponent(state)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=read`
  );
}