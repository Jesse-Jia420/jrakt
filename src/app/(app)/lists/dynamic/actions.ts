"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  DYNAMIC_LIST_LIMIT,
  DynamicListQuerySchema,
  serializeQuery,
  type DynamicListQuery,
} from "@/lib/dynamic-lists";

async function requireUserId() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

function parseFormQuery(formData: FormData): DynamicListQuery {
  const csv = (key: string) =>
    String(formData.get(key) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const num = (key: string) => {
    const raw = String(formData.get(key) ?? "").trim();
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  };

  return DynamicListQuerySchema.parse({
    mediaType: String(formData.get("mediaType") ?? "any") || "any",
    includeGenres: csv("includeGenres"),
    excludeGenres: csv("excludeGenres"),
    yearMin: num("yearMin"),
    yearMax: num("yearMax"),
    runtimeMin: num("runtimeMin"),
    runtimeMax: num("runtimeMax"),
    minTmdbRating: num("minTmdbRating"),
    watched: String(formData.get("watched") ?? "any") || "any",
    rated: String(formData.get("rated") ?? "any") || "any",
    minUserRating: num("minUserRating"),
    inListId: String(formData.get("inListId") ?? "").trim() || undefined,
    notInListId: String(formData.get("notInListId") ?? "").trim() || undefined,
  });
}

export async function createDynamicList(formData: FormData) {
  const userId = await requireUserId();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Name is required");
  if (name.length > 80) throw new Error("Name is too long (max 80 chars)");

  const count = await prisma.dynamicList.count({ where: { userId } });
  if (count >= DYNAMIC_LIST_LIMIT) {
    throw new Error(`Limit reached: ${DYNAMIC_LIST_LIMIT} dynamic lists per user`);
  }

  const query = parseFormQuery(formData);
  const list = await prisma.dynamicList.create({
    data: {
      userId,
      name,
      query: serializeQuery(query),
    },
  });

  revalidatePath("/lists");
  redirect(`/lists/dynamic/${list.id}`);
}

export async function deleteDynamicList(formData: FormData) {
  const userId = await requireUserId();
  const id = String(formData.get("id") ?? "");
  if (!id) throw new Error("id required");
  await prisma.dynamicList.deleteMany({ where: { id, userId } });
  revalidatePath("/lists");
  redirect("/lists");
}

export async function updateDynamicList(formData: FormData) {
  const userId = await requireUserId();
  const id = String(formData.get("id") ?? "");
  if (!id) throw new Error("id required");
  const existing = await prisma.dynamicList.findFirst({ where: { id, userId } });
  if (!existing) throw new Error("Not found");

  const name = String(formData.get("name") ?? "").trim() || existing.name;
  const query = parseFormQuery(formData);
  await prisma.dynamicList.update({
    where: { id },
    data: { name, query: serializeQuery(query) },
  });
  revalidatePath(`/lists/dynamic/${id}`);
  revalidatePath("/lists");
  redirect(`/lists/dynamic/${id}`);
}
