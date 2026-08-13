"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateToken } from "@/lib/sync";
import { WATCH_COUNTRIES } from "@/lib/countries";
import { revalidatePath } from "next/cache";

const DEFAULT_MEDIA_TYPES = ["movie", "tv", "anime", "manga", "book", "game"] as const;
type DefaultMediaType = (typeof DEFAULT_MEDIA_TYPES)[number];

function parseDefaultMediaType(value: unknown): DefaultMediaType | null {
  if (typeof value !== "string") return null;
  return (DEFAULT_MEDIA_TYPES as readonly string[]).includes(value)
    ? (value as DefaultMediaType)
    : null;
}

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
  revalidatePath("/settings/tokens");
  revalidatePath("/settings/radarr");
  return { raw };
}

export async function revokeSyncToken(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const id = String(formData.get("id") ?? "");
  await prisma.syncToken.deleteMany({ where: { id, userId: session.user.id } });
  revalidatePath("/settings");
  revalidatePath("/settings/tokens");
  revalidatePath("/settings/radarr");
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
  revalidatePath("/settings/preferences");
  revalidatePath("/movies");
  revalidatePath("/shows");
}

export async function updateDefaultMediaType(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const parsed = parseDefaultMediaType(formData.get("defaultMediaType"));
  if (!parsed) throw new Error("Invalid media type");
  await prisma.user.update({
    where: { id: session.user.id },
    data: { defaultMediaType: parsed },
  });
  revalidatePath("/settings");
  revalidatePath("/settings/preferences");
  revalidatePath("/");
}