import { auth } from "@/lib/auth";
import { authenticateSyncRequest } from "@/lib/sync-auth";

/**
 * Resolve the current user from a browser session cookie OR a Bearer sync token.
 * Used by /api/me/* privacy endpoints.
 */
export async function authenticateRequestUser() {
  const session = await auth();
  if (session?.user?.id) {
    return {
      userId: session.user.id,
      via: "session" as const,
      email: session.user.email ?? null,
      name: session.user.name ?? null,
    };
  }
  const sync = await authenticateSyncRequest();
  if (sync?.user) {
    return {
      userId: sync.user.id,
      via: "token" as const,
      email: sync.user.email ?? null,
      name: sync.user.name ?? null,
    };
  }
  return null;
}
