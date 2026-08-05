import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { tmdbImage } from "@/lib/utils";
import { Plus, Lock, Globe, ListChecks, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DYNAMIC_LIST_LIMIT, evaluateDynamicList, parseQuery } from "@/lib/dynamic-lists";

export const dynamic = "force-dynamic";

export default async function ListsIndexPage() {
  const session = await auth();
  const t = await getTranslations("lists");
  const td = await getTranslations("dynamicLists");
  const tc = await getTranslations("common");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("signInDescription")}
        </p>
        <Link
          href="/sign-in"
          className="mt-6 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {tc("signIn")}
        </Link>
      </div>
    );
  }

  const [lists, dynamicLists] = await Promise.all([
    prisma.customList.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      include: {
        entries: {
          orderBy: { position: "asc" },
          take: 4,
          include: { mediaItem: true },
        },
        _count: { select: { entries: true } },
      },
    }),
    prisma.dynamicList.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const dynamicPreviews = await Promise.all(
    dynamicLists.map(async (dl) => {
      let count = 0;
      let posters: (string | null)[] = [];
      try {
        const query = parseQuery(dl.query);
        const results = await evaluateDynamicList(session.user!.id!, query, 120);
        count = results.length;
        posters = results.slice(0, 4).map((r) => r.posterPath);
      } catch {
        /* ignore bad query */
      }
      return { ...dl, count, posters };
    })
  );

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {lists.length === 0 && dynamicLists.length === 0
              ? t("firstCollection")
              : t(lists.length === 1 ? "listCount" : "listCountPlural", { count: lists.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/lists/dynamic/new" className="inline-flex items-center gap-2">
              <Filter className="h-4 w-4" /> {td("new")}
            </Link>
          </Button>
          <Button asChild>
            <Link href="/lists/new" className="inline-flex items-center gap-2">
              <Plus className="h-4 w-4" /> {t("newList")}
            </Link>
          </Button>
        </div>
      </header>

      {dynamicPreviews.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-serif text-2xl">{td("sectionTitle")}</h2>
            <p className="text-xs text-muted-foreground">
              {td("quota", { used: dynamicLists.length, limit: DYNAMIC_LIST_LIMIT })}
            </p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {dynamicPreviews.map((list) => (
              <li key={list.id}>
                <Link
                  href={`/lists/dynamic/${list.id}`}
                  className="group block h-full rounded-lg border border-border bg-card p-4 transition-colors hover:bg-card/70"
                >
                  <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
                    <Filter className="h-3.5 w-3.5" />
                    {td("badge")}
                  </div>
                  <h3 className="mt-2 truncate font-serif text-lg">{list.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {td("resultCount", { count: list.count })}
                  </p>
                  <div className="mt-3 flex gap-1">
                    {Array.from({ length: 4 }).map((_, i) => {
                      const img = list.posters[i] ? tmdbImage(list.posters[i], "w185") : null;
                      return (
                        <div key={i} className="relative h-14 w-10 overflow-hidden rounded bg-ink-800">
                          {img && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt="" className="h-full w-full object-cover" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lists.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <ListChecks className="mx-auto h-8 w-8 text-muted-foreground" />
          <h2 className="mt-3 font-serif text-xl">{t("noLists")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("groupFavorites")}
          </p>
          <Button asChild className="mt-4">
            <Link href="/lists/new">{t("createFirst")}</Link>
          </Button>
        </div>
      ) : (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">{t("manualSection")}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {lists.map((list) => (
              <li key={list.id}>
                <ListCard
                  id={list.id}
                  name={list.name}
                  description={list.description}
                  isPublic={list.isPublic}
                  itemCount={list._count.entries}
                  previewEntries={list.entries.map((e) => ({
                    posterPath: e.mediaItem.posterPath,
                    title: e.mediaItem.title,
                  }))}
                  t={t}
                  tc={tc}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ListCard({
  id,
  name,
  description,
  isPublic,
  itemCount,
  previewEntries,
  t,
  tc,
}: {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
  previewEntries: { posterPath: string | null; title: string }[];
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
}) {
  const cells = Array.from({ length: 4 }).map((_, i) => previewEntries[i] ?? null);

  return (
    <Link
      href={`/lists/${id}`}
      className="group block h-full rounded-lg border border-border bg-card p-4 transition-colors hover:bg-card/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="grid grid-cols-2 gap-1 overflow-hidden rounded-md">
        {cells.map((cell, idx) => {
          const img = cell ? tmdbImage(cell.posterPath, "w185") : null;
          return (
            <div
              key={idx}
              className="poster-aspect relative overflow-hidden bg-ink-800 ring-1 ring-white/5"
            >
              {img ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={img}
                  alt={cell?.title ?? ""}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
                  {t("empty")}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-serif text-lg" title={name}>
            {name}
          </h3>
          {description && (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground"
          title={isPublic ? t("publicShare") : t("privateLabel")}
        >
          {isPublic ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
          {isPublic ? t("publicLabel") : t("privateLabel")}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {t(itemCount === 1 ? "itemCount" : "itemCountPlural", { count: itemCount })} ·{" "}
        <span className="text-primary group-hover:underline">{tc("view")}</span>
      </p>
    </Link>
  );
}
