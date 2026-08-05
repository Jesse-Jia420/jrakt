import { NextResponse } from "next/server";
import { getMoviesCalendar } from "@/lib/calendar";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30));
  const data = await getMoviesCalendar(days);
  return NextResponse.json(data);
}
