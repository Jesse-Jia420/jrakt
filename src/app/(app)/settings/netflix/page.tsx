import Link from "next/link";
import { ArrowLeft, AlertTriangle, Tv } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { decrypt } from "@/lib/netflix/crypto";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { ConnectNetflixForm, ConnectedActions } from "./netflix-form";

export const dynamic = "force-dynamic";

function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

function statusMessageKey(status: string | null | undefined): string {
  switch (status) {
    case "auth_failed":
      return "netflixStatusAuthFailed";
    case "scrape_failed":
      return "netflixStatusScrapeFailed";
    case "ratelimited":
      return "netflixStatusRateLimited";
    case "partial":
      return "netflixStatusPartial";
    case "ok":
      return "netflixStatusOk";
    default:
      return "netflixStatusOk";
  }
}

function statusColorClass(status: string | null | undefined): string {
  switch (status) {
    case "ok":
      return "text-leaf";
    case "partial":
      return "text-amber-300";
    case "auth_failed":
    case "scrape_failed":
    case "ratelimited":
      return "text-danger";
    default:
      return "text-muted-foreground";
  }
}

export default async function NetflixSettingsPage() {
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

  const isEnabled = process.env.DEPLOYMENT_TARGET === "self-hosted";

  const conn = await prisma.netflixConnection.findUnique({
    where: { userId: session.user.id },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("backToSettings")}
      </Link>

      <header>
        <div className="flex items-center gap-2">
          <Tv className="h-5 w-5 text-muted-foreground" />
          <h1 className="font-serif text-4xl">{t("netflix")}</h1>
        </div>
        <p className="mt-1 text-muted-foreground">{t("netflixDescription")}</p>
      </header>

      {!isEnabled && (
        <section className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" />
            Disabled in this environment
          </div>
          <p className="text-xs">
            Set <code>DEPLOYMENT_TARGET=self-hosted</code> in your <code>.env</code> and restart the app to
            enable Netflix sync. This is a deliberate opt-in: this feature uses headless browser
            automation against Netflix.com and is not safe to run on shared/multi-tenant infrastructure.
          </p>
        </section>
      )}

      {isEnabled && !conn && (
        <section className="space-y-4 rounded-lg border border-border bg-card p-6">
          <ConnectNetflixForm />
        </section>
      )}

      {isEnabled && conn && (
        <section className="space-y-4 rounded-lg border border-border bg-card p-6">
          <div className="grid gap-1 text-sm">
            <div>
              <span className="text-muted-foreground">
                {t("netflixConnected", {
                  email: (() => {
                    try {
                      return maskEmail(decrypt(conn.encryptedEmail));
                    } catch {
                      return "***";
                    }
                  })(),
                })}
              </span>
            </div>
            <div className="text-muted-foreground">
              {t("netflixProfileName")}: <span className="text-foreground">{conn.profileName}</span>
            </div>
            {conn.lastSyncedAt && (
              <div className="text-muted-foreground">
                {t("netflixLastSync", {
                  time: conn.lastSyncedAt.toLocaleString(dateLocale(locale)),
                })}
              </div>
            )}
            {conn.lastSyncStatus && (
              <div className={statusColorClass(conn.lastSyncStatus)}>
                {t(statusMessageKey(conn.lastSyncStatus) as "netflixStatusOk")}
              </div>
            )}
            {conn.lastSyncMessage && (
              <div className="text-xs text-muted-foreground">{conn.lastSyncMessage}</div>
            )}
            {conn.lastSyncItemsAdded > 0 && (
              <div className="text-xs text-muted-foreground">
                {t("netflixItemsAdded", { count: conn.lastSyncItemsAdded })}
              </div>
            )}
          </div>
          <ConnectedActions />
        </section>
      )}
    </div>
  );
}
