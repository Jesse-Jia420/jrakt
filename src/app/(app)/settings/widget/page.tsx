import Link from "next/link";
import { ArrowLeft, Smartphone } from "lucide-react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getWidgetLatest } from "@/lib/widget";
import { WidgetSetup } from "./widget-setup";

export const dynamic = "force-dynamic";

export default async function WidgetSettingsPage() {
  const session = await auth();
  const t = await getTranslations("settingsWidget");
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

  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  const base = `${proto}://${host}`;
  const scriptableJsUrl = `${base}/scriptable/jrakt-widget.js`;

  const [tokens, latest] = await Promise.all([
    prisma.syncToken.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, prefix: true },
    }),
    getWidgetLatest(session.user.id),
  ]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("backToSettings")}
      </Link>

      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Smartphone className="h-6 w-6 text-muted-foreground" />
          <h1 className="font-serif text-4xl">{t("title")}</h1>
        </div>
        <p className="text-muted-foreground">{t("description")}</p>
      </header>

      <WidgetSetup
        baseUrl={base}
        tokens={tokens}
        scriptableJsUrl={scriptableJsUrl}
        initialPreview={{
          title: latest.title,
          kind: latest.kind,
          year: latest.year,
          posterUrl: latest.posterUrl,
          score: latest.score,
          watchedAt: latest.watchedAt,
          link: latest.link,
        }}
      />

      <section className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100/90">
        <h2 className="font-serif text-lg text-amber-200">{t("securityTitle")}</h2>
        <p className="mt-2">{t("securityBody")}</p>
      </section>
    </div>
  );
}
