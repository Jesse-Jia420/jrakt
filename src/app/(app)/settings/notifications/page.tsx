import Link from "next/link";
import { ArrowLeft, Trash2, Plus } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addChannel,
  removeChannel,
  toggleChannel,
  togglePreference,
} from "./actions";

export const dynamic = "force-dynamic";

const KINDS = ["calendar", "sync", "scrobble"] as const;
type Kind = (typeof KINDS)[number];

export default async function NotificationsPage() {
  const session = await auth();
  const t = await getTranslations("notifications");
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

  const [channels, prefs] = await Promise.all([
    prisma.notificationChannel.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.notificationPreference.findMany({ where: { userId: session.user.id } }),
  ]);
  const prefMap = new Map(prefs.map((p) => [p.kind, p.enabled]));

  return (
    <div className="space-y-8">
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

      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-2xl">{t("title")}</h2>
        {channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="space-y-2">
            {channels.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background p-3 text-sm"
              >
                <span className="font-medium">{c.label}</span>
                <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs">
                  {c.appriseUrl}
                </code>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs uppercase tracking-wide text-muted-foreground">
                  {c.kind}
                </span>
                <span className="ml-auto flex items-center gap-2">
                  <form action={toggleChannel}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="enabled" value={c.enabled ? "0" : "1"} />
                    <Button
                      type="submit"
                      size="sm"
                      variant={c.enabled ? "outline" : "default"}
                    >
                      {c.enabled ? "Disable" : "Enable"}
                    </Button>
                  </form>
                  <form action={removeChannel}>
                    <input type="hidden" name="id" value={c.id} />
                    <Button type="submit" size="sm" variant="ghost" className="text-danger">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        )}

        <form action={addChannel} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <Input
            name="appriseUrl"
            placeholder={t("appriseUrlPlaceholder")}
            required
          />
          <Input
            name="label"
            placeholder={t("labelPlaceholder")}
          />
          <select
            name="kind"
            className="h-10 rounded-md border border-border bg-card px-3 text-sm"
            defaultValue="calendar"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </select>
          <Button type="submit">
            <Plus className="h-4 w-4" />
            {t("addChannel")}
          </Button>
        </form>
      </section>

      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-2xl">{t("preferences")}</h2>
        <p className="text-sm text-muted-foreground">{t("prefHelp")}</p>
        <ul className="space-y-2">
          {KINDS.map((k) => {
            const enabled = prefMap.has(k) ? prefMap.get(k) : true;
            return (
              <li
                key={k}
                className="flex items-center gap-3 rounded-md border border-border bg-background p-3 text-sm"
              >
                <span className="font-medium">{t(`kinds.${k}`)}</span>
                <span className="text-xs text-muted-foreground">
                  {t(`prefs.${k}`)}
                </span>
                <span className="ml-auto">
                  <form action={togglePreference}>
                    <input type="hidden" name="kind" value={k} />
                    <input type="hidden" name="enabled" value={enabled ? "0" : "1"} />
                    <Button type="submit" size="sm" variant={enabled ? "outline" : "default"}>
                      {enabled ? "Disable" : "Enable"}
                    </Button>
                  </form>
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}