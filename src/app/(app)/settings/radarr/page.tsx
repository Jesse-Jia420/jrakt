import Link from "next/link";
import { ArrowLeft, Film } from "lucide-react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { RadarrSetup } from "./radarr-setup";
import { SyncTokenStorage } from "../sync-token-storage";

export const dynamic = "force-dynamic";

export default async function RadarrSettingsPage() {
  const session = await auth();
  const t = await getTranslations("settingsRadarr");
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

  // Pick the base URL the same way the webhooks page does — x-forwarded
  // first, then host header, then a sane localhost fallback.
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  const base = `${proto}://${host}`;

  const [lists, tokens] = await Promise.all([
    prisma.customList.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        description: true,
        isPublic: true,
        _count: { select: { entries: true } },
      },
    }),
    prisma.syncToken.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, prefix: true },
    }),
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
          <Film className="h-6 w-6 text-muted-foreground" />
          <h1 className="font-serif text-4xl">{t("title")}</h1>
        </div>
        <p className="text-muted-foreground">{t("description")}</p>
      </header>

      {lists.length === 0 ? (
        <section className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center">
          <p className="text-sm text-muted-foreground">{t("noLists")}</p>
          <Link
            href="/lists"
            className="mt-3 inline-block text-sm text-primary underline"
          >
            {t("createList")}
          </Link>
        </section>
      ) : (
        <RadarrSetup
          baseUrl={base}
          lists={lists.map((l) => ({
            id: l.id,
            name: l.name,
            description: l.description,
            isPublic: l.isPublic,
            itemCount: l._count.entries,
          }))}
          tokens={tokens}
        />
      )}

      <section className="rounded-lg border border-border bg-card p-5">
        <SyncTokenStorage knownTokens={tokens} />
      </section>

      <section className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
        <h2 className="font-serif text-xl text-foreground">{t("howItWorksTitle")}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          <li>{t("howStep1")}</li>
          <li>{t("howStep2")}</li>
          <li>{t("howStep3")}</li>
        </ol>
      </section>
    </div>
  );
}
