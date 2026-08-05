"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { findMediaItem, upsertMediaItem } from "@/lib/media";
import { detail, imageUrl, normalizeIGDB, type IGDBGame } from "@/lib/sources/igdb";

export type GameStatus = "want" | "playing" | "completed" | "backlog" | "dropped";

export async function cacheGame(game: IGDBGame) {
  const normalized = normalizeIGDB(game);
  return upsertMediaItem({
    source: "igdb",
    sourceId: String(game.id),
    mediaType: "game",
    title: game.name,
    overview: game.summary ?? null,
    posterPath: normalized.posterPath,
    releaseDate: normalized.releaseDate,
    year: normalized.year,
    rating: normalized.rating,
    voteCount: normalized.voteCount,
    genres: normalized.genres,
    metadata: {
      slug: game.slug ?? null,
      storyline: game.storyline ?? null,
      platforms: normalized.platforms,
      companies: game.involved_companies ?? [],
      screenshots: game.screenshots?.map((item) => imageUrl(item.url, "t_screenshot_big")) ?? [],
      videos: game.videos ?? [],
    },
  });
}

async function requireUserId() {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in");
  return session.user.id;
}

async function ensureGame(igdbId: number) {
  const existing = await findMediaItem("igdb", String(igdbId));
  return existing ?? cacheGame(await detail(igdbId));
}

async function setStatus(igdbId: number, status: GameStatus) {
  const userId = await requireUserId();
  const media = await ensureGame(igdbId);
  const existing = await prisma.gameProgress.findUnique({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
  });
  const now = new Date();
  await prisma.gameProgress.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: {
      userId,
      mediaItemId: media.id,
      status,
      startedAt: status === "playing" ? now : null,
      finishedAt: status === "completed" ? now : null,
    },
    update: {
      status,
      startedAt: status === "playing" && !existing?.startedAt ? now : existing?.startedAt,
      finishedAt: status === "completed" ? now : existing?.finishedAt,
    },
  });
  revalidatePath("/games");
  revalidatePath(`/games/${igdbId}`);
}

export async function addGameToWatchlist(input: { igdbId: number }) {
  const userId = await requireUserId();
  const media = await ensureGame(input.igdbId);
  await prisma.watchlistItem.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id },
    update: {},
  });
  revalidatePath("/games");
  revalidatePath(`/games/${input.igdbId}`);
}

export async function addGameProgress(input: { igdbId: number; status?: GameStatus }) {
  return setStatus(input.igdbId, input.status ?? "want");
}
export async function markPlaying(input: { igdbId: number }) { return setStatus(input.igdbId, "playing"); }
export async function markCompleted(input: { igdbId: number }) { return setStatus(input.igdbId, "completed"); }
export async function markBacklog(input: { igdbId: number }) { return setStatus(input.igdbId, "backlog"); }
export async function markDropped(input: { igdbId: number }) { return setStatus(input.igdbId, "dropped"); }

export async function updateHoursPlayed(input: { igdbId: number; hoursPlayed: number }) {
  if (!Number.isInteger(input.hoursPlayed) || input.hoursPlayed < 0) throw new Error("Hours played must be a non-negative integer");
  const userId = await requireUserId();
  const media = await ensureGame(input.igdbId);
  await prisma.gameProgress.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, status: "playing", hoursPlayed: input.hoursPlayed, startedAt: new Date() },
    update: { hoursPlayed: input.hoursPlayed },
  });
  revalidatePath(`/games/${input.igdbId}`);
}

export async function rateGame(input: { igdbId: number; rating: number }) {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 10) throw new Error("Rating must be 1–10");
  const userId = await requireUserId();
  const media = await ensureGame(input.igdbId);
  await prisma.gameProgress.upsert({
    where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
    create: { userId, mediaItemId: media.id, status: "playing", rating: input.rating },
    update: { rating: input.rating },
  });
  revalidatePath(`/games/${input.igdbId}`);
}
