import Link from "next/link";
import { ArrowLeft, LockKeyhole, ShieldAlert, Link2 } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { DeleteAccountForm } from "./delete-form";
import { ChangePasswordForm } from "../change-password-form";
import { LinkedAccountsForm } from "../linked-accounts-form";

export const dynamic = "force-dynamic";

export default async function SettingsAccountPage() {
  const session = await auth();
  const t = await getTranslations("settingsAccount");
  const ts = await getTranslations("settings");
  const tAuth = await getTranslations("auth");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{ts("signIn")}</h1>
      </div>
    );
  }

  const [user, accounts] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { email: true, name: true, passwordHash: true },
    }),
    prisma.account.findMany({
      where: { userId: session.user.id },
      select: { provider: true, providerAccountId: true },
    }),
  ]);
  const hasPassword = Boolean(user?.passwordHash);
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
    <div className="mx-auto max-w-2xl space-y-8">
      <Link
        href="/me"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("back")}
      </Link>

      <header>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
      </header>

      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{tAuth("linkedAccounts")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          {tAuth("signedInAs", { name: user?.email ?? "" })}
        </p>
        <LinkedAccountsForm
          accounts={accounts}
          hasPassword={hasPassword}
          providers={providers}
        />
      </section>

      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <LockKeyhole className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{tAuth("changePassword")}</h2>
        </div>
        <ChangePasswordForm hasExistingPassword={hasPassword} />
      </section>

      <section className="space-y-4 rounded-lg border border-danger/40 bg-card p-6">
        <div className="flex items-center gap-2 text-danger">
          <ShieldAlert className="h-4 w-4" />
          <h2 className="font-serif text-2xl text-foreground">{t("dangerTitle")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t("dangerBody")}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>{t("bulletHistory")}</li>
          <li>{t("bulletLists")}</li>
          <li>{t("bulletTokens")}</li>
        </ul>
        <DeleteAccountForm email={user?.email ?? session.user.email ?? null} />
      </section>
    </div>
  );
}
