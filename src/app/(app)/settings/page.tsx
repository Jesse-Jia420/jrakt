import Link from "next/link";
import { Database, ShieldAlert, Tv } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { WATCH_COUNTRIES } from "@/lib/countries";
import { revokeSyncToken, updateWatchCountry } from "./actions";
import { TokenForm } from "./token-form";

export default async function SettingsPage() {
  const session = await auth();
  const t = await getTranslations("settings");
  const locale = (await getLocale()) as Locale;
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const [tokens, user] = await Promise.all([
    prisma.syncToken.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { watchCountry: true },
    }),
  ]);
  const tokenList = tokens.map((row) => ({
    ...row,
  }));
  const watchCountry = user?.watchCountry || "US";

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("description")}</p>
      </header>

      <section className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/settings/data"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Database className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">{t("dataLink")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("dataLinkBody")}</p>
          </div>
        </Link>
        <Link
          href="/settings/netflix"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Tv className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">{t("netflix")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("netflixDescription")}</p>
          </div>
        </Link>
        <Link
          href="/settings/account"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">{t("accountLink")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("accountLinkBody")}</p>
          </div>
        </Link>
      </section>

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

      <section className="rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-2xl">{t("tokensTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("tokensDescription")}
          Tokens are shown <em>only once</em> at creation time — copy and store safely.
        </p>

        <TokenForm />

        {tokens.length > 0 && (
          <ul className="mt-6 space-y-2">
            {tokenList.map((tok) => (
              <li
                key={tok.id}
                className="flex items-center justify-between rounded-md border border-border bg-background p-3"
              >
                <div>
                  <p className="font-medium">{tok.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {tok.prefix}… · scopes: {tok.scopes}
                    {tok.lastUsedAt && ` · last used ${tok.lastUsedAt.toLocaleString()}`}
                    {" · "}created {tok.createdAt.toLocaleDateString(dateLocale(locale))}
                  </p>
                </div>
                <form action={revokeSyncToken}>
                  <input type="hidden" name="id" value={tok.id} />
                  <Button type="submit" variant="destructive" size="sm">
                    {t("revoke")}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        <h2 className="font-serif text-2xl text-foreground">{t("quickStart")}</h2>
        <pre className="mt-3 overflow-auto rounded bg-background p-3 text-xs">
{`# Mark a movie as watched
curl -X POST https://your-host/api/sync/history \\
  -H "Authorization: Bearer jkt_..." \\
  -H "Content-Type: application/json" \\
  -d '{"items":[{"tmdbId":550,"mediaType":"movie","watchedAt":"2026-08-05T10:00:00Z"}]}'

# Scrobble a TV episode (auto-marks watched if progress >= 80)
SESSION=$(curl -s -X POST https://your-host/api/scrobble/start \\
  -H "Authorization: Bearer jkt_..." \\
  -H "Content-Type: application/json" \\
  -d '{"tmdbId":1396,"mediaType":"tv","seasonNumber":1,"episodeNumber":1,"progress":0}' \\
  | jq -r .id)
curl -s -X POST https://your-host/api/scrobble/stop \\
  -H "Authorization: Bearer jkt_..." \\
  -H "Content-Type: application/json" \\
  -d "{\\"id\\":\\"$SESSION\\",\\"progress\\":85}"`}
        </pre>
        <p className="mt-3">
          {t("fullReference")} <a className="text-primary underline" href="/docs/api">/docs/api</a>
        </p>
      </section>
    </div>
  );
}