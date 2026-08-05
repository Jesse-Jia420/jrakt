import Link from "next/link";
import { ArrowLeft, RefreshCw, Unplug } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations, getLocale } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  connectTrakt,
  connectSimkl,
  connectMal,
  disconnectSource,
  syncNowAction,
} from "./actions";

export const dynamic = "force-dynamic";

const SOURCES = [
  { id: "trakt" as const, hasForm: "trakt" as const },
  { id: "simkl" as const, hasForm: "simkl" as const },
  { id: "mal" as const, hasForm: "mal" as const },
];

export default async function ConnectionsPage() {
  const session = await auth();
  const t = await getTranslations("connections");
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

  const conns = await prisma.externalSourceConnection.findMany({
    where: { userId: session.user.id },
  });
  const map = new Map(conns.map((c) => [c.source, c]));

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
        {SOURCES.map((src) => {
          const conn = map.get(src.id) ?? null;
          const isConnected = !!conn;
          const lastSyncedAt = conn?.lastSyncedAt ?? null;

          return (
            <section
              key={src.id}
              className="space-y-3 rounded-lg border border-border bg-card p-5"
            >
              <div className="flex items-baseline justify-between">
                <h2 className="font-serif text-xl">{t(src.id)}</h2>
                <span
                  className={
                    "rounded-full px-2 py-0.5 text-xs " +
                    (isConnected
                      ? "bg-leaf/20 text-leaf"
                      : "bg-muted text-muted-foreground")
                  }
                >
                  {isConnected ? t("connected") : t("notConnected")}
                </span>
              </div>

              {isConnected && (
                <p className="text-xs text-muted-foreground">
                  {lastSyncedAt
                    ? t("lastSynced", {
                        time: lastSyncedAt.toLocaleString(dateLocale(locale)),
                      })
                    : t("neverSynced")}
                </p>
              )}

              {src.id === "trakt" && (
                <form action={connectTrakt} className="space-y-2">
                  <p className="text-xs text-muted-foreground">{t("connectTraktBody")}</p>
                  <Input
                    name="token"
                    placeholder={t("accessTokenLabel")}
                    type="password"
                    autoComplete="off"
                  />
                  <Button type="submit" size="sm">
                    {t("connect")}
                  </Button>
                </form>
              )}

              {src.id === "simkl" && (
                <form action={connectSimkl} className="space-y-2">
                  <p className="text-xs text-muted-foreground">{t("simklNote")}</p>
                  <Input
                    name="code"
                    placeholder="OAuth code"
                    autoComplete="off"
                  />
                  <Button type="submit" size="sm">
                    {t("connect")}
                  </Button>
                </form>
              )}

              {src.id === "mal" && (
                <form action={connectMal} className="space-y-2">
                  <p className="text-xs text-muted-foreground">{t("malNote")}</p>
                  <Input
                    name="code"
                    placeholder="OAuth code"
                    autoComplete="off"
                  />
                  <Button type="submit" size="sm">
                    {t("connect")}
                  </Button>
                </form>
              )}

              {isConnected && (
                <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                  <form action={syncNowAction}>
                    <input type="hidden" name="source" value={src.id} />
                    <Button type="submit" size="sm" variant="outline">
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t("syncNow")}
                    </Button>
                  </form>
                  <form action={disconnectSource}>
                    <input type="hidden" name="source" value={src.id} />
                    <Button type="submit" size="sm" variant="ghost" className="text-danger">
                      <Unplug className="h-3.5 w-3.5" />
                      {t("disconnect")}
                    </Button>
                  </form>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}