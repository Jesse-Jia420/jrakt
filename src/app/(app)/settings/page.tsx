import Link from "next/link";
import { Database, ShieldAlert, Tv, LockKeyhole, Link2, Webhook, Plug, Bell, Radio, Film, Settings2, Smartphone } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { WATCH_COUNTRIES } from "@/lib/countries";
import { revokeSyncToken, updateDefaultMediaType, updateWatchCountry } from "./actions";
import { TokenForm } from "./token-form";
import { SyncTokenStorage } from "./sync-token-storage";
import { LinkedAccountsForm } from "./linked-accounts-form";
import { ChangePasswordForm } from "./change-password-form";
import { ResendVerificationButton } from "./resend-verification-button";
import { DefaultListPerKindSection } from "./default-list-per-kind";
import { defaultListName } from "@/lib/default-lists";

const DEFAULT_MEDIA_TYPES = ["movie", "tv", "anime", "manga", "book", "game"] as const;

export default async function SettingsPage() {
  const session = await auth();
  const t = await getTranslations("settings");
  const tAuth = await getTranslations("auth");
  const tW = await getTranslations("settingsWidget");
  const tl = await getTranslations("library");
  const locale = (await getLocale()) as Locale;
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const [tokens, user, accounts, userLists] = await Promise.all([
    prisma.syncToken.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { watchCountry: true, passwordHash: true, emailVerified: true, email: true, defaultMediaType: true },
    }),
    prisma.account.findMany({
      where: { userId: session.user.id },
      select: { provider: true, providerAccountId: true },
    }),
    prisma.customList.findMany({
      where: { userId: session.user.id },
      select: { id: true, name: true, isDefault: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
  ]);
  const tokenList = tokens.map((row) => ({
    ...row,
  }));
  const watchCountry = user?.watchCountry || "US";
  const hasPassword = Boolean(user?.passwordHash);
  const isVerified = Boolean(user?.emailVerified);
  const defaultMediaType = (user?.defaultMediaType as (typeof DEFAULT_MEDIA_TYPES)[number]) || "movie";
  const providers = {
    github: Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET),
    google: Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET),
    oidc: Boolean(
      process.env.OIDC_ISSUER &&
        process.env.OIDC_CLIENT_ID &&
        process.env.OIDC_CLIENT_SECRET
    ),
    oidcName: process.env.OIDC_DISPLAY_NAME ?? "SSO",
  };

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("description")}</p>
      </header>

      <section className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          href="/settings/data"
          className="flex min-w-0 items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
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
          href="/settings/webhooks"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Webhook className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">Webhooks</h2>
            <p className="mt-1 text-sm text-muted-foreground">Plex / Jellyfin / Emby auto-scrobble.</p>
          </div>
        </Link>
        <Link
          href="/settings/jellyfin"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Radio className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">{t("jellyfin")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("jellyfinDescription")}</p>
          </div>
        </Link>
        <Link
          href="/settings/connections"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Plug className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">Connections</h2>
            <p className="mt-1 text-sm text-muted-foreground">Trakt / Simkl / MAL periodic sync.</p>
          </div>
        </Link>
        <Link
          href="/settings/notifications"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Bell className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">Notifications</h2>
            <p className="mt-1 text-sm text-muted-foreground">Apprise-powered push to Discord, Slack, email…</p>
          </div>
        </Link>
        <Link
          href="/settings/radarr"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Film className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">{t("radarr")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("radarrBody")}</p>
          </div>
        </Link>
        <Link
          href="/settings/widget"
          className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        >
          <Smartphone className="mt-0.5 h-4 w-4 text-muted-foreground" />
          <div>
            <h2 className="font-medium">{tW("title")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{tW("description")}</p>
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

      {!isVerified && (
        <section className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-medium text-foreground">{tAuth("emailNotVerified")}</p>
          {user?.email && (
            <p className="mt-1 text-muted-foreground">
              {user.email}
            </p>
          )}
          <div className="mt-3">
            <ResendVerificationButton />
          </div>
        </section>
      )}

      <section className="rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{tAuth("linkedAccounts")}</h2>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {tAuth("signedInAs", { name: user?.email ?? "" })}
        </p>
        <LinkedAccountsForm
          accounts={accounts}
          hasPassword={hasPassword}
          providers={providers}
        />
      </section>

      <section className="rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <LockKeyhole className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{tAuth("changePassword")}</h2>
        </div>
        <ChangePasswordForm hasExistingPassword={hasPassword} />
      </section>

      <section className="rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{t("preferencesTitle")}</h2>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t("preferencesBody")}</p>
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
        <p className="mt-2 text-xs text-muted-foreground">{t("defaultMediaTypeDescription")}</p>
      </section>

      <DefaultListPerKindSection
        options={DEFAULT_MEDIA_TYPES.map((kind) => {
          const systemDefaultName = defaultListName(kind);
          // The "current default" for a kind is the user-owned list marked
          // isDefault=true (either the system default that the migration
          // created, or a manually-picked custom list).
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

        <SyncTokenStorage
          knownTokens={tokens.map((t) => ({
            id: t.id,
            name: t.name,
            prefix: t.prefix,
          }))}
        />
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