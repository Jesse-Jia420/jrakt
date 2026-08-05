import { NextResponse } from "next/server";
import { authenticateRequestUser } from "@/lib/request-auth";
import { importUserData } from "@/lib/export-import";

export async function POST(req: Request) {
  const ctx = await authenticateRequestUser();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  try {
    const summary = await importUserData(ctx.userId, body);
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    return NextResponse.json(
      { error: "import_failed", details: String(e) },
      { status: 400 }
    );
  }
}
