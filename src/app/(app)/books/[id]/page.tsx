import { notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getOrFetchMediaItem } from "@/lib/cache/media-item-cache";
import { parseMediaItemExtras } from "@/lib/cache/media-item-extras";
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

  // Local-first read: prefer the cached MediaItem; only hit OpenLibrary on
  // miss. On a cache hit this skips BOTH the `olSearch` and `olWork`
  // upstream calls (the page's previous worst path). Book-specific
  // extras (authors, publishers, isbn, pageCount, coverId, workKey) live
  // in MediaItem.metadata.
  const { item: local } = await getOrFetchMediaItem("openlibrary", sourceId, "book");
  if (!local) notFound();
  const extras = parseMediaItemExtras(local);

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
      isInDefaultList({ userId: session.user.id, kind: "book", mediaItemId: local.id }),
      prisma.bookProgress.findUnique({
        where: { userId_mediaItemId: { userId: session.user.id, mediaItemId: local.id } },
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
            {local.posterPath && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={local.posterPath}
                alt={local.title}
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("kind")} · {local.year ?? "—"}
              {extras.pageCount ? ` · ${extras.pageCount} ${t("pages")}` : ""}
            </p>
            <h1 className="mt-2 font-serif text-3xl leading-tight sm:text-4xl md:text-5xl">
              {local.title}
            </h1>
            {extras.authors.length > 0 && (
              <p className="mt-2 text-base italic text-muted-foreground">
                {extras.authors.join(", ")}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {extras.isbn && <span>ISBN: {extras.isbn}</span>}
              {extras.publishers.length > 0 && <span>{extras.publishers[0]}</span>}
              {extras.genres.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {extras.genres.slice(0, 4).map((s) => (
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

      {local.overview && (
        <section>
          <h2 className="font-serif text-xl">{tc("overview")}</h2>
          <p className="mt-2 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
            {local.overview}
          </p>
        </section>
      )}

      {session?.user?.id && (
        <BookProgressPanel
          sourceId={sourceId}
          status={progress?.status ?? "want"}
          currentPage={progress?.currentPage ?? null}
          pageCount={extras.pageCount}
          startedAt={progress?.startedAt ?? null}
          finishedAt={progress?.finishedAt ?? null}
        />
      )}
    </article>
  );
}