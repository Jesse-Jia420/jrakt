import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getMyShowsCalendar } from "@/lib/calendar";

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const days = Math.min(60, Math.max(1, Number(url.searchParams.get("days") ?? 14) || 14));
  const data = await getMyShowsCalendar(session.user.id, days);
  return NextResponse.json(data);
}
