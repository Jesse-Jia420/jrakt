"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { encrypt } from "@/lib/netflix/crypto";
import { runSyncForUser } from "@/lib/netflix/sync";

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

function assertSelfHosted(): void {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    throw new Error(
      "Netflix sync is self-hosted only. Set DEPLOYMENT_TARGET=self-hosted in your .env to enable this feature."
    );
  }
}

export async function connectNetflix(formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  let userId: string;
  try {
    userId = await requireUserId();
    assertSelfHosted();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const profileName = String(formData.get("profileName") ?? "").trim();

  if (!email || !password || !profileName) {
    return { ok: false, error: "Email, password, and profile name are required." };
  }
  if (password.length < 4) {
    return { ok: false, error: "Password is too short to be a valid Netflix password." };
  }

  const existing = await prisma.netflixConnection.findUnique({ where: { userId } });
  if (existing) {
    await prisma.netflixConnection.update({
      where: { id: existing.id },
      data: {
        encryptedEmail: encrypt(email),
        encryptedPassword: encrypt(password),
        profileName,
      },
    });
  } else {
    await prisma.netflixConnection.create({
      data: {
        userId,
        encryptedEmail: encrypt(email),
        encryptedPassword: encrypt(password),
        profileName,
      },
    });
  }

  // Kick off a first sync immediately so the user gets fast feedback.
  // We intentionally do NOT await — a sync takes 30-60s and we don't want to
  // hold the server action open that long. Status is polled on the next render.
  void runSyncForUser(userId).catch((e) => {
    console.error("[netflix] initial sync failed", e);
  });

  revalidatePath("/settings/netflix");
  revalidatePath("/settings");
  return { ok: true };
}

export async function disconnectNetflix(): Promise<void> {
  const userId = await requireUserId();
  await prisma.netflixConnection.deleteMany({ where: { userId } });
  revalidatePath("/settings/netflix");
  revalidatePath("/settings");
}

export async function triggerNetflixSync(): Promise<{ ok: true } | { ok: false; error: string }> {
  let userId: string;
  try {
    userId = await requireUserId();
    assertSelfHosted();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  void runSyncForUser(userId).catch((e) => {
    console.error("[netflix] manual sync failed", e);
  });
  revalidatePath("/settings/netflix");
  return { ok: true };
}
