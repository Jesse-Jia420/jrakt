import { notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import {
  coverUrl as olCoverUrl,
  normalizeOpenLibrary,
  search as olSearch,
  stripWorkPrefix,
  work as olWork,
  type OpenLibraryDoc,
} from "@/lib/sources/openlibrary";
import { cacheBookItem } from "@/app/(app)/books/actions";
import { BookActions } from "@/components/books/book-actions";
import { BookProgressPanel } from "@/components/books/book-progress-panel";
import { isInDefaultList } from "@/lib/default-lists";
import { BackButton } from "@/components/nav/back-button";

export const dynamic = "force-dynamic";

export default async function BookDetailPage({ params }: { params: { id: string } }) {
  const sourceId = params.id;
  if (!sourceId) notFound();
  const t = await getTranslations("books");
  const tc = await getTranslations("common");

  // SourceId is a work key like OL45804W. Look it up via a search that
  // matches the work key directly (OpenLibrary search by key prefix).
  let doc: OpenLibraryDoc | null = null;
  try {
    // OpenLibrary has no direct work-key search in the public JSON API,
    // so we search by `key:/works/<id>` and pick the first.
    const r = await olSearch(`key:/works/${sourceId}`, 1);
    doc = r[0] ?? null;
  } catch {
    notFound();
  }
  if (!doc) notFound();

  const wk = await olWork(doc.key);
  const norm = normalizeOpenLibrary(doc, wk);

  const cached = await cacheBookItem({
    openLibraryKey: doc.key,
    sourceId: norm.sourceId,
    title: norm.title,
    originalTitle: null,
    overview: norm.description,
    posterPath: norm.coverUrl,
    backdropPath: null,
    releaseDate: norm.firstPublishYear ? String(norm.firstPublishYear) : null,
    year: norm.firstPublishYear,
    rating: null,
    popularity: null,
    genres: norm.subjects,
    metadata: {
      authors: norm.authors,
      publishers: norm.publishers,
      isbn: norm.isbn,
      pageCount: norm.pageCount,
      coverId: norm.coverId,
      workKey: doc.key,
    },
  });

  const session = await auth();
  let inWatchlist = false;
  let progress:
    | {
        status: string;
        currentPage: number | null;
        rating: number | null;
        startedAt: Date | null;
        finishedAt: Date | null;
      }
    | null = null;

  if (session?.user?.id) {
    const [inDefault, prog] = await Promise.all([
      isInDefaultList({ userId: session.user.id, kind: "book", mediaItemId: cached.id }),
      prisma.bookProgress.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: cached.id } },
      }),
    ]);
    inWatchlist = inDefault;
    progress = prog
      ? {
          status: prog.status,
          currentPage: prog.currentPage,
          rating: prog.rating,
          startedAt: prog.startedAt,
          finishedAt: prog.finishedAt,
        }
      : null;
  }

  return (
    <article className="space-y-8">
      <div className="sticky top-2 z-10 -mx-1">
        <BackButton fallbackHref="/library?type=book" />
      </div>
      <div className="relative -mx-4 overflow-hidden sm:mx-0 sm:rounded-lg">
        <div className="relative grid gap-6 p-4 sm:p-6 md:grid-cols-[200px_1fr] md:gap-8 md:p-10">
          <div className="poster-aspect relative mx-auto w-40 overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/10 poster-shadow sm:mx-0 sm:w-48 md:w-full">
            {norm.coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={norm.coverUrl}
                alt={norm.title}
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("kind")} · {norm.firstPublishYear ?? "—"}
              {norm.pageCount ? ` · ${norm.pageCount} ${t("pages")}` : ""}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">
              {norm.title}
            </h1>
            {norm.authors.length > 0 && (
              <p className="mt-2 text-base italic text-muted-foreground">
                {norm.authors.join(", ")}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {norm.isbn && <span>ISBN: {norm.isbn}</span>}
              {norm.publishers.length > 0 && <span>{norm.publishers[0]}</span>}
              {norm.subjects.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {norm.subjects.slice(0, 4).map((s) => (
                    <span key={s} className="rounded-full bg-muted px-2 py-0.5 text-xs">
                      {s}
                    </span>
                  ))}
                </span>
              )}
            </div>

            {session?.user ? (
              <div className="mt-6">
                <BookActions
                  sourceId={sourceId}
                  inWatchlist={inWatchlist}
                  watched={progress?.status === "finished"}
                  status={progress?.status ?? "want"}
                  currentPage={progress?.currentPage ?? null}
                  rating={progress?.rating ?? null}
                />
              </div>
            ) : (
              <p className="mt-6 text-sm text-muted-foreground">
                <Link href="/sign-in" className="text-primary underline">
                  {tc("signIn")}
                </Link>{" "}
                {t("signInToTrack")}
              </p>
            )}
          </div>
        </div>
      </div>

      {norm.description && (
        <section>
          <h2 className="font-serif text-xl">{tc("overview")}</h2>
          <p className="mt-2 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
            {norm.description}
          </p>
        </section>
      )}

      {session?.user?.id && (
        <BookProgressPanel
          sourceId={sourceId}
          status={progress?.status ?? "want"}
          currentPage={progress?.currentPage ?? null}
          pageCount={norm.pageCount}
          startedAt={progress?.startedAt ?? null}
          finishedAt={progress?.finishedAt ?? null}
        />
      )}
    </article>
  );
}
