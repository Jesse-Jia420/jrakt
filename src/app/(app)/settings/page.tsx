import Link from "next/link";
import {
  Database,
  Tv,
  Webhook,
  Plug,
  Bell,
  Radio,
  Film,
  Smartphone,
  KeyRound,
} from "lucide-react";
import { auth } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { ResendVerificationButton } from "./resend-verification-button";
import { prisma } from "@/lib/db";

export default async function SettingsPage() {
  const session = await auth();
  const t = await getTranslations("settings");
  const tAuth = await getTranslations("auth");
  const tW = await getTranslations("settingsWidget");
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { emailVerified: true, email: true },
  });
  const isVerified = Boolean(user?.emailVerified);

  const tWh = await getTranslations("webhooks");
  const tConn = await getTranslations("connections");
  const tNotif = await getTranslations("notifications");

  const hubGroups: Array<{
    title: string;
    cards: Array<{
      href: string;
      icon: typeof Database;
      label: string;
      body: string;
    }>;
  }> = [
    {
      title: t("groups.data"),
      cards: [
        {
          href: "/settings/data",
          icon: Database,
          label: t("dataLink"),
          body: t("dataLinkBody"),
        },
        {
          href: "/settings/connections",
          icon: Plug,
          label: tConn("title"),
          body: tConn("description"),
        },
      ],
    },
    {
      title: t("groups.sync"),
      cards: [
        {
          href: "/settings/tokens",
          icon: KeyRound,
          label: t("tokensTitle"),
          body: t("tokensLinkBody"),
        },
        {
          href: "/settings/radarr",
          icon: Film,
          label: t("radarr"),
          body: t("radarrBody"),
        },
        {
          href: "/settings/jellyfin",
          icon: Radio,
          label: t("jellyfin"),
          body: t("jellyfinDescription"),
        },
        {
          href: "/settings/netflix",
          icon: Tv,
          label: t("netflix"),
          body: t("netflixDescription"),
        },
        {
          href: "/settings/webhooks",
          icon: Webhook,
          label: tWh("title"),
          body: tWh("description"),
        },
      ],
    },
    {
      title: t("groups.extras"),
      cards: [
        {
          href: "/settings/notifications",
          icon: Bell,
          label: tNotif("title"),
          body: tNotif("description"),
        },
        {
          href: "/settings/widget",
          icon: Smartphone,
          label: tW("title"),
          body: tW("description"),
        },
      ],
    },
  ];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("description")}</p>
      </header>

      {hubGroups.map((group) => (
        <section key={group.title} className="space-y-3">
          <h2 className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
            {group.title}
          </h2>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            {group.cards.map(({ href, icon: Icon, label, body }) => (
              <Link
                key={href}
                href={href}
                className="flex min-w-0 items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/40"
              >
                <Icon className="mt-0.5 h-4 w-4 flex-none text-muted-foreground" />
                <div className="min-w-0">
                  <h3 className="font-medium">{label}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}

      {!isVerified && (
        <section className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-medium text-foreground">{tAuth("emailNotVerified")}</p>
          {user?.email && (
            <p className="mt-1 text-muted-foreground">{user.email}</p>
          )}
          <div className="mt-3">
            <ResendVerificationButton />
          </div>
        </section>
      )}
    </div>
  );
}
