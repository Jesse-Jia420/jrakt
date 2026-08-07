import { prisma } from "@/lib/db";
import { tmdbImage } from "@/lib/utils";

/**
 * Aggregation helpers for the /people/[source]/[id] detail page.
 *
 * Pulls the person's full local filmography (from the Credit table)
 * along with the user's watch status for each entry, so the page can
 * render a poster strip + the user's completion percentage for that
 * author without any upstream API calls on the hot path.
 */

export type PersonRole = "director" | "actor" | "writer" | "producer" | "composer" | "creator" | "author" | "developer" | "other";

export interface PersonFilmographyItem {
  mediaItemId: string;
  tmdbId: number | null;
  source: string;
  sourceId: string | null;
  mediaType: string;
  title: string;
  year: number | null;
  posterPath: string | null;
  role: PersonRole;
  characterName: string | null;
  /** True when the user has at least one WatchHistory row for this item. */
  watched: boolean;
}

export interface PersonFilmography {
  /** All distinct media items in this person's local Credit cache. */
  items: PersonFilmographyItem[];
  /** Grouped by role — `director`, `actor`, … — sorted by watched first, then year desc. */
  byRole: Array<{ role: PersonRole; items: PersonFilmographyItem[]; total: number; watched: number }>;
  /** Distinct watched mediaItemIds for fast percent math. */
  watchedSet: Set<string>;
}

/**
 * Build the filmography for a single (source, sourceId) person by
 * joining their local Credit rows with the user's WatchHistory.
 *
 * One row per (mediaItem, role) pair. Duplicates across roles (the
 * same movie with both director + writer credits) are intentionally
 * kept so the UI can render the role badge per card.
 */
export async function getPersonFilmography(
  source: string,
  sourceId: string,
  userId: string | null
): Promise<PersonFilmography> {
  const person = await prisma.person.findUnique({
    where: { source_sourceId: { source, sourceId } },
    select: { id: true },
  });
  if (!person) {
    return { items: [], byRole: [], watchedSet: new Set() };
  }

  const credits = await prisma.credit.findMany({
    where: { personId: person.id },
    include: { mediaItem: true },
    orderBy: { orderIndex: "asc" },
  });

  if (credits.length === 0) {
    return { items: [], byRole: [], watchedSet: new Set() };
  }

  // Pull the user's watched set in one query.
  const watchedSet = new Set<string>();
  if (userId) {
    const watchedIds = await prisma.watchHistory.findMany({
      where: {
        userId,
        mediaItemId: { in: Array.from(new Set(credits.map((c) => c.mediaItemId))) },
      },
      select: { mediaItemId: true },
    });
    for (const w of watchedIds) watchedSet.add(w.mediaItemId);
  }

  // Project.
  const items: PersonFilmographyItem[] = credits.map((c) => ({
    mediaItemId: c.mediaItemId,
    tmdbId: c.mediaItem.tmdbId,
    source: c.mediaItem.source,
    sourceId: c.mediaItem.sourceId,
    mediaType: c.mediaItem.mediaType,
    title: c.mediaItem.title,
    year: c.mediaItem.year,
    posterPath: c.mediaItem.posterPath,
    role: c.role as PersonRole,
    characterName: c.characterName,
    watched: watchedSet.has(c.mediaItemId),
  }));

  // Group by role — used to render the per-role sections.
  const groups = new Map<PersonRole, PersonFilmographyItem[]>();
  for (const i of items) {
    if (!groups.has(i.role)) groups.set(i.role, []);
    groups.get(i.role)!.push(i);
  }
  const roleOrder: PersonRole[] = [
    "director",
    "writer",
    "actor",
    "producer",
    "composer",
    "creator",
    "author",
    "developer",
    "other",
  ];
  const byRole = roleOrder
    .filter((r) => groups.has(r))
    .map((r) => {
      const list = groups.get(r)!;
      const watched = list.filter((i) => i.watched).length;
      return {
        role: r,
        items: list.sort((a, b) => {
          // Watched first; within each group sort by year desc.
          if (a.watched !== b.watched) return a.watched ? -1 : 1;
          return (b.year ?? -Infinity) - (a.year ?? -Infinity);
        }),
        total: list.length,
        watched,
      };
    });

  return { items, byRole, watchedSet };
}

export interface PersonCompletion {
  /** Distinct titles the person has credit for across all roles + media types. */
  total: number;
  /** Distinct titles the user has watched. */
  watched: number;
  /** 0..100 */
  percent: number;
  /** Distinct media types the user has watched from them. */
  watchedMediaTypes: string[];
}

export async function getPersonCompletionFor(
  source: string,
  sourceId: string,
  userId: string
): Promise<PersonCompletion> {
  const person = await prisma.person.findUnique({
    where: { source_sourceId: { source, sourceId } },
    select: { id: true },
  });
  if (!person) {
    return { total: 0, watched: 0, percent: 0, watchedMediaTypes: [] };
  }

  const [allCredits, watchedCredits] = await Promise.all([
    prisma.credit.findMany({
      where: { personId: person.id },
      select: { mediaItemId: true },
    }),
    prisma.credit.findMany({
      where: {
        personId: person.id,
        mediaItem: {
          watchHistory: { some: { userId } },
        },
      },
      select: { mediaItemId: true, mediaItem: { select: { mediaType: true } } },
    }),
  ]);

  const totalDistinct = new Set(allCredits.map((c) => c.mediaItemId)).size;
  const watchedIds = new Set(watchedCredits.map((c) => c.mediaItemId));
  const watchedMediaTypes = Array.from(
    new Set(watchedCredits.map((c) => c.mediaItem.mediaType))
  ).sort();
  const watched = watchedIds.size;
  const percent = totalDistinct === 0 ? 0 : Math.round((watched / totalDistinct) * 100);
  return { total: totalDistinct, watched, percent, watchedMediaTypes };
}

/** Helper for the page — render a TMDB-style profile path at a given size. */
export function personProfileImage(path: string | null): string | null {
  return tmdbImage(path, "h632");
}