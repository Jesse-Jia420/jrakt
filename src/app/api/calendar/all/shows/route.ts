import { NextResponse } from "next/server";
import { getAllShowsCalendar } from "@/lib/calendar";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const days = Math.min(60, Math.max(1, Number(url.searchParams.get("days") ?? 14) || 14));
  const data = await getAllShowsCalendar(days);
  return NextResponse.json(data);
}
