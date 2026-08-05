"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getActiveSessions, JellyfinError } from "@/lib/jellyfin/client";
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

export interface TestJellyfinResult {
  ok: boolean;
  error?: string;
  sessions?: number;
  users?: { id: string; name: string }[];
}

export async function testJellyfin(
  serverUrlRaw: string,
  apiKey: string
): Promise<TestJellyfinResult> {
  try {
    await requireUserId();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!apiKey) return { ok: false, error: "API key is required." };
  let serverUrl: string;
  try {
    serverUrl = normalizeServerUrl(serverUrlRaw);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  try {
    const sessions = await getActiveSessions(serverUrl, apiKey);
    return { ok: true, sessions: sessions.length };
  } catch (err) {
    if (err instanceof JellyfinError) {
      if (err.status === 401 || err.status === 403) {
        return { ok: false, error: "Authentication failed (401/403)." };
      }
      if (err.status === 404) {
        return { ok: false, error: "Server returned 404 — wrong URL?" };
      }
      return { ok: false, error: err.message };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Kick off a sync right now for the given connection. Runs synchronously so
 * the UI gets a status message back. Cheap if there are no sessions; bounded
 * by TMDB lookups otherwise.
 */
export async function syncJellyfinNow(
  connectionId: string
): Promise<{ ok: boolean; error?: string; sessions?: number; resumes?: number; status?: string }> {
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
      status: result.status,
      error: result.errors[0],
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
