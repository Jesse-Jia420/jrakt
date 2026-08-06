import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getWidgetLatest } from "@/lib/widget";

export const dynamic = "force-dynamic";

/**
 * GET /widget-preview
 *
 * Returns the same shape as /api/widget/latest, but authenticated via the
 * signed-in session instead of a SyncToken. Used by the settings page to
 * show a live preview of what the iOS widget will render for the current
 * user.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const payload = await getWidgetLatest(session.user.id);
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "private, max-age=30" },
  });
}
