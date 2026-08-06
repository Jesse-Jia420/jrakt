import { z } from "zod";
import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";
import { cacheMediaItem, findMediaItemByTmdb } from "@/lib/media";
import { serializeQuery, DynamicListQuerySchema } from "@/lib/dynamic-lists";
import { ensureDefaultList } from "@/lib/default-lists";

export const JRAKT_EXPORT_VERSION = 1;

export interface JraktExport {
  format: "jrakt";
  version: number;
  exportedAt: string;
  user: {
    username: string | null;
    name: string | null;
    email: string | null;
    watchCountry: string | null;
  };
  history: {
    tmdbId: number;
    mediaType: "movie" | "tv";
    watchedAt: string;
    plays: number;
  }[];
  episodeProgress: {
    tmdbId: number;
    seasonNumber: number;
    episodeNumber: number;
    watchedAt: string;
    plays: number;
  }[];
  episodeRatings: {
    tmdbId: number;
    seasonNumber: number;
    episodeNumber: number;
    score: number;
    ratedAt: string;
  }[];
  ratings: {
    tmdbId: number;
    mediaType: "movie" | "tv";
    rating: number;
    liked: boolean | null;
    ratedAt: string;
  }[];
  reviews: {
    tmdbId: number;
    mediaType: "movie" | "tv";
    body: string;
    spoiler: boolean;
    createdAt: string;
  }[];
  watchlist: {
    tmdbId: number;
    mediaType: "movie" | "tv";
    note: string | null;
    addedAt: string;
  }[];
  lists: {
    name: string;
    description: string | null;
    isPublic: boolean;
    entries: {
      tmdbId: number;
      mediaType: "movie" | "tv";
      position: number;
      note: string | null;
    }[];
  }[];
  dynamicLists: {
    name: string;
    query: unknown;
  }[];
  notes: {
    tmdbId: number;
    mediaType: "movie" | "tv";
    body: string;
  }[];
}

const JraktItemSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(["movie", "tv"]),
});

/** Build a full user dump. */
export async function buildUserExport(userId: string): Promise<JraktExport> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

  const [
    history,
    episodeProgress,
    episodeRatings,
    ratings,
    reviews,
    watchlist,
    lists,
    dynamicLists,
    notes,
  ] = await Promise.all([
    prisma.watchHistory.findMany({
      where: { userId },
      include: { mediaItem: true },
      orderBy: { watchedAt: "asc" },
    }),
    prisma.episodeProgress.findMany({
      where: { userId },
      include: { mediaItem: true },
      orderBy: { watchedAt: "asc" },
    }),
    prisma.episodeRating.findMany({
      where: { userId },
      include: { mediaItem: true },
    }),
    prisma.rating.findMany({
      where: { userId },
      include: { mediaItem: true },
    }),
    prisma.review.findMany({
      where: { userId },
      include: { mediaItem: true },
    }),
    // v2: watchlist rows live in ListEntry under the user's per-kind
    // default CustomLists. Fetch all default lists for this user, then
    // their entries.
    prisma.listEntry.findMany({
      where: { customList: { userId, isDefault: true } },
      include: {
        mediaItem: true,
        customList: { select: { name: true } },
      },
    }),
    prisma.customList.findMany({
      where: { userId },
      include: {
        entries: {
          orderBy: { position: "asc" },
          include: { mediaItem: true },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.dynamicList.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.mediaItemNote.findMany({
      where: { userId },
      include: { mediaItem: true },
    }),
  ]);

  return {
    format: "jrakt",
    version: JRAKT_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    user: {
      username: user.username,
      name: user.name,
      email: user.email,
      watchCountry: user.watchCountry,
    },
    history: history.map((h) => ({
      tmdbId: h.mediaItem.tmdbId,
      mediaType: h.mediaItem.mediaType as "movie" | "tv",
      watchedAt: h.watchedAt.toISOString(),
      plays: h.plays,
    })),
    episodeProgress: episodeProgress.map((e) => ({
      tmdbId: e.mediaItem.tmdbId,
      seasonNumber: e.seasonNumber,
      episodeNumber: e.episodeNumber,
      watchedAt: e.watchedAt.toISOString(),
      plays: e.plays,
    })),
    episodeRatings: episodeRatings.map((e) => ({
      tmdbId: e.mediaItem.tmdbId,
      seasonNumber: e.seasonNumber,
      episodeNumber: e.episodeNumber,
      score: e.score,
      ratedAt: e.ratedAt.toISOString(),
    })),
    ratings: ratings.map((r) => ({
      tmdbId: r.mediaItem.tmdbId,
      mediaType: r.mediaItem.mediaType as "movie" | "tv",
      rating: r.score,
      liked: r.liked,
      ratedAt: r.ratedAt.toISOString(),
    })),
    reviews: reviews.map((r) => ({
      tmdbId: r.mediaItem.tmdbId,
      mediaType: r.mediaItem.mediaType as "movie" | "tv",
      body: r.body,
      spoiler: r.spoiler,
      createdAt: r.createdAt.toISOString(),
    })),
    watchlist: watchlist.map((w) => ({
      tmdbId: w.mediaItem.tmdbId,
      mediaType: w.mediaItem.mediaType as "movie" | "tv",
      note: w.note,
      addedAt: w.addedAt.toISOString(),
      // Include the originating default-list name so re-import can route
      // the entry back to the right per-kind list (v2 schema).
      defaultList: w.customList.name,
    })),
    lists: lists.map((l) => ({
      name: l.name,
      description: l.description,
      isPublic: l.isPublic,
      entries: l.entries.map((e) => ({
        tmdbId: e.mediaItem.tmdbId,
        mediaType: e.mediaItem.mediaType as "movie" | "tv",
        position: e.position,
        note: e.note,
      })),
    })),
    dynamicLists: dynamicLists.map((d) => ({
      name: d.name,
      query: safeJson(d.query),
    })),
    notes: notes.map((n) => ({
      tmdbId: n.mediaItem.tmdbId,
      mediaType: n.mediaItem.mediaType as "movie" | "tv",
      body: n.body,
    })),
  };
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function ensureMedia(tmdbId: number, mediaType: "movie" | "tv") {
  const local = await findMediaItemByTmdb(tmdbId, mediaType);
  if (local) return local;
  const detail = mediaType === "tv" ? await tmdb.tvDetail(tmdbId) : await tmdb.movieDetail(tmdbId);
  return cacheMediaItem(detail, mediaType);
}

export interface ImportSummary {
  history: number;
  episodeProgress: number;
  episodeRatings: number;
  ratings: number;
  reviews: number;
  watchlist: number;
  lists: number;
  listEntries: number;
  dynamicLists: number;
  notes: number;
  skipped: number;
  errors: string[];
}

function emptySummary(): ImportSummary {
  return {
    history: 0,
    episodeProgress: 0,
    episodeRatings: 0,
    ratings: 0,
    reviews: 0,
    watchlist: 0,
    lists: 0,
    listEntries: 0,
    dynamicLists: 0,
    notes: 0,
    skipped: 0,
    errors: [],
  };
}

function looksLikeJraktItem(item: unknown): boolean {
  return (
    !!item &&
    typeof item === "object" &&
    typeof (item as { tmdbId?: unknown }).tmdbId === "number" &&
    typeof (item as { mediaType?: unknown }).mediaType === "string"
  );
}

/** Normalize either a jrakt export or a Trakt-ish payload into flat jrakt arrays. */
export function normalizeImportPayload(raw: unknown): Partial<JraktExport> {
  if (!raw || typeof raw !== "object") {
    throw new Error("Import body must be a JSON object");
  }
  const obj = raw as Record<string, unknown>;

  // Native jrakt export (or flat arrays already in jrakt shape).
  if (obj.format === "jrakt" || typeof obj.version === "number") {
    return obj as Partial<JraktExport>;
  }

  const out: Partial<JraktExport> = {
    history: [],
    ratings: [],
    watchlist: [],
    episodeProgress: [],
  };

  if (Array.isArray(obj.history)) {
    if (obj.history.length === 0 || looksLikeJraktItem(obj.history[0])) {
      out.history = obj.history as JraktExport["history"];
    } else {
      for (const item of obj.history) {
        const mapped = mapTraktHistory(item);
        if (mapped?.kind === "movie") out.history!.push(mapped.row);
        if (mapped?.kind === "episode") out.episodeProgress!.push(mapped.row);
      }
    }
  }

  if (Array.isArray(obj.ratings)) {
    if (obj.ratings.length === 0 || looksLikeJraktItem(obj.ratings[0])) {
      out.ratings = obj.ratings as JraktExport["ratings"];
    } else {
      for (const item of obj.ratings) {
        const mapped = mapTraktRating(item);
        if (mapped) out.ratings!.push(mapped);
      }
    }
  }

  if (Array.isArray(obj.watchlist)) {
    if (obj.watchlist.length === 0 || looksLikeJraktItem(obj.watchlist[0])) {
      out.watchlist = obj.watchlist as JraktExport["watchlist"];
    } else {
      for (const item of obj.watchlist) {
        const mapped = mapTraktWatchlist(item);
        if (mapped) out.watchlist!.push(mapped);
      }
    }
  }

  if (Array.isArray(obj.episodeProgress)) {
    out.episodeProgress = [
      ...(out.episodeProgress ?? []),
      ...(obj.episodeProgress as JraktExport["episodeProgress"]),
    ];
  }
  if (Array.isArray(obj.episodeRatings)) out.episodeRatings = obj.episodeRatings as JraktExport["episodeRatings"];
  if (Array.isArray(obj.reviews)) out.reviews = obj.reviews as JraktExport["reviews"];
  if (Array.isArray(obj.lists)) out.lists = obj.lists as JraktExport["lists"];
  if (Array.isArray(obj.dynamicLists)) out.dynamicLists = obj.dynamicLists as JraktExport["dynamicLists"];
  if (Array.isArray(obj.notes)) out.notes = obj.notes as JraktExport["notes"];

  return out;
}

function mapTraktHistory(item: unknown):
  | { kind: "movie"; row: JraktExport["history"][number] }
  | { kind: "episode"; row: JraktExport["episodeProgress"][number] }
  | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const watchedAt = String(o.watched_at ?? o.watchedAt ?? new Date().toISOString());
  if (o.type === "movie" || o.movie) {
    const movie = o.movie as { ids?: { tmdb?: number } } | undefined;
    const tmdbId = movie?.ids?.tmdb ?? (typeof o.tmdbId === "number" ? o.tmdbId : null);
    if (!tmdbId) return null;
    return {
      kind: "movie",
      row: { tmdbId, mediaType: "movie", watchedAt, plays: 1 },
    };
  }
  if (o.type === "episode" || o.episode) {
    const show = o.show as { ids?: { tmdb?: number } } | undefined;
    const ep = o.episode as { season?: number; number?: number } | undefined;
    const tmdbId = show?.ids?.tmdb;
    if (!tmdbId || ep?.season == null || ep?.number == null) return null;
    return {
      kind: "episode",
      row: {
        tmdbId,
        seasonNumber: ep.season,
        episodeNumber: ep.number,
        watchedAt,
        plays: 1,
      },
    };
  }
  return null;
}

function mapTraktRating(item: unknown): JraktExport["ratings"][number] | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const rating = Number(o.rating ?? o.score);
  if (!Number.isFinite(rating)) return null;
  const ratedAt = String(o.rated_at ?? o.ratedAt ?? new Date().toISOString());
  if (o.movie || o.type === "movie") {
    const movie = o.movie as { ids?: { tmdb?: number } } | undefined;
    const tmdbId = movie?.ids?.tmdb ?? (typeof o.tmdbId === "number" ? o.tmdbId : null);
    if (!tmdbId) return null;
    return { tmdbId, mediaType: "movie", rating, liked: rating >= 8, ratedAt };
  }
  if (o.show || o.type === "show") {
    const show = o.show as { ids?: { tmdb?: number } } | undefined;
    const tmdbId = show?.ids?.tmdb ?? (typeof o.tmdbId === "number" ? o.tmdbId : null);
    if (!tmdbId) return null;
    return { tmdbId, mediaType: "tv", rating, liked: rating >= 8, ratedAt };
  }
  if (typeof o.tmdbId === "number" && (o.mediaType === "movie" || o.mediaType === "tv")) {
    return {
      tmdbId: o.tmdbId,
      mediaType: o.mediaType,
      rating,
      liked: rating >= 8,
      ratedAt,
    };
  }
  return null;
}

function mapTraktWatchlist(item: unknown): JraktExport["watchlist"][number] | null {
  if (!item || typeof item !== "object") return null;
  const o = item as Record<string, unknown>;
  const addedAt = String(o.listed_at ?? o.addedAt ?? new Date().toISOString());
  const note = (o.notes as string | null | undefined) ?? (o.note as string | null | undefined) ?? null;
  if (o.type === "movie" || o.movie) {
    const movie = o.movie as { ids?: { tmdb?: number } } | undefined;
    const tmdbId = movie?.ids?.tmdb ?? (typeof o.tmdbId === "number" ? o.tmdbId : null);
    if (!tmdbId) return null;
    return { tmdbId, mediaType: "movie", note, addedAt };
  }
  if (o.type === "show" || o.show) {
    const show = o.show as { ids?: { tmdb?: number } } | undefined;
    const tmdbId = show?.ids?.tmdb ?? (typeof o.tmdbId === "number" ? o.tmdbId : null);
    if (!tmdbId) return null;
    return { tmdbId, mediaType: "tv", note, addedAt };
  }
  if (typeof o.tmdbId === "number" && (o.mediaType === "movie" || o.mediaType === "tv")) {
    return { tmdbId: o.tmdbId, mediaType: o.mediaType, note, addedAt };
  }
  return null;
}

/**
 * Merge an import payload into the user's library. Idempotent upserts where possible.
 * Caps TMDB enrichment calls so a huge import doesn't hang forever.
 */
export async function importUserData(
  userId: string,
  raw: unknown,
  opts?: { maxTmdbCalls?: number }
): Promise<ImportSummary> {
  const data = normalizeImportPayload(raw);
  const summary = emptySummary();
  const maxTmdb = opts?.maxTmdbCalls ?? 400;
  let tmdbCalls = 0;

  const resolve = async (tmdbId: number, mediaType: "movie" | "tv") => {
    const existing = await findMediaItemByTmdb(tmdbId, mediaType);
    if (existing) return existing;
    if (tmdbCalls >= maxTmdb) {
      summary.skipped += 1;
      return null;
    }
    tmdbCalls += 1;
    try {
      return await ensureMedia(tmdbId, mediaType);
    } catch (e) {
      summary.errors.push(`tmdb ${mediaType}/${tmdbId}: ${String(e)}`);
      summary.skipped += 1;
      return null;
    }
  };

  for (const item of data.history ?? []) {
    try {
      const parsed = JraktItemSchema.extend({
        watchedAt: z.string(),
        plays: z.number().int().positive().optional(),
      }).parse(item);
      const media = await resolve(parsed.tmdbId, parsed.mediaType);
      if (!media) continue;
      await prisma.watchHistory.create({
        data: {
          userId,
          mediaItemId: media.id,
          watchedAt: new Date(parsed.watchedAt),
          plays: parsed.plays ?? 1,
        },
      });
      summary.history += 1;
    } catch (e) {
      summary.errors.push(`history: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const item of data.episodeProgress ?? []) {
    try {
      const parsed = z
        .object({
          tmdbId: z.number().int().positive(),
          seasonNumber: z.number().int().positive(),
          episodeNumber: z.number().int().positive(),
          watchedAt: z.string(),
          plays: z.number().int().positive().optional(),
        })
        .parse(item);
      const media = await resolve(parsed.tmdbId, "tv");
      if (!media) continue;
      await prisma.episodeProgress.upsert({
        where: {
          userId_mediaItemId_seasonNumber_episodeNumber: {
            userId,
            mediaItemId: media.id,
            seasonNumber: parsed.seasonNumber,
            episodeNumber: parsed.episodeNumber,
          },
        },
        create: {
          userId,
          mediaItemId: media.id,
          seasonNumber: parsed.seasonNumber,
          episodeNumber: parsed.episodeNumber,
          watchedAt: new Date(parsed.watchedAt),
          plays: parsed.plays ?? 1,
        },
        update: {
          watchedAt: new Date(parsed.watchedAt),
          plays: parsed.plays ?? 1,
        },
      });
      summary.episodeProgress += 1;
    } catch (e) {
      summary.errors.push(`episodeProgress: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const item of data.episodeRatings ?? []) {
    try {
      const parsed = z
        .object({
          tmdbId: z.number().int().positive(),
          seasonNumber: z.number().int().positive(),
          episodeNumber: z.number().int().positive(),
          score: z.number().int().min(1).max(10),
          ratedAt: z.string().optional(),
        })
        .parse(item);
      const media = await resolve(parsed.tmdbId, "tv");
      if (!media) continue;
      await prisma.episodeRating.upsert({
        where: {
          userId_mediaItemId_seasonNumber_episodeNumber: {
            userId,
            mediaItemId: media.id,
            seasonNumber: parsed.seasonNumber,
            episodeNumber: parsed.episodeNumber,
          },
        },
        create: {
          userId,
          mediaItemId: media.id,
          seasonNumber: parsed.seasonNumber,
          episodeNumber: parsed.episodeNumber,
          score: parsed.score,
          ratedAt: parsed.ratedAt ? new Date(parsed.ratedAt) : new Date(),
        },
        update: {
          score: parsed.score,
          ratedAt: parsed.ratedAt ? new Date(parsed.ratedAt) : new Date(),
        },
      });
      summary.episodeRatings += 1;
    } catch (e) {
      summary.errors.push(`episodeRatings: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const item of data.ratings ?? []) {
    try {
      const parsed = JraktItemSchema.extend({
        rating: z.number().min(1).max(10),
        liked: z.boolean().nullable().optional(),
        ratedAt: z.string().optional(),
      }).parse(item);
      const media = await resolve(parsed.tmdbId, parsed.mediaType);
      if (!media) continue;
      await prisma.rating.upsert({
        where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
        create: {
          userId,
          mediaItemId: media.id,
          score: Math.round(parsed.rating),
          liked: parsed.liked ?? null,
          ratedAt: parsed.ratedAt ? new Date(parsed.ratedAt) : new Date(),
        },
        update: {
          score: Math.round(parsed.rating),
          liked: parsed.liked ?? null,
          ratedAt: parsed.ratedAt ? new Date(parsed.ratedAt) : new Date(),
        },
      });
      summary.ratings += 1;
    } catch (e) {
      summary.errors.push(`ratings: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const item of data.reviews ?? []) {
    try {
      const parsed = JraktItemSchema.extend({
        body: z.string().min(1),
        spoiler: z.boolean().optional(),
        createdAt: z.string().optional(),
      }).parse(item);
      const media = await resolve(parsed.tmdbId, parsed.mediaType);
      if (!media) continue;
      const existing = await prisma.review.findFirst({
        where: { userId, mediaItemId: media.id },
      });
      if (existing) {
        await prisma.review.update({
          where: { id: existing.id },
          data: { body: parsed.body, spoiler: parsed.spoiler ?? false },
        });
      } else {
        await prisma.review.create({
          data: {
            userId,
            mediaItemId: media.id,
            body: parsed.body,
            spoiler: parsed.spoiler ?? false,
            createdAt: parsed.createdAt ? new Date(parsed.createdAt) : new Date(),
          },
        });
      }
      summary.reviews += 1;
    } catch (e) {
      summary.errors.push(`reviews: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const item of data.watchlist ?? []) {
    try {
      const parsed = JraktItemSchema.extend({
        note: z.string().nullable().optional(),
        addedAt: z.string().optional(),
      }).parse(item);
      const media = await resolve(parsed.tmdbId, parsed.mediaType);
      if (!media) continue;
      // v2: route the item into the user's per-kind default CustomList.
      // The list is auto-created if missing (e.g. on a brand-new account).
      const defaultList = await ensureDefaultList(userId, parsed.mediaType);
      const addedAt = parsed.addedAt ? new Date(parsed.addedAt) : new Date();
      const agg = await prisma.listEntry.aggregate({
        where: { customListId: defaultList.id },
        _max: { position: true },
      });
      const nextPos = (agg._max.position ?? -1) + 1;
      await prisma.listEntry.upsert({
        where: {
          customListId_mediaItemId: {
            customListId: defaultList.id,
            mediaItemId: media.id,
          },
        },
        create: {
          customListId: defaultList.id,
          mediaItemId: media.id,
          note: parsed.note ?? null,
          addedAt,
          position: nextPos,
        },
        update: {
          note: parsed.note ?? null,
        },
      });
      summary.watchlist += 1;
    } catch (e) {
      summary.errors.push(`watchlist: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const list of data.lists ?? []) {
    try {
      const name = String((list as { name?: string }).name ?? "").trim();
      if (!name) {
        summary.skipped += 1;
        continue;
      }
      const description =
        ((list as { description?: string | null }).description ?? null) as string | null;
      const isPublic = Boolean((list as { isPublic?: boolean }).isPublic);
      const created = await prisma.customList.upsert({
        where: { userId_name: { userId, name } },
        create: { userId, name, description, isPublic },
        update: { description, isPublic },
      });
      summary.lists += 1;
      const entries = Array.isArray((list as { entries?: unknown[] }).entries)
        ? ((list as { entries: unknown[] }).entries)
        : [];
      for (const entry of entries) {
        try {
          const parsed = JraktItemSchema.extend({
            position: z.number().int().nonnegative().optional(),
            note: z.string().nullable().optional(),
          }).parse(entry);
          const media = await resolve(parsed.tmdbId, parsed.mediaType);
          if (!media) continue;
          const agg = await prisma.listEntry.aggregate({
            where: { customListId: created.id },
            _max: { position: true },
          });
          const position = parsed.position ?? (agg._max.position ?? -1) + 1;
          await prisma.listEntry.upsert({
            where: {
              customListId_mediaItemId: {
                customListId: created.id,
                mediaItemId: media.id,
              },
            },
            create: {
              customListId: created.id,
              mediaItemId: media.id,
              position,
              note: parsed.note ?? null,
            },
            update: { note: parsed.note ?? null },
          });
          summary.listEntries += 1;
        } catch (e) {
          summary.errors.push(`listEntry: ${String(e)}`);
          summary.skipped += 1;
        }
      }
    } catch (e) {
      summary.errors.push(`lists: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const dl of data.dynamicLists ?? []) {
    try {
      const name = String((dl as { name?: string }).name ?? "").trim();
      if (!name) {
        summary.skipped += 1;
        continue;
      }
      const query = DynamicListQuerySchema.parse((dl as { query?: unknown }).query ?? {});
      const count = await prisma.dynamicList.count({ where: { userId } });
      const existing = await prisma.dynamicList.findUnique({
        where: { userId_name: { userId, name } },
      });
      if (!existing && count >= 5) {
        summary.skipped += 1;
        continue;
      }
      await prisma.dynamicList.upsert({
        where: { userId_name: { userId, name } },
        create: { userId, name, query: serializeQuery(query) },
        update: { query: serializeQuery(query) },
      });
      summary.dynamicLists += 1;
    } catch (e) {
      summary.errors.push(`dynamicLists: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  for (const item of data.notes ?? []) {
    try {
      const parsed = JraktItemSchema.extend({ body: z.string().min(1) }).parse(item);
      const media = await resolve(parsed.tmdbId, parsed.mediaType);
      if (!media) continue;
      await prisma.mediaItemNote.upsert({
        where: { userId_mediaItemId: { userId, mediaItemId: media.id } },
        create: { userId, mediaItemId: media.id, body: parsed.body.slice(0, 2000) },
        update: { body: parsed.body.slice(0, 2000) },
      });
      summary.notes += 1;
    } catch (e) {
      summary.errors.push(`notes: ${String(e)}`);
      summary.skipped += 1;
    }
  }

  // Cap error list for response size.
  summary.errors = summary.errors.slice(0, 40);
  return summary;
}

/** Cascade-delete the user row (Prisma relations handle the rest). */
export async function deleteUserAccount(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true },
  });
  if (!user) return null;
  await prisma.user.delete({ where: { id: userId } });
  return user;
}
