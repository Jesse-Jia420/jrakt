import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authenticateRequestUser } from "@/lib/request-auth";
import { buildUserExport } from "@/lib/export-import";

export async function GET() {
  const ctx = await authenticateRequestUser();
  if (!ctx) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const dump = await buildUserExport(ctx.userId);
  await prisma.user.update({
    where: { id: ctx.userId },
    data: { lastExportAt: new Date() },
  });

  const filename = `jrakt-export-${dump.exportedAt.slice(0, 10)}.json`;
  return new NextResponse(JSON.stringify(dump, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
