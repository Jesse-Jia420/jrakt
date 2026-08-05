import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequestUser } from "@/lib/request-auth";
import { deleteUserAccount } from "@/lib/export-import";

const BodySchema = z.object({
  confirm: z.literal("DELETE"),
  email: z.string().email().optional(),
});

/**
 * DELETE /api/me
 * Body: { "confirm": "DELETE", "email"?: "<must match account email if set>" }
 */
export async function DELETE(req: Request) {
  const ctx = await authenticateRequestUser();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body;
  try {
    body = BodySchema.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "invalid_body", details: String(e) }, { status: 400 });
  }

  if (ctx.email && body.email && body.email.toLowerCase() !== ctx.email.toLowerCase()) {
    return NextResponse.json({ error: "email_mismatch" }, { status: 400 });
  }
  // If the account has an email, require it in the body for an extra check.
  if (ctx.email && !body.email) {
    return NextResponse.json(
      { error: "email_required", details: "Pass the account email to confirm deletion." },
      { status: 400 }
    );
  }

  const deleted = await deleteUserAccount(ctx.userId);
  if (!deleted) return NextResponse.json({ error: "not_found" }, { status: 404 });

  return NextResponse.json({
    ok: true,
    deleted: { id: deleted.id, email: deleted.email, name: deleted.name },
  });
}
