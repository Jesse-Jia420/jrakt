import { NextResponse } from "next/server";
import { authenticateSyncRequest } from "@/lib/sync-auth";
import { prisma } from "@/lib/db";

export async function GET() {
  const ctx = await authenticateSyncRequest();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const counts = await prisma.$transaction([
    prisma.watchHistory.count({ where: { userId: ctx.user.id } }),
    prisma.watchlistItem.count({ where: { userId: ctx.user.id } }),
    prisma.rating.count({ where: { userId: ctx.user.id } }),
    prisma.review.count({ where: { userId: ctx.user.id } }),
  ]);
  return NextResponse.json({
    user: {
      id: ctx.user.id,
      username: ctx.user.username,
      name: ctx.user.name,
      email: ctx.user.email,
    },
    counts: {
      watched: counts[0],
      watchlist: counts[1],
      ratings: counts[2],
      reviews: counts[3],
    },
  });
}