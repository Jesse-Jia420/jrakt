import Link from "next/link";
import { ArrowLeft, AlertTriangle, Bug, Tv } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { ConnectJellyfinForm, JellyfinConnectedActions } from "./jellyfin-form";

export const dynamic = "force-dynamic";

function statusMessageKey(status: string | null | undefined): string {
  switch (status) {
    case "ok":
      return "jellyfinStatusOk";
    case "no_sessions":
      return "jellyfinStatusNoSessions";
    case "auth_failed":
      return "jellyfinStatusAuthFailed";
    case "not_found":
      return "jellyfinStatusNotFound";
    case "unreachable":
      return "jellyfinStatusUnreachable";
    case "partial":
      return "jellyfinStatusPartial";
    case "no_user":
      return "jellyfinStatusNoUser";
    case "not_deployed":
      return "jellyfinStatusNotDeployed";
    case "no_connection":
      return "jellyfinStatusNoConnection";
    default:
      return "jellyfinStatusOk";
  }
}

function statusColorClass(status: string | null | undefined): string {
  switch (status) {
    case "ok":
    case "no_sessions":
      return "text-leaf";
    case "partial":
      return "text-amber-300";
    case "auth_failed":
    case "not_found":
    case "unreachable":
    case "no_user":
      return "text-danger";
    default:
      return "text-muted-foreground";
  }
}

function maskKey(key: string): string {
  if (key.length <= 8) return "***";
  return key.slice(0, 4) + "…" + key.slice(-4);
}

export default async function JellyfinSettingsPage() {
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

  const conns = await prisma.jellyfinConnection.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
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
          <h1 className="font-serif text-4xl">{t("jellyfin")}</h1>
        </div>
        <p className="mt-1 text-muted-foreground">{t("jellyfinDescription")}</p>
        <div className="mt-3">
          <Link
            href="/debug/jellyfin"
            className="inline-flex items-center gap-1.5 rounded-md border border-yellow-500/40 bg-yellow-500/5 px-3 py-1.5 text-xs font-medium text-yellow-300 hover:bg-yellow-500/10"
          >
            <Bug className="h-3.5 w-3.5" />
            {t("jellyfinDebugButton")}
          </Link>
          <p className="mt-1 text-xs text-muted-foreground">{t("jellyfinDebugHelp")}</p>
        </div>
      </header>

      {!isEnabled && (
        <section className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" />
            {t("jellyfinDisabledTitle")}
          </div>
          <p className="text-xs">{t("jellyfinDisabledBody")}</p>
        </section>
      )}

      {isEnabled && conns.length === 0 && (
        <section className="space-y-4 rounded-lg border border-border bg-card p-6">
          <h2 className="font-serif text-2xl">{t("jellyfinAddTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("jellyfinAddBody")}</p>
          <ConnectJellyfinForm />
        </section>
      )}

      {isEnabled && conns.length > 0 && (
        <div className="space-y-4">
          {conns.map((conn) => (
            <section
              key={conn.id}
              className="space-y-3 rounded-lg border border-border bg-card p-5"
            >
              <div className="flex items-baseline justify-between">
                <h2 className="font-serif text-xl">{conn.serverUrl}</h2>
                <span className="rounded-full bg-leaf/20 px-2 py-0.5 text-xs text-leaf">
                  {t("jellyfinConnectedBadge")}
                </span>
              </div>
              <div className="grid gap-1 text-sm">
                <div className="text-muted-foreground">
                  {t("jellyfinApiKey")}: <code className="text-foreground">{maskKey(conn.apiKey)}</code>
                </div>
                {conn.username && (
                  <div className="text-muted-foreground">
                    {t("jellyfinUsername")}: <span className="text-foreground">{conn.username}</span>
                  </div>
                )}
                {conn.lastSyncedAt && (
                  <div className="text-muted-foreground">
                    {t("jellyfinLastSync", {
                      time: conn.lastSyncedAt.toLocaleString(dateLocale(locale)),
                    })}
                  </div>
                )}
                {conn.lastSyncStatus && (
                  <div className={statusColorClass(conn.lastSyncStatus)}>
                    {t(statusMessageKey(conn.lastSyncStatus) as "jellyfinStatusOk")}
                    {conn.lastSyncSessions > 0 || conn.lastSyncResumes > 0
                      ? ` (${conn.lastSyncSessions} sessions, ${conn.lastSyncResumes} resume)`
                      : ""}
                  </div>
                )}
                {conn.lastSyncMessage && (
                  <div className="text-xs text-muted-foreground">{conn.lastSyncMessage}</div>
                )}
              </div>
              <JellyfinConnectedActions connectionId={conn.id} />
            </section>
          ))}

          <section className="space-y-4 rounded-lg border border-border bg-card p-6">
            <h3 className="font-serif text-lg">{t("jellyfinAddAnother")}</h3>
            <ConnectJellyfinForm />
          </section>
        </div>
      )}
    </div>
  );
}
