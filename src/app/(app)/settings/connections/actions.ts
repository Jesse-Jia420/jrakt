"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";

const SOURCES = ["trakt", "simkl", "mal"] as const;
type Source = (typeof SOURCES)[number];

function isSource(value: string): value is Source {
  return (SOURCES as readonly string[]).includes(value);
}

export async function connectTrakt(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const token = String(formData.get("token") ?? "").trim();
  if (!token) throw new Error("Missing token");
  await prisma.externalSourceConnection.upsert({
    where: { userId_source: { userId: session.user.id, source: "trakt" } },
    create: {
      userId: session.user.id,
      source: "trakt",
      accessToken: token,
      enabled: true,
    },
    update: { accessToken: token, enabled: true },
  });
  revalidatePath("/settings/connections");
}

export async function connectSimkl(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const code = String(formData.get("code") ?? "").trim();
  if (!code) throw new Error("Missing code");
  // Stub: store the code verbatim as the access token. The real flow would
  // exchange this for an access_token via POST https://api.simkl.com/oauth/token.
  await prisma.externalSourceConnection.upsert({
    where: { userId_source: { userId: session.user.id, source: "simkl" } },
    create: {
      userId: session.user.id,
      source: "simkl",
      accessToken: code,
      enabled: true,
    },
    update: { accessToken: code, enabled: true },
  });
  revalidatePath("/settings/connections");
}

export async function connectMal(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const code = String(formData.get("code") ?? "").trim();
  if (!code) throw new Error("Missing code");
  await prisma.externalSourceConnection.upsert({
    where: { userId_source: { userId: session.user.id, source: "mal" } },
    create: {
      userId: session.user.id,
      source: "mal",
      accessToken: code,
      enabled: true,
    },
    update: { accessToken: code, enabled: true },
  });
  revalidatePath("/settings/connections");
}

export async function disconnectSource(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const source = String(formData.get("source") ?? "");
  if (!isSource(source)) throw new Error("Invalid source");
  await prisma.externalSourceConnection.deleteMany({
    where: { userId: session.user.id, source },
  });
  revalidatePath("/settings/connections");
}

export async function syncNowAction(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const source = String(formData.get("source") ?? "");
  if (!isSource(source)) throw new Error("Invalid source");
  const conn = await prisma.externalSourceConnection.findUnique({
    where: { userId_source: { userId: session.user.id, source } },
  });
  if (!conn) throw new Error("Not connected");
  // Dispatch synchronously so the user gets immediate feedback. This bypasses
  // the worker interval.
  if (source === "trakt") {
    const { syncTraktForUser } = await import("@/lib/periodic-sync/trakt");
    await syncTraktForUser(session.user.id, conn.accessToken, conn.lastSyncedAt);
  } else if (source === "simkl") {
    const { syncSimklForUser } = await import("@/lib/periodic-sync/simkl");
    await syncSimklForUser(session.user.id, conn.accessToken);
  } else {
    const { syncMalForUser } = await import("@/lib/periodic-sync/mal");
    await syncMalForUser(session.user.id, conn.accessToken);
  }
  await prisma.externalSourceConnection.update({
    where: { id: conn.id },
    data: { lastSyncedAt: new Date() },
  });
  revalidatePath("/settings/connections");
}