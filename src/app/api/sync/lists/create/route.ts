import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { rateLimit } from "@/lib/sync";
import { prisma } from "@/lib/db";

const BodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional().nullable(),
  // Required for parity with the rest of the v2 surface — even though
  // CustomList itself doesn't carry a mediaType column, every other
  // write tool asks for one, and the validation is a useful guardrail
  // against mistakes (e.g. naming "Movie Marathon" while intending TV).
  mediaType: z.enum(["movie", "tv", "anime", "manga", "book", "game"]),
  isPublic: z.boolean().optional().default(false),
});

/**
 * POST /api/sync/lists/create
 *
 * Body: `{ name, description?, mediaType, isPublic? }`.
 *
 * Creates a new CustomList for the authenticated user. The `mediaType`
 * is metadata only — CustomList rows aren't typed by media in the
 * schema, but the create flow accepts it for parity with the rest of
 * the v2 surface.
 *
 * Surfaces unique-constraint conflicts on `(userId, name)` as 409.
 *
 * Auth: Bearer SyncToken.
 */
export async function POST(req: Request) {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(ctx.user.id, 30, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  try {
    const list = await prisma.customList.create({
      data: {
        userId: ctx.user.id,
        name: body.name,
        description: body.description ?? null,
        isPublic: body.isPublic ?? false,
        isDefault: false,
      },
    });
    return NextResponse.json({
      ok: true,
      listId: list.id,
      name: list.name,
      mediaType: body.mediaType,
    });
  } catch (e) {
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      (e as { code?: string }).code === "P2002"
    ) {
      return NextResponse.json(
        { error: "name_conflict", message: `You already have a list named "${body.name}"` },
        { status: 409 }
      );
    }
    throw e;
  }
}
