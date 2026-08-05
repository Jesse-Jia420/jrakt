import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/sync";

/**
 * Authenticate a sync API request from the `Authorization: Bearer <token>` header.
 */
export async function authenticateSyncRequest() {
  const h = headers();
  const auth = h.get("authorization") ?? "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const raw = m[1].trim();
  const hash = hashToken(raw);
  const token = await prisma.syncToken.findUnique({
    where: { tokenHash: hash },
    include: { user: true },
  });
  if (!token) return null;
  // Update lastUsedAt (fire-and-forget)
  prisma.syncToken
    .update({ where: { id: token.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});
  return { user: token.user, token };
}