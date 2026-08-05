"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";

const KINDS = ["calendar", "sync", "scrobble"] as const;
type Kind = (typeof KINDS)[number];

function isKind(value: string): value is Kind {
  return (KINDS as readonly string[]).includes(value);
}

export async function addChannel(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const appriseUrl = String(formData.get("appriseUrl") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim() || "Channel";
  const kind = String(formData.get("kind") ?? "");
  if (!isKind(kind)) throw new Error("Invalid kind");
  if (!appriseUrl) throw new Error("Missing URL");
  await prisma.notificationChannel.create({
    data: { userId: session.user.id, appriseUrl, label, kind, enabled: true },
  });
  revalidatePath("/settings/notifications");
}

export async function removeChannel(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const id = String(formData.get("id") ?? "");
  await prisma.notificationChannel.deleteMany({ where: { id, userId: session.user.id } });
  revalidatePath("/settings/notifications");
}

export async function toggleChannel(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const id = String(formData.get("id") ?? "");
  const enabled = formData.get("enabled") === "1";
  await prisma.notificationChannel.updateMany({
    where: { id, userId: session.user.id },
    data: { enabled },
  });
  revalidatePath("/settings/notifications");
}

export async function togglePreference(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const kind = String(formData.get("kind") ?? "");
  if (!isKind(kind)) throw new Error("Invalid kind");
  const enabled = formData.get("enabled") === "1";
  await prisma.notificationPreference.upsert({
    where: { userId_kind: { userId: session.user.id, kind } },
    create: { userId: session.user.id, kind, enabled },
    update: { enabled },
  });
  revalidatePath("/settings/notifications");
}