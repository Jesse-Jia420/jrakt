"use server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateWebhookSecret, type WebhookService } from "@/lib/webhooks";
import { revalidatePath } from "next/cache";
import { createHash } from "node:crypto";

const SERVICES: WebhookService[] = ["plex", "jellyfin", "emby"];

function hashSecret(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function generateWebhookSecretForService(
  formData: FormData
): Promise<{ raw: string; service: WebhookService }> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const service = String(formData.get("service") ?? "") as WebhookService;
  if (!SERVICES.includes(service)) throw new Error("Invalid service");
  const { raw, prefix } = generateWebhookSecret(service);
  await prisma.webhookSecret.upsert({
    where: { userId_service: { userId: session.user.id, service } },
    create: {
      userId: session.user.id,
      service,
      secret: hashSecret(raw),
      prefix,
    },
    update: {
      secret: hashSecret(raw),
      prefix,
    },
  });
  revalidatePath("/settings/webhooks");
  return { raw, service };
}

export async function deleteWebhookSecret(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  const service = String(formData.get("service") ?? "") as WebhookService;
  if (!SERVICES.includes(service)) throw new Error("Invalid service");
  await prisma.webhookSecret.deleteMany({
    where: { userId: session.user.id, service },
  });
  revalidatePath("/settings/webhooks");
}