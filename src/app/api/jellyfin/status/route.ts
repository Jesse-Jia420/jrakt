import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/jellyfin/status
 *
 * Returns the most recent sync result across all of the signed-in user's
 * JellyfinConnections. The frontend polls this every 30s to show a
 * status pill in the header.
 *
 * Shape:
 *   {
 *     connections: [
 *       {
 *         id, serverUrl, username, enabled,
 *         lastSyncedAt, lastSyncStatus, lastSyncMessage,
 *         lastSyncSessions, lastSyncResumes,
 *       },
 *     ],
 *   }
 *
 * `lastSyncedAt` is null if the connection has never synced. The pill
 * hides itself when there's nothing new to show (no connections OR
 * the most recent sync is older than 2 minutes).
 */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ connections: [] });
  }
  const connections = await prisma.jellyfinConnection.findMany({
    where: { userId: session.user.id, enabled: true },
    orderBy: { lastSyncedAt: "desc" },
    select: {
      id: true,
      serverUrl: true,
      username: true,
      enabled: true,
      lastSyncedAt: true,
      lastSyncStatus: true,
      lastSyncMessage: true,
      lastSyncSessions: true,
      lastSyncResumes: true,
    },
  });
  return NextResponse.json(
    { connections },
    { headers: { "Cache-Control": "no-store" } }
  );
}