import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { DYNAMIC_LIST_LIMIT } from "@/lib/dynamic-lists";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getTranslations } from "next-intl/server";
import { createDynamicList } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewDynamicListPage() {
  const session = await auth();
  const t = await getTranslations("dynamicLists");
  const tc = await getTranslations("common");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const [count, customLists] = await Promise.all([
    prisma.dynamicList.count({ where: { userId: session.user.id } }),
    prisma.customList.findMany({
      where: { userId: session.user.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const atLimit = count >= DYNAMIC_LIST_LIMIT;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/lists"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("back")}
      </Link>

      <header>
        <h1 className="font-serif text-4xl">{t("createTitle")}</h1>
        <p className="mt-1 text-muted-foreground">
          {t("createSubtitle", { limit: DYNAMIC_LIST_LIMIT, used: count })}
        </p>
      </header>

      {atLimit ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {t("limitReached", { limit: DYNAMIC_LIST_LIMIT })}
        </div>
      ) : (
        <form action={createDynamicList} className="space-y-5 rounded-lg border border-border bg-card p-6">
          <Field label={t("name")}>
            <Input name="name" required maxLength={80} placeholder={t("namePlaceholder")} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("mediaType")}>
              <Select name="mediaType" defaultValue="any">
                <option value="any">{t("any")}</option>
                <option value="movie">{tc("movie")}</option>
                <option value="tv">{tc("tv")}</option>
              </Select>
            </Field>
            <Field label={t("watched")}>
              <Select name="watched" defaultValue="any">
                <option value="any">{t("any")}</option>
                <option value="watched">{t("watchedOnly")}</option>
                <option value="unwatched">{t("unwatchedOnly")}</option>
              </Select>
            </Field>
            <Field label={t("rated")}>
              <Select name="rated" defaultValue="any">
                <option value="any">{t("any")}</option>
                <option value="rated">{t("ratedOnly")}</option>
                <option value="unrated">{t("unratedOnly")}</option>
              </Select>
            </Field>
            <Field label={t("minUserRating")}>
              <Input name="minUserRating" type="number" min={1} max={10} placeholder="—" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("includeGenres")}>
              <Input name="includeGenres" placeholder={t("genresPlaceholder")} />
            </Field>
            <Field label={t("excludeGenres")}>
              <Input name="excludeGenres" placeholder={t("genresPlaceholder")} />
            </Field>
            <Field label={t("yearMin")}>
              <Input name="yearMin" type="number" min={1870} max={2100} placeholder="e.g. 1970" />
            </Field>
            <Field label={t("yearMax")}>
              <Input name="yearMax" type="number" min={1870} max={2100} placeholder="e.g. 1990" />
            </Field>
            <Field label={t("runtimeMin")}>
              <Input name="runtimeMin" type="number" min={0} max={600} placeholder="min" />
            </Field>
            <Field label={t("runtimeMax")}>
              <Input name="runtimeMax" type="number" min={0} max={600} placeholder="max" />
            </Field>
            <Field label={t("minTmdbRating")}>
              <Input name="minTmdbRating" type="number" min={0} max={10} step="0.1" placeholder="7" />
            </Field>
          </div>

          {customLists.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("inList")}>
                <Select name="inListId" defaultValue="">
                  <option value="">{t("any")}</option>
                  {customLists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("notInList")}>
                <Select name="notInListId" defaultValue="">
                  <option value="">{t("any")}</option>
                  {customLists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button asChild variant="outline">
              <Link href="/lists">{tc("cancel")}</Link>
            </Button>
            <Button type="submit">{t("create")}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Select({
  name,
  defaultValue,
  children,
}: {
  name: string;
  defaultValue?: string;
  children: React.ReactNode;
}) {
  return (
    <select
      name={name}
      defaultValue={defaultValue}
      className="flex h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
    >
      {children}
    </select>
  );
}
