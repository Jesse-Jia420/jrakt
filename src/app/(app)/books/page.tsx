import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { BookSearch } from "@/components/books/book-search";
import { BookPosterGrid, type BookCard } from "@/components/books/book-poster-grid";
import {
  byISBN,
  normalizeOpenLibrary,
  search as olSearch,
  stripWorkPrefix,
  work as olWork,
  type OpenLibraryDoc,
} from "@/lib/sources/openlibrary";

export const dynamic = "force-dynamic";

const POPULAR_SUBJECTS = [
  "fiction",
  "science_fiction",
  "fantasy",
  "mystery",
  "romance",
  "history",
  "biography",
  "philosophy",
];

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
  const [wl, finished] = await Promise.all([
    prisma.watchlistItem.findMany({
      where: { userId, mediaItemId: { in: localIds } },
      select: { mediaItemId: true },
    }),
    prisma.bookProgress.findMany({
      where: { userId, mediaItemId: { in: localIds }, status: "finished" },
      select: { mediaItemId: true },
    }),
  ]);
  const wlSet = new Set(wl.map((w) => w.mediaItemId));
  const finishedSet = new Set(finished.map((b) => b.mediaItemId));
  const out = new Map<string, { inWatchlist: boolean; finished: boolean }>();
  for (const m of items) {
    if (!m.sourceId) continue;
    out.set(m.sourceId, {
      inWatchlist: wlSet.has(m.id),
      finished: finishedSet.has(m.id),
    });
  }
  return out;
}

export default async function BooksPage({
  searchParams,
}: {
  searchParams?: { q?: string; isbn?: string };
}) {
  const t = await getTranslations("books");
  const tc = await getTranslations("common");
  const session = await auth();
  const query = searchParams?.q?.trim() || "";
  const isbn = searchParams?.isbn?.trim() || "";

  let popularItems: BookCard[] = [];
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
      // Popular: fetch by a few "popular" subjects. We dedupe across all
      // queries to produce a single merged popular list.
      const seen = new Set<string>();
      const merged: BookCard[] = [];
      for (const subj of POPULAR_SUBJECTS) {
        const docs = await olSearch(`subject:${subj}`, 10).catch(() => [] as OpenLibraryDoc[]);
        for (const d of docs) {
          const id = stripWorkPrefix(d.key);
          if (seen.has(id)) continue;
          seen.add(id);
          merged.push(toCardFromDoc(d));
          if (merged.length >= 30) break;
        }
        if (merged.length >= 30) break;
      }
      popularItems = merged;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const allIds = [...popularItems, ...searchResults].map((c) => c.sourceId);
  const status = await loadPersonalStatus(session?.user?.id, allIds);

  return (
    <div className="space-y-10">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <BookSearch initialQuery={query} initialIsbn={isbn} />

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
