import Link from "next/link";
import { auth } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { createList } from "../actions";
import { ListChecks, ArrowLeft } from "lucide-react";
import { resolveActiveType } from "@/lib/active-type";

export default async function NewListPage({
  searchParams,
}: {
  searchParams?: { type?: string };
}) {
  const session = await auth();
  const t = await getTranslations("lists");
  const tc = await getTranslations("common");
  // Falls back to the global jrakt:type cookie so the form preselects
  // the same media type the user was browsing on the parent /lists page.
  // The <select> doesn't have an "all" option — empty string == "any kind".
  const active = resolveActiveType(searchParams?.type);
  const initialMediaType = active === "all" ? "" : active;
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
        <Link
          href="/sign-in"
          className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
        {tc("signIn")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <Link
        href="/lists"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {tc("back")}
      </Link>

      <header className="space-y-1">
        <ListChecks className="h-7 w-7 text-primary" />
        <h1 className="font-serif text-3xl">{t("newList")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("newDescription")}
        </p>
        {initialMediaType && (
          <p className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs text-primary">
            {t("preselectedHint", {
              kind: tc(`kind.${initialMediaType}` as "kind.movie"),
            })}
          </p>
        )}
      </header>

      <form action={createList} className="space-y-5 rounded-lg border border-border bg-card p-6">
        <div className="space-y-2">
          <label htmlFor="name" className="block text-sm font-medium">
            {t("name")} <span className="text-danger">*</span>
          </label>
          <Input
            id="name"
            name="name"
            required
            maxLength={80}
            placeholder={t("namePlaceholder")}
            autoFocus
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="description" className="block text-sm font-medium">
            {t("description")}
          </label>
          <Textarea
            id="description"
            name="description"
            placeholder={t("descriptionPlaceholder")}
            rows={3}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="mediaType" className="block text-sm font-medium">
            {t("mediaTypeLabel")}
          </label>
          <select
            id="mediaType"
            name="mediaType"
            defaultValue={initialMediaType}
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

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="isPublic"
            className="mt-1 h-4 w-4 rounded border-border bg-card accent-primary"
          />
          <span className="space-y-0.5">
            <span className="block text-sm font-medium">{t("publicToggle")}</span>
            <span className="block text-xs text-muted-foreground">
              {t("publicHelp")}
            </span>
          </span>
        </label>

        <div className="flex items-center justify-end gap-2">
          <Button asChild variant="ghost" type="button">
            <Link href="/lists">{tc("cancel")}</Link>
          </Button>
          <Button type="submit">{t("createButton")}</Button>
        </div>
      </form>
    </div>
  );
}
