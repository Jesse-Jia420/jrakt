"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateToken } from "@/lib/sync";
import { WATCH_COUNTRIES } from "@/lib/countries";
import { revalidatePath } from "next/cache";

export async function createSyncToken(formData: FormData): Promise<{ raw: string }> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const name = String(formData.get("name") ?? "").trim() || "Untitled token";
  const { raw, hash, prefix } = generateToken();
  await prisma.syncToken.create({
    data: {
      userId: session.user.id,
      name,
      tokenHash: hash,
      prefix,
      scopes: "read,write,sync",
    },
  });
  revalidatePath("/settings");
  return { raw };
}

export async function revokeSyncToken(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const id = String(formData.get("id") ?? "");
  await prisma.syncToken.deleteMany({ where: { id, userId: session.user.id } });
  revalidatePath("/settings");
}

export async function updateWatchCountry(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const country = String(formData.get("watchCountry") ?? "").toUpperCase();
  const allowed = new Set(WATCH_COUNTRIES.map((c) => c.code));
  if (!allowed.has(country as (typeof WATCH_COUNTRIES)[number]["code"])) {
    throw new Error("Invalid country");
  }
  await prisma.user.update({
    where: { id: session.user.id },
    data: { watchCountry: country },
  });
  revalidatePath("/settings");
  revalidatePath("/movies");
  revalidatePath("/shows");
}