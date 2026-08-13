import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var __prismaWalReady: boolean | undefined;
}

export const prisma =
  global.__prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") global.__prisma = prisma;

/**
 * SQLite: enable WAL once per process for better concurrent read/write
 * behavior under Next.js (many RSC + API routes hitting the same db).
 * `busy_timeout` keeps writers from failing immediately under contention.
 * Skip entirely on Postgres / other providers (PRAGMA is SQLite-only).
 */
async function enableSqliteWalOnce(): Promise<void> {
  if (global.__prismaWalReady) return;
  global.__prismaWalReady = true;
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("file:") && !/sqlite/i.test(url)) return;
  try {
    // journal_mode returns a row — must use queryRaw, not executeRaw.
    await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL;");
    await prisma.$queryRawUnsafe("PRAGMA busy_timeout=5000;");
  } catch {
    /* locked or unexpected — ignore */
  }
}

void enableSqliteWalOnce();
