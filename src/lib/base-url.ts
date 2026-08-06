import { headers } from "next/headers";

/**
 * Returns the jrakt base URL suitable for handing to external tools (Radarr,
 * webhooks, etc.) where we need an absolute URL the user can paste.
 *
 * Resolution order:
 *   1. process.env.JRAKT_URL         — explicit override for ops/self-hosters
 *   2. process.env.AUTH_URL          — what Auth.js expects, usually set
 *   3. process.env.NEXTAUTH_URL      — older name for the same thing
 *   4. request headers (x-forwarded-host / host + x-forwarded-proto / https)
 *      so localhost works without any env setup during dev.
 *   5. http://localhost:3000         — last-resort fallback.
 *
 * Trailing slashes are stripped.
 */
export async function getBaseUrl(): Promise<string> {
  const fromEnv =
    process.env.JRAKT_URL ??
    process.env.AUTH_URL ??
    process.env.NEXTAUTH_URL ??
    null;
  if (fromEnv) return fromEnv.replace(/\/$/, "");

  try {
    const h = headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host) {
      const proto =
        h.get("x-forwarded-proto") ??
        (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
      return `${proto}://${host}`;
    }
  } catch {
    /* headers() throws outside a request context — fall through */
  }
  return "http://localhost:3000";
}
