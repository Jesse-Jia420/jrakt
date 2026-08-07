import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { SortableEntryList } from "@/components/lists/sortable-entry-list";
import { updateList, addListEntry } from "../../actions";

export const dynamic = "force-dynamic";

export default async function EditListPage({
  params,
}: {
  params: { id: string };
}) {
  const session = await auth();
  const t = await getTranslations("lists");
  const tc = await getTranslations("common");
  if (!session?.user?.id) notFound();

  const list = await prisma.customList.findUnique({
    where: { id: params.id },
    include: {
      entries: {
        orderBy: { position: "asc" },
        include: { mediaItem: true },
      },
    },
  });
  if (!list || list.userId !== session.user.id) notFound();

  return (
    <div className="space-y-8">
      <Link
        href={`/lists/${list.id}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("backToList")}
      </Link>

      <header>
        <h1 className="font-serif text-3xl">{t("editTitle")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("editDescription")}
        </p>
      </header>

      {/* Metadata */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-lg">{t("details")}</h2>
        <form action={updateList} className="space-y-4">
          <input type="hidden" name="listId" value={list.id} />
          <div className="space-y-2">
            <label htmlFor="name" className="block text-sm font-medium">
              {t("name")}
            </label>
            <Input
              id="name"
              name="name"
              required
              maxLength={80}
              defaultValue={list.name}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="description" className="block text-sm font-medium">
              {t("description")}
            </label>
            <Textarea
              id="description"
              name="description"
              defaultValue={list.description ?? ""}
              rows={3}
            />
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="isPublic"
              defaultChecked={list.isPublic}
              className="h-4 w-4 rounded border-border bg-card accent-primary"
            />
            <span className="text-sm">{t("publicToggle")}</span>
          </label>
          <div className="space-y-2">
            <label htmlFor="listMediaType" className="block text-sm font-medium">
              {t("mediaTypeLabel")}
            </label>
            <select
              id="listMediaType"
              name="mediaType"
              defaultValue={list.mediaType ?? ""}
              className="w-full rounded-md border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">{t("mediaTypeAny")}</option>
              <option value="movie">{tc("kind.movie")}</option>
              <option value="tv">{tc("kind.tv")}</option>
              <option value="anime">{tc("kind.anime")}</option>
              <option value="manga">{tc("kind.manga")}</option>
              <option value="book">{tc("kind.book")}</option>
              <option value="game">{tc("kind.game")}</option>
            </select>
            <p className="text-xs text-muted-foreground">{t("mediaTypeHelp")}</p>
          </div>
          <Button type="submit">{t("saveChanges")}</Button>
        </form>
      </section>

      {/* Add entry */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-lg">{t("addByTmdb")}</h2>
        <p className="text-xs text-muted-foreground">
          {t("addByTmdbDescription")}
        </p>
        <form action={addListEntry} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="listId" value={list.id} />
          <div className="space-y-1">
            <label htmlFor="tmdbId" className="block text-xs text-muted-foreground">
              {t("tmdbId")}
            </label>
            <Input
              id="tmdbId"
              name="tmdbId"
              required
              type="number"
              min={1}
              placeholder="550"
              className="w-32"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="mediaType" className="block text-xs text-muted-foreground">
              {t("type")}
            </label>
            <select
              id="mediaType"
              name="mediaType"
              defaultValue="movie"
              className="flex h-10 w-full rounded-md border border-border bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="movie">{tc("movie")}</option>
              <option value="tv">{tc("tv")}</option>
            </select>
          </div>
          <Button type="submit">{t("addButton")}</Button>
        </form>
      </section>

      {/* Entries */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-lg">
            {t("entries", { count: list.entries.length })}
          </h2>
        </div>

        {list.entries.length === 0 ? (
          <p className="rounded border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
            {t("addAbove")}
          </p>
        ) : (
          <SortableEntryList entries={list.entries} listId={list.id} />
        )}
      </section>
    </div>
  );
}
