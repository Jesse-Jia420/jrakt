"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getActiveSessions,
  getPublicSystemInfo,
  getSystemInfo,
  getUsers,
  JellyfinError,
} from "@/lib/jellyfin/client";
import { syncJellyfinForConnection } from "@/lib/jellyfin/sync";

function assertSelfHosted(): void {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    throw new Error(
      "Jellyfin sync is self-hosted only. Set DEPLOYMENT_TARGET=self-hosted in .env to enable this feature."
    );
  }
}

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

function normalizeServerUrl(raw: string): string {
  let s = raw.trim();
  if (!s) throw new Error("Server URL is required.");
  if (!/^https?:\/\//i.test(s)) s = "http://" + s;
  s = s.replace(/\/+$/, "");
  try {
    const u = new URL(s);
    if (!u.hostname) throw new Error("Server URL is missing a hostname.");
    return u.toString().replace(/\/$/, "");
  } catch {
    throw new Error("Server URL is not a valid http(s) URL.");
  }
}

export interface ConnectJellyfinResult {
  ok: boolean;
  error?: string;
  connectionId?: string;
}

export async function connectJellyfin(
  formData: FormData
): Promise<ConnectJellyfinResult> {
  let userId: string;
  try {
    userId = await requireUserId();
    assertSelfHosted();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const serverUrlRaw = String(formData.get("serverUrl") ?? "").trim();
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  const usernameRaw = String(formData.get("username") ?? "").trim();

  let serverUrl: string;
  try {
    serverUrl = normalizeServerUrl(serverUrlRaw);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!apiKey) {
    return { ok: false, error: "API key is required." };
  }
  const username = usernameRaw || null;

  // Validate the key by hitting /Sessions. If the server rejects the key we
  // refuse to save anything so the user can fix it without leaving a half-config
  // row in the DB.
  try {
    const sessions = await getActiveSessions(serverUrl, apiKey);
    if (!Array.isArray(sessions)) {
      return { ok: false, error: "Unexpected response from Jellyfin." };
    }
  } catch (err) {
    if (err instanceof JellyfinError) {
      if (err.status === 401 || err.status === 403) {
        return { ok: false, error: "Jellyfin rejected the API key (401/403)." };
      }
      if (err.status === 404) {
        return { ok: false, error: "Jellyfin server returned 404 — check the URL." };
      }
      return { ok: false, error: err.message };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const conn = await prisma.jellyfinConnection.upsert({
    where: { userId_serverUrl: { userId, serverUrl } },
    create: {
      userId,
      serverUrl,
      apiKey,
      username,
      enabled: true,
    },
    update: {
      apiKey,
      username,
      enabled: true,
      // Clear stale status on a successful reconnect.
      lastSyncStatus: null,
      lastSyncMessage: null,
    },
  });

  revalidatePath("/settings/jellyfin");
  revalidatePath("/settings");
  return { ok: true, connectionId: conn.id };
}

export async function disconnectJellyfin(
  connectionId: string
): Promise<{ ok: boolean; error?: string }> {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const conn = await prisma.jellyfinConnection.findUnique({
    where: { id: connectionId },
    select: { userId: true },
  });
  if (!conn) {
    return { ok: false, error: "Connection not found." };
  }
  if (conn.userId !== userId) {
    return { ok: false, error: "Not your connection." };
  }
  await prisma.jellyfinConnection.delete({ where: { id: connectionId } });
  revalidatePath("/settings/jellyfin");
  revalidatePath("/settings");
  return { ok: true };
}

export interface TestEndpointResult {
  ok: boolean;
  /** Short human-readable summary on success (e.g. "Jellyfin 10.9.7", "2 users"). */
  summary?: string;
  /** Error message on failure. */
  error?: string;
  /** HTTP status when known (set by both success and failure). */
  status?: number;
}

export interface TestJellyfinResult {
  ok: boolean;
  /** Top-level error (e.g. invalid URL). Set when the test could not run at all. */
  error?: string;
  /** Sessions.length kept for backward compat with the simple UI path. */
  sessions?: number;
  users?: { id: string; name: string }[];
  /** Per-endpoint results, in the order they were probed. */
  public: TestEndpointResult;
  system: TestEndpointResult;
  usersEndpoint: TestEndpointResult;
  /** Total elapsed ms. */
  elapsedMs?: number;
}

async function probe<T>(
  label: string,
  fn: () => Promise<T>,
  onSuccess: (data: T) => string
): Promise<TestEndpointResult> {
  try {
    const data = await fn();
    return { ok: true, summary: onSuccess(data), status: 200 };
  } catch (err) {
    if (err instanceof JellyfinError) {
      let friendly = err.message;
      if (err.status === 401 || err.status === 403) {
        friendly = `${label}: authentication failed (${err.status}) — check your API key.`;
      } else if (err.status === 404) {
        friendly = `${label}: 404 — wrong URL or endpoint missing.`;
      } else if (err.status === 502 || err.status === 503 || err.status === 504) {
        friendly = `${label}: upstream proxy/gateway returned ${err.status} — is the Jellyfin service actually running?`;
      } else if (err.status === 530) {
        friendly = `${label}: Cloudflare Tunnel can't reach the origin (530).`;
      }
      return { ok: false, error: friendly, status: err.status };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `${label}: ${msg}` };
  }
}

export async function testJellyfin(
  serverUrlRaw: string,
  apiKey: string
): Promise<TestJellyfinResult> {
  const start = Date.now();
  try {
    await requireUserId();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      public: { ok: false, error: "auth check failed" },
      system: { ok: false, error: "auth check failed" },
      usersEndpoint: { ok: false, error: "auth check failed" },
    };
  }
  if (!apiKey) {
    return {
      ok: false,
      error: "API key is required.",
      public: { ok: false, error: "API key is required." },
      system: { ok: false, error: "API key is required." },
      usersEndpoint: { ok: false, error: "API key is required." },
    };
  }
  let serverUrl: string;
  try {
    serverUrl = normalizeServerUrl(serverUrlRaw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: msg,
      public: { ok: false, error: msg },
      system: { ok: false, error: msg },
      usersEndpoint: { ok: false, error: msg },
    };
  }

  // Probe all three in parallel — they're independent and the user is waiting.
  const [publicR, systemR, usersR] = await Promise.all([
    probe("Public info", () => getPublicSystemInfo(serverUrl), (d) => {
      return d.ServerName ? `${d.ServerName}${d.Version ? ` · Jellyfin ${d.Version}` : ""}` : `reachable${d.Version ? ` · ${d.Version}` : ""}`;
    }),
    probe("Authed system info", () => getSystemInfo(serverUrl, apiKey), (d) => {
      return d.Version ? `Jellyfin ${d.Version}${d.OperatingSystem ? ` on ${d.OperatingSystem}` : ""}` : "authenticated";
    }),
    probe("Users", () => getUsers(serverUrl, apiKey), (d) => `${d.length} user${d.length === 1 ? "" : "s"}`),
  ]);

  // Also keep the legacy "sessions" field for the existing simple UI path.
  let sessions: number | undefined;
  try {
    const s = await getActiveSessions(serverUrl, apiKey);
    sessions = s.length;
  } catch {
    sessions = undefined;
  }

  // If the users probe succeeded, surface the array on the top-level field too
  // for backward compat.
  let users: { id: string; name: string }[] | undefined;
  if (usersR.ok) {
    try {
      const list = await getUsers(serverUrl, apiKey);
      users = list.map((u) => ({ id: u.Id, name: u.Name }));
    } catch {
      users = undefined;
    }
  }

  const ok = publicR.ok && systemR.ok && usersR.ok;
  return {
    ok,
    sessions,
    users,
    public: publicR,
    system: systemR,
    usersEndpoint: usersR,
    elapsedMs: Date.now() - start,
  };
}

/**
 * Kick off a sync right now for the given connection. Runs synchronously so
 * the UI gets a status message back. Cheap if there are no sessions; bounded
 * by TMDB lookups otherwise.
 */
export async function syncJellyfinNow(
  connectionId: string
): Promise<{
  ok: boolean;
  error?: string;
  sessions?: number;
  resumes?: number;
  played?: number;
  status?: string;
}> {
  let userId: string;
  try {
    userId = await requireUserId();
    assertSelfHosted();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  const conn = await prisma.jellyfinConnection.findUnique({
    where: { id: connectionId },
    select: { userId: true },
  });
  if (!conn) return { ok: false, error: "Connection not found." };
  if (conn.userId !== userId) return { ok: false, error: "Not your connection." };

  try {
    const result = await syncJellyfinForConnection(connectionId);
    revalidatePath("/settings/jellyfin");
    return {
      ok: result.ok,
      sessions: result.sessions,
      resumes: result.resumes,
      played: result.played,
      status: result.status,
      error: result.errors[0],
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
