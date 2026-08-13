import Link from "next/link";
import { ArrowLeft, Settings2 } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { WATCH_COUNTRIES } from "@/lib/countries";
import { updateDefaultMediaType, updateWatchCountry } from "../actions";
import { DefaultListPerKindSection } from "../default-list-per-kind";

export const dynamic = "force-dynamic";

const DEFAULT_MEDIA_TYPES = ["movie", "tv", "anime", "manga", "book", "game"] as const;

export default async function PreferencesSettingsPage() {
  const session = await auth();
  const t = await getTranslations("settings");
  const tl = await getTranslations("library");
  const tc = await getTranslations("common");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
        <Link
          href="/sign-in"
          className="mt-6 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {tc("signIn")}
        </Link>
      </div>
    );
  }

  const [user, userLists] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { watchCountry: true, defaultMediaType: true },
    }),
    prisma.customList.findMany({
      where: { userId: session.user.id },
      select: { id: true, name: true, isDefault: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
  ]);

  const watchCountry = user?.watchCountry || "US";
  const defaultMediaType =
    (user?.defaultMediaType as (typeof DEFAULT_MEDIA_TYPES)[number]) || "movie";

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <Link
        href="/me"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("preferencesBack")}
      </Link>

      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Settings2 className="h-6 w-6 text-muted-foreground" />
          <h1 className="font-serif text-4xl">{t("preferencesTitle")}</h1>
        </div>
        <p className="text-muted-foreground">{t("preferencesBody")}</p>
      </header>

      <section className="rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-2xl">{t("defaultMediaTypeTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("defaultMediaTypeDescription")}
        </p>
        <form action={updateDefaultMediaType} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">{t("defaultMediaTypeLabel")}</span>
            <select
              name="defaultMediaType"
              defaultValue={defaultMediaType}
              className="h-10 min-w-[220px] rounded-md border border-border bg-background px-3 text-sm"
            >
              {DEFAULT_MEDIA_TYPES.map((mt) => (
                <option key={mt} value={mt}>
                  {tl(mt)}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit">{t("saveDefaultMediaType")}</Button>
        </form>
      </section>

      <DefaultListPerKindSection
        options={DEFAULT_MEDIA_TYPES.map((kind) => {
          const currentDefault = userLists.find((l) => l.isDefault) ?? null;
          const candidates = userLists.map((l) => ({ id: l.id, name: l.name }));
          return {
            kind,
            currentListId: currentDefault?.id ?? null,
            candidates,
          };
        })}
      />

      <section className="rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-2xl">{t("watchCountryTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("watchCountryDescription")}</p>
        <form action={updateWatchCountry} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">{t("watchCountryLabel")}</span>
            <select
              name="watchCountry"
              defaultValue={watchCountry}
              className="h-10 min-w-[220px] rounded-md border border-border bg-background px-3 text-sm"
            >
              {WATCH_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.label}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit">{t("saveCountry")}</Button>
        </form>
      </section>
    </div>
  );
}
