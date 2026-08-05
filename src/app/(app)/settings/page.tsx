import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { revokeSyncToken } from "./actions";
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

  const tokens = await prisma.syncToken.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
  });
  const tokenList = tokens.map((row) => ({
    ...row,
  }));

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("description")}</p>
      </header>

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

# Rate it 9/10
curl -X POST https://your-host/api/sync/ratings \\
  -H "Authorization: Bearer jkt_..." \\
  -H "Content-Type: application/json" \\
  -d '{"items":[{"tmdbId":550,"mediaType":"movie","rating":9}]}'`}
        </pre>
        <p className="mt-3">
          {t("fullReference")} <a className="text-primary underline" href="/docs/api">/docs/api</a>
        </p>
      </section>
    </div>
  );
}