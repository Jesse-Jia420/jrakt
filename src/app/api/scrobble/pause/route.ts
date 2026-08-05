import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

const BodySchema = z.object({
  id: z.string().min(1),
  progress: z.number().int().min(0).max(100),
});

export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(`scrobble:${ctx.user.id}`, 600, 3_600_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  const existing = await prisma.scrobbleSession.findFirst({
    where: { id: body.id, userId: ctx.user.id, endedAt: null },
  });
  if (!existing) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const session = await prisma.scrobbleSession.update({
    where: { id: existing.id },
    data: { progress: body.progress },
  });

  return NextResponse.json({
    id: session.id,
    progress: session.progress,
    updatedAt: session.updatedAt.toISOString(),
  });
}
