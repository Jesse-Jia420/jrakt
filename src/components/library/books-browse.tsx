import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { defaultListMembershipSet } from "@/lib/default-lists";
import { getTranslations } from "next-intl/server";
import { FilterPill } from "@/components/library/filter-pill";
import { TrendingRow } from "@/components/library/trending-row";
import { BookPosterGrid, BookPosterCard, type BookCard } from "@/components/books/book-poster-grid";
import {
  byISBN,
  normalizeOpenLibrary,
  search as olSearch,
  trending as olTrending,
  type OpenLibraryDoc,
} from "@/lib/sources/openlibrary";
import Link from "next/link";
import { schedulePrewarm } from "@/lib/prewarm";

export const dynamic = "force-dynamic";

export type { BookCard };

function toCardFromDoc(doc: OpenLibraryDoc): BookCard {
  const norm = normalizeOpenLibrary(doc, null);
  return {
    sourceId: norm.sourceId,
    title: norm.title,
    authors: norm.authors,
    year: norm.firstPublishYear,
    coverUrl: norm.coverUrl,
  };
}

async function loadPersonalStatus(
  userId: string | undefined,
  sourceIds: string[]
): Promise<Map<string, { inWatchlist: boolean; finished: boolean }>> {
  if (!userId || sourceIds.length === 0) return new Map();
  const items = await prisma.mediaItem.findMany({
    where: { source: "openlibrary", sourceId: { in: sourceIds } },
    select: { id: true, sourceId: true },
  });
  if (!items.length) return new Map();
  const localIds = items.map((m) => m.id);
  const [wlIds, finished] = await Promise.all([
    defaultListMembershipSet({ userId, kind: "book", mediaItemIds: localIds }),
    prisma.bookProgress.findMany({
      where: { userId, mediaItemId: { in: localIds }, status: "finished" },
      select: { mediaItemId: true },
    }),
  ]);
  const finishedSet = new Set(finished.map((b) => b.mediaItemId));
  const out = new Map<string, { inWatchlist: boolean; finished: boolean }>();
  for (const m of items) {
    if (!m.sourceId) continue;
    out.set(m.sourceId, {
      inWatchlist: wlIds.has(m.id),
      finished: finishedSet.has(m.id),
    });
  }
  return out;
}

export default async function BooksBrowseView({
  searchParams,
}: {
  searchParams?: { q?: string; isbn?: string };
}) {
  const t = await getTranslations("books");
  const tc = await getTranslations("common");
  const tLib = await getTranslations("library");
  const session = await auth();
  const query = searchParams?.q?.trim() || "";
  const isbn = searchParams?.isbn?.trim() || "";

  let popularItems: BookCard[] = [];
  let trendingItems: BookCard[] = [];
  let searchResults: BookCard[] = [];
  let error: string | null = null;

  try {
    if (isbn) {
      const doc = await byISBN(isbn);
      if (doc) {
        searchResults = [toCardFromDoc(doc)];
      }
    } else if (query) {
      const r = await olSearch(query);
      searchResults = r.map(toCardFromDoc);
    } else {
      // OpenLibrary has no native trending endpoint, so "popular" and
      // "trending" are both produced from the same curated-subject fan-out.
      const [popDocs, trendDocs] = await Promise.all([
        olTrending(30).catch(() => [] as OpenLibraryDoc[]),
        olTrending(10).catch(() => [] as OpenLibraryDoc[]),
      ]);
      popularItems = popDocs.map(toCardFromDoc);
      trendingItems = trendDocs.map(toCardFromDoc);
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const allIds = [...popularItems, ...trendingItems, ...searchResults].map((c) => c.sourceId);
  const status = await loadPersonalStatus(session?.user?.id, allIds);

  // Fire-and-forget prewarm: cache every surfaced book MediaItem.
  schedulePrewarm(
    [...popularItems, ...trendingItems, ...searchResults]
      .filter((b) => !!b.sourceId)
      .map((b) => ({ source: "openlibrary" as const, sourceId: b.sourceId, kind: "book" as const })),
    { concurrency: 4 }
  );

  return (
    <div className="space-y-10">
      <header>
        <h2 className="font-serif text-3xl">{t("title")}</h2>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <FilterPill q={query || isbn} clearHref="/library?type=book" />

      {!query && !isbn && (
        <TrendingRow
          title={tLib("trendingTitle")}
          subtitle={tLib("trendingSubtitle", { source: "OpenLibrary" })}
          emptyHint={tLib("trendingEmpty")}
          items={trendingItems}
          action={
            <Link
              href="/library?type=book"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {tLib("browseAll", { kind: t("title") })}
            </Link>
          }
          renderItem={(item) => (
            <BookPosterCard
              item={item}
              status={status.get(item.sourceId)}
            />
          )}
        />
      )}

      {error && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          {t("error", { message: error })}
        </div>
      )}

      {query || isbn ? (
        <BookPosterGrid
          items={searchResults}
          status={status}
          emptyHint={t("noResults")}
        />
      ) : (
        <BookPosterGrid
          items={popularItems}
          status={status}
          title={t("popular")}
          subtitle={t("popularSubtitle")}
          emptyHint={tc("empty")}
        />
      )}
    </div>
  );
}
