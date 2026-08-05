import Link from "next/link";
import { ArrowLeft, Download, Upload } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { getLocale, getTranslations } from "next-intl/server";
import { dateLocale, type Locale } from "@/i18n/config";
import { ImportForm } from "./import-form";

export const dynamic = "force-dynamic";

export default async function SettingsDataPage() {
  const session = await auth();
  const t = await getTranslations("settingsData");
  const ts = await getTranslations("settings");
  const locale = (await getLocale()) as Locale;

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{ts("signIn")}</h1>
      </div>
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { lastExportAt: true },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <Link
        href="/settings"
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
          <Download className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{t("exportTitle")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t("exportBody")}</p>
        <p className="text-xs text-muted-foreground">
          {user?.lastExportAt
            ? t("lastExport", {
                date: user.lastExportAt.toLocaleString(dateLocale(locale)),
              })
            : t("neverExported")}
        </p>
        <Button asChild>
          <a href="/api/me/export.json">{t("exportButton")}</a>
        </Button>
      </section>

      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-muted-foreground" />
          <h2 className="font-serif text-2xl">{t("importTitle")}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t("importBody")}</p>
        <ImportForm />
      </section>
    </div>
  );
}
