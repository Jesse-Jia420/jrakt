/**
 * OpenLibrary adapter (https://openlibrary.org/developers/api).
 *
 * No authentication required. Rate limit: 1 req/sec per IP. We gate
 * requests in-process with a 1.1s minimum interval between calls.
 */

const BASE = "https://openlibrary.org";

// --- Rate limiter (1 req/sec) -------------------------------------------------
let lastCallAt = 0;
const MIN_INTERVAL_MS = 1100;
async function gate(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, MIN_INTERVAL_MS - (now - lastCallAt));
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastCallAt = Date.now();
}

async function olFetch<T>(url: string, revalidateSec = 3600): Promise<T> {
  await gate();
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "jrakt/2.0 (https://jrakt.local)" },
    next: { revalidate: revalidateSec },
  });
  if (!res.ok) {
    throw new Error(`OpenLibrary ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

// --- Types --------------------------------------------------------------------

export interface OpenLibraryDoc {
  key: string; // e.g. "/works/OL45804W"
  title: string;
  author_name?: string[];
  first_publish_year?: number;
  isbn?: string[];
  publisher?: string[];
  number_of_pages_median?: number;
  subjects?: string[];
  cover_i?: number;
  edition_count?: number;
  language?: string[];
  person?: string[];
  place?: string[];
  subject?: string[];
  publish_year?: number[];
  ratings_average?: number;
  ratings_count?: number;
  want_to_read_count?: number;
  currently_reading_count?: number;
  already_read_count?: number;
}

export interface OpenLibrarySearchResponse {
  numFound: number;
  start: number;
  docs: OpenLibraryDoc[];
}

export interface OpenLibraryWork {
  key: string;
  title: string;
  description?: string | string | { value: string };
  subjects?: string[];
  subject_places?: string[];
  subject_people?: string[];
  covers?: number[];
  first_publish_date?: string;
}

// --- Public API ---------------------------------------------------------------

/**
 * Curated subject list used when we need a "what's popular" feed for books.
 *
 * OpenLibrary has no native trending endpoint — their `search.json` is a
 * relevance-ranked text search. To produce a "Trending now"-style preview
 * we fan out across a handful of popular subjects, dedupe the results, and
 * take the first `limit` survivors. This is the same strategy used by
 * `safePopularBooks()` in `/api/search/top` and by `books-browse.tsx`.
 */
const TRENDING_SUBJECTS = [
  "fiction",
  "science_fiction",
  "fantasy",
  "mystery",
  "romance",
  "history",
  "biography",
  "philosophy",
] as const;

/**
 * "Trending" books — fan out across a curated subject list and dedupe.
 *
 * The output is a best-effort, curated preview — not a real trending feed.
 * Used by the Media hub's "Trending now" preview row for the Books section.
 */
export async function trending(limit = 10): Promise<OpenLibraryDoc[]> {
  const wanted = Math.max(1, Math.min(50, Math.trunc(limit)));
  const seen = new Set<string>();
  const out: OpenLibraryDoc[] = [];
  for (const subj of TRENDING_SUBJECTS) {
    if (out.length >= wanted) break;
    const docs = await search(`subject:${subj}`, 10).catch(() => []);
    for (const d of docs) {
      const id = stripWorkPrefix(d.key);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(d);
      if (out.length >= wanted) break;
    }
  }
  return out;
}

/** Search by free text (title, author, etc.). */
export async function search(
  query: string,
  limit = 20
): Promise<OpenLibraryDoc[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const url = `${BASE}/search.json?q=${encodeURIComponent(trimmed)}&limit=${limit}`;
  const json = await olFetch<OpenLibrarySearchResponse>(url, 3600);
  return json.docs ?? [];
}

/**
 * Search by author. Uses OpenLibrary's `author:` field scoping so the
 * global search can resolve a query like "Octavia Butler" to her books.
 */
export async function authorSearch(author: string, limit = 20): Promise<OpenLibraryDoc[]> {
  const trimmed = author.trim();
  if (!trimmed) return [];
  const url = `${BASE}/search.json?q=${encodeURIComponent(`author:${trimmed}`)}&limit=${limit}`;
  const json = await olFetch<OpenLibrarySearchResponse>(url, 3600);
  return json.docs ?? [];
}

/** Lookup by ISBN. Returns the first matching doc, or null. */
export async function byISBN(isbn: string): Promise<OpenLibraryDoc | null> {
  const cleaned = isbn.replace(/[^0-9Xx]/g, "");
  if (!cleaned) return null;
  const url = `${BASE}/isbn/${cleaned}.json`;
  try {
    const json = await olFetch<{ docs?: OpenLibraryDoc[] } | OpenLibraryDoc>(url, 86400);
    if (Array.isArray((json as { docs?: OpenLibraryDoc[] }).docs)) {
      return (json as { docs: OpenLibraryDoc[] }).docs[0] ?? null;
    }
    return json as OpenLibraryDoc;
  } catch {
    return null;
  }
}

/** Detail by work key (e.g. "/works/OL45804W"). */
export async function work(workKey: string): Promise<OpenLibraryWork | null> {
  // Accept both "/works/OL45804W" and "OL45804W".
  const key = workKey.startsWith("/works/") ? workKey : `/works/${workKey}`;
  try {
    return await olFetch<OpenLibraryWork>(`${BASE}${key}.json`, 86400);
  } catch {
    return null;
  }
}

// --- Normalizers --------------------------------------------------------------

export function normalizeOpenLibrary(
  doc: OpenLibraryDoc,
  work?: OpenLibraryWork | null
) {
  const description =
    typeof work?.description === "string"
      ? work.description
      : work?.description && typeof work.description === "object" && "value" in work.description
      ? work.description.value
      : null;
  const subjects = [
    ...(doc.subjects ?? []),
    ...(doc.subject ?? []),
    ...(work?.subjects ?? []),
  ];
  // dedupe
  const subjectSet = Array.from(new Set(subjects));
  const coverId = doc.cover_i ?? work?.covers?.[0] ?? null;
  return {
    openLibraryKey: doc.key, // e.g. "/works/OL45804W"
    sourceId: stripWorkPrefix(doc.key),
    title: doc.title,
    authors: doc.author_name ?? [],
    firstPublishYear: doc.first_publish_year ?? null,
    isbn: doc.isbn?.[0] ?? null,
    publishers: doc.publisher ?? [],
    pageCount: doc.number_of_pages_median ?? null,
    subjects: subjectSet.slice(0, 20),
    coverId,
    description,
    coverUrl: coverId != null
      ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`
      : null,
  };
}

export function stripWorkPrefix(key: string): string {
  if (key.startsWith("/works/")) return key.slice("/works/".length);
  if (key.startsWith("/books/")) return key.slice("/books/".length);
  return key;
}

/** Cover URL helper. `coverId` from `OpenLibraryDoc.cover_i` or `work.covers[0]`. */
export function coverUrl(coverId: number | null | undefined, size: "S" | "M" | "L" = "L"): string | null {
  if (coverId == null) return null;
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;
}
