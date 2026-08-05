import Link from "next/link";
import { auth } from "@/lib/auth";
import { getUnifiedFeed } from "@/lib/feed";
import { FeedRow } from "@/components/feed/feed-row";
import { getLocale, getTranslations } from "next-intl/server";
import { type Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

export default async function FeedPage() {
  const session = await auth();
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("feed");
  const tCommon = await getTranslations("common");
  const tFeedKind = await getTranslations("feed.kinds");

  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">{t("signIn")}</h1>
      </div>
    );
  }

  const items = await getUnifiedFeed(session.user.id, { limit: 100 });

  const tType = (key: string) => tCommon(`kind.${key}`);
  const tKind = (key: string) => tFeedKind(key);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-4xl">{t("title")}</h1>
          <p className="mt-1 text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Link
          href="/history"
          className="rounded-md border border-border bg-card px-3 py-2 text-sm hover:bg-muted"
        >
          {t("viewAll")} →
        </Link>
      </header>

      <section className="space-y-2">
        <h2 className="font-serif text-2xl">{t("recent")}</h2>
        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {t("empty")}
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <FeedRow
                key={item.id}
                item={item}
                locale={locale === "zh" ? "zh" : "en"}
                tKind={tKind}
                tType={tType}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}