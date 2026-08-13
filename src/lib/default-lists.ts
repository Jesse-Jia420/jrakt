import { prisma } from "@/lib/db";
import type { MediaKind } from "@/lib/media";

const DEFAULT_LIST_NAMES: Record<MediaKind, string> = {
  movie: "Movies: Watchlist",
  tv: "TV: Watchlist",
  anime: "Anime: Default list",
  manga: "Manga: Default list",
  book: "Books: Default list",
  game: "Games: Default list",
};

const DEFAULT_LIST_NAME_TO_KIND: Record<string, MediaKind> = (
  Object.entries(DEFAULT_LIST_NAMES) as Array<[MediaKind, string]>
).reduce(
  (acc, [kind, name]) => {
    acc[name] = kind;
    return acc;
  },
  {} as Record<string, MediaKind>
);

/** TypeTabs / default-list display order. */
export const MEDIA_KIND_ORDER: ReadonlyArray<MediaKind> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

export function defaultListName(kind: MediaKind): string {
  return DEFAULT_LIST_NAMES[kind];
}

/**
 * Resolve which media kind a default list belongs to.
 * Prefer pinned `mediaType`, then the canonical system name, then entry types.
 */
export function inferDefaultListKind(list: {
  mediaType?: string | null;
  name: string;
  entries?: Array<{ mediaItem?: { mediaType?: string | null } | null }>;
}): MediaKind | null {
  if (list.mediaType && list.mediaType in DEFAULT_LIST_NAMES) {
    return list.mediaType as MediaKind;
  }
  const byName = DEFAULT_LIST_NAME_TO_KIND[list.name];
  if (byName) return byName;
  const counts = new Map<string, number>();
  for (const e of list.entries ?? []) {
    const t = e.mediaItem?.mediaType;
    if (!t) continue;
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestN = 0;
  for (const [t, n] of counts) {
    if (n > bestN) {
      best = t;
      bestN = n;
    }
  }
  if (best && best in DEFAULT_LIST_NAMES) return best as MediaKind;
  return null;
}

export function mediaKindRank(kind: MediaKind | null | undefined): number {
  if (!kind) return MEDIA_KIND_ORDER.length;
  const i = MEDIA_KIND_ORDER.indexOf(kind);
  return i === -1 ? MEDIA_KIND_ORDER.length : i;
}

export async function findDefaultList(userId: string, kind: MediaKind) {
  return prisma.customList.findFirst({
    where: {
      userId,
      isDefault: true,
      OR: [
        { mediaType: kind },
        { entries: { some: { mediaItem: { mediaType: kind } } } },
        { name: defaultListName(kind) },
      ],
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function ensureDefaultList(userId: string, kind: MediaKind) {
  const existing = await findDefaultList(userId, kind);
  if (existing) {
    if (existing.mediaType !== kind) {
      return prisma.customList.update({
        where: { id: existing.id },
        data: { mediaType: kind, isDefault: true },
      });
    }
    return existing;
  }

  const name = defaultListName(kind);
  return prisma.customList.upsert({
    where: { userId_name: { userId, name } },
    create: { userId, name, isPublic: false, isDefault: true, mediaType: kind },
    update: { isDefault: true, mediaType: kind },
  });
}

export async function addMediaItemToDefaultList(input: {
  userId: string;
  kind: MediaKind;
  mediaItemId: string;
  addedAt?: Date;
  note?: string | null;
}) {
  const list = await ensureDefaultList(input.userId, input.kind);
  const aggregate = await prisma.listEntry.aggregate({
    where: { customListId: list.id },
    _max: { position: true },
  });
  return prisma.listEntry.upsert({
    where: {
      customListId_mediaItemId: {
        customListId: list.id,
        mediaItemId: input.mediaItemId,
      },
    },
    create: {
      customListId: list.id,
      mediaItemId: input.mediaItemId,
      position: (aggregate._max.position ?? -1) + 1,
      addedAt: input.addedAt,
      note: input.note,
    },
    update: input.note === undefined ? {} : { note: input.note },
  });
}

export async function removeMediaItemFromDefaultList(input: {
  userId: string;
  kind: MediaKind;
  mediaItemId: string;
}) {
  const list = await findDefaultList(input.userId, input.kind);
  if (!list) return { count: 0 };
  return prisma.listEntry.deleteMany({
    where: { customListId: list.id, mediaItemId: input.mediaItemId },
  });
}

export async function defaultListEntryIds(userId: string, kind?: MediaKind) {
  const lists = await prisma.customList.findMany({
    where: {
      userId,
      isDefault: true,
      ...(kind
        ? {
            OR: [
              { entries: { some: { mediaItem: { mediaType: kind } } } },
              { name: defaultListName(kind) },
            ],
          }
        : {}),
    },
    select: { id: true },
  });
  return lists.map((list) => list.id);
}

/**
 * Cheap "is this item in the user's default list for `kind`?" probe.
 *
 * Used by detail pages and browse views to render the "+ List" state. Runs
 * a single `findFirst` against ListEntry; the `customListId IN (default lists)`
 * subquery is small (≤6 rows per user) so the planner uses the
 * `customListId_mediaItemId` unique index.
 */
export async function isInDefaultList(input: {
  userId: string;
  kind: MediaKind;
  mediaItemId: string;
}): Promise<boolean> {
  const listIds = await defaultListEntryIds(input.userId, input.kind);
  if (listIds.length === 0) return false;
  const hit = await prisma.listEntry.findFirst({
    where: {
      customListId: { in: listIds },
      mediaItemId: input.mediaItemId,
    },
    select: { id: true },
  });
  return !!hit;
}

/**
 * Batch variant: returns the set of `mediaItemId`s that are in the user's
 * default list for `kind`. Designed for the browse views, which decorate
 * hundreds of posters per page.
 */
export async function defaultListMembershipSet(input: {
  userId: string;
  kind: MediaKind;
  mediaItemIds: string[];
}): Promise<Set<string>> {
  if (input.mediaItemIds.length === 0) return new Set();
  const listIds = await defaultListEntryIds(input.userId, input.kind);
  if (listIds.length === 0) return new Set();
  const rows = await prisma.listEntry.findMany({
    where: {
      customListId: { in: listIds },
      mediaItemId: { in: input.mediaItemIds },
    },
    select: { mediaItemId: true },
  });
  return new Set(rows.map((r) => r.mediaItemId));
}
