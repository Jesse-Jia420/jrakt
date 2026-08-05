import Link from "next/link";
import { ArrowLeft, Copy } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { WebhookSecretManager } from "./webhook-secret-manager";
import { CopyButton } from "./copy-button";

export const dynamic = "force-dynamic";

const SERVICES = [
  {
    id: "plex" as const,
    instructionsKey: "instructionsPlex" as const,
    header: "X-Plex-Signature",
  },
  {
    id: "jellyfin" as const,
    instructionsKey: "instructionsJellyfin" as const,
    header: "X-Emby-Token",
  },
  {
    id: "emby" as const,
    instructionsKey: "instructionsEmby" as const,
    header: "X-Emby-Token",
  },
];

export default async function WebhooksPage() {
  const session = await auth();
  const t = await getTranslations("webhooks");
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

  const secrets = await prisma.webhookSecret.findMany({
    where: { userId: session.user.id },
  });
  const secretMap = new Map(secrets.map((s) => [s.service, s]));

  const headersList = await import("next/headers").then((m) => m.headers());
  const host = headersList.get("x-forwarded-host") ?? headersList.get("host") ?? "localhost:3000";
  const proto = headersList.get("x-forwarded-proto") ?? "http";
  const base = `${proto}://${host}`;
  const userId = session.user.id;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <Link
          href="/settings"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t("backToSettings")}
        </Link>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        {SERVICES.map((svc) => {
          const url = `${base}/api/webhooks/${svc.id}?userId=${encodeURIComponent(userId)}`;
          const existing = secretMap.get(svc.id) ?? null;
          return (
            <section
              key={svc.id}
              className="space-y-4 rounded-lg border border-border bg-card p-5"
            >
              <div className="flex items-baseline justify-between">
                <h2 className="font-serif text-xl">{t(svc.id)}</h2>
                <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-xs">
                  {svc.header}
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("webhookUrl")}
                </p>
                <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2">
                  <code className="flex-1 truncate font-mono text-xs" title={url}>
                    {url}
                  </code>
                  <CopyButton text={url} label={t("copy")} copiedLabel={t("copied")} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{t(svc.instructionsKey)}</p>
              </div>

              <WebhookSecretManager
                service={svc.id}
                prefix={existing?.prefix ?? null}
              />

              <p className="text-xs text-muted-foreground">{t("secretHelp")}</p>
            </section>
          );
        })}
      </div>
    </div>
  );
}