import Link from "next/link";
import { redirect } from "next/navigation";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Film, ListChecks, BarChart3, Image as ImageIcon, History, Code2 } from "lucide-react";
import { resolveActiveType } from "@/lib/active-type";

const features: { icon: typeof Film; titleKey: string; bodyKey: string }[] = [
  { icon: Film, titleKey: "featureCinematic", bodyKey: "featureCinematicBody" },
  { icon: ListChecks, titleKey: "featureWatchlists", bodyKey: "featureWatchlistsBody" },
  { icon: History, titleKey: "featureRatings", bodyKey: "featureRatingsBody" },
  { icon: BarChart3, titleKey: "featureStats", bodyKey: "featureStatsBody" },
  { icon: ImageIcon, titleKey: "featureWall", bodyKey: "featureWallBody" },
  { icon: Code2, titleKey: "featureApi", bodyKey: "featureApiBody" },
];

const ALLOWED_DEFAULTS = new Set(["movie", "tv", "anime", "manga", "book", "game"]);

export default async function Home() {
  // Authenticated users land directly on the Home dashboard after sign-in.
  // The tab they see follows the existing type-inheritance rules:
  //   URL ?type= → jrakt:type cookie → User.defaultMediaType → "movie".
  // `resolveActiveType(undefined)` already returns the cookie-or-"all" value;
  // if neither is set we fall back to the user's stored preference, then "movie".
  const session = await auth();
  if (session?.user?.id) {
    const inherited = resolveActiveType(undefined); // cookie → "all"
    let tab: string;
    if (inherited !== "all") {
      tab = inherited;
    } else {
      const pref = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { defaultMediaType: true },
      });
      tab = ALLOWED_DEFAULTS.has(pref?.defaultMediaType ?? "")
        ? (pref!.defaultMediaType as string)
        : "movie";
    }
    const qs = tab === "all" ? "" : `?type=${tab}`;
    redirect(`/home${qs}`);
  }

  const t = await getTranslations("home");
  const tc = await getTranslations("common");
  const tn = await getTranslations("nav");
  return (
    <main className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <header className="container flex items-center justify-between py-6">
        <Link href="/" className="font-serif text-2xl font-semibold tracking-tight">
          jrakt<span className="text-primary">.</span>
        </Link>
        <nav className="flex items-center gap-2">
          <Link
            href="/sign-in"
            className="rounded-md px-3 py-1.5 text-sm hover:bg-muted"
          >
            {tc("signIn")}
          </Link>
          <Link
            href="/movies"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {t("openApp")}
          </Link>
          <LanguageSwitcher />
        </nav>
      </header>

      {/* Hero */}
      <section className="container relative pb-24 pt-12 lg:pt-24">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-7">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs uppercase tracking-widest text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {t("badge")}
            </p>
            <h1 className="font-serif text-4xl leading-[1.05] tracking-tight sm:text-5xl md:text-7xl">
              {t("heroTitle")}
            </h1>
            <p className="mt-6 max-w-xl text-lg text-muted-foreground">
              {t("heroBody")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/movies"
                className="rounded-md bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                {t("browse")}
              </Link>
              <Link
                href="/docs/api"
                className="rounded-md border border-border bg-card px-5 py-3 text-sm font-medium hover:bg-muted"
              >
                {t("docs")}
              </Link>
            </div>
          </div>

          {/* Mock poster wall */}
          <div className="lg:col-span-5">
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2">
              {Array.from({ length: 16 }).map((_, i) => (
                <div
                  key={i}
                  className="poster-aspect rounded-sm bg-gradient-to-br from-ink-700 via-ink-800 to-ink-900 ring-1 ring-white/5 poster-shadow"
                  style={{
                    background: `linear-gradient(135deg, hsl(${(i * 27) % 360} 40% 18%), hsl(${(i * 27 + 40) % 360} 50% 8%))`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="border-t border-border bg-card/40">
        <div className="container py-20">
          <h2 className="font-serif text-3xl md:text-4xl">{t("featuresTitle")}</h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            {t("featuresBody")}
          </p>
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, titleKey, bodyKey }) => (
              <div
                key={titleKey}
                className="rounded-lg border border-border bg-card p-6 transition-colors hover:border-primary/30"
              >
                <Icon className="h-6 w-6 text-primary" />
                <h3 className="mt-4 font-serif text-xl">{t(titleKey)}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{t(bodyKey)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-border py-10 text-center text-xs text-muted-foreground">
        {t("footer")} <Link href="/movies" className="underline">{t("getStarted")}</Link>
      </footer>
    </main>
  );
}