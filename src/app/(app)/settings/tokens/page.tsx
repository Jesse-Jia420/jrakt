import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { revokeSyncToken } from "../actions";
import { TokenForm } from "../token-form";

export const dynamic = "force-dynamic";

export default async function SyncTokensSettingsPage() {
  const session = await auth();
  const t = await getTranslations("settings");
  const tc = await getTranslations("common");
  const locale = (await getLocale()) as Locale;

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

  const tokens = await prisma.syncToken.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("tokensBack")}
      </Link>

      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <KeyRound className="h-6 w-6 text-muted-foreground" />
          <h1 className="font-serif text-4xl">{t("tokensTitle")}</h1>
        </div>
        <p className="text-muted-foreground">
          {t("tokensDescription")} {t("tokensOnceHint")}
        </p>
      </header>

      <section className="rounded-lg border border-border bg-card p-6">
        <TokenForm />

        {tokens.length > 0 && (
          <ul className="mt-6 space-y-2">
            {tokens.map((tok) => (
              <li
                key={tok.id}
                className="flex items-center justify-between rounded-md border border-border bg-background p-3"
              >
                <div>
                  <p className="font-medium">{tok.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {tok.prefix}… · scopes: {tok.scopes}
                    {tok.lastUsedAt &&
                      ` · last used ${tok.lastUsedAt.toLocaleString(dateLocale(locale))}`}
                    {" · "}
                    created {tok.createdAt.toLocaleDateString(dateLocale(locale))}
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
          {t("fullReference")}{" "}
          <a className="text-primary underline" href="/docs/api">
            /docs/api
          </a>
        </p>
      </section>
    </div>
  );
}
