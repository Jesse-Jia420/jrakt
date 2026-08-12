import Link from "next/link";
import { headers } from "next/headers";
import { Home, Sparkles, Star, User } from "lucide-react";
import { auth, signOut } from "@/lib/auth";
import { Providers } from "../providers";
import { GlobalSearchBar } from "@/components/search/global-search-bar";
import { BottomTabs } from "@/components/nav/bottom-tabs";
import { GlobalBackButton } from "@/components/nav/global-back-button";
import { MainShell } from "@/components/layout/main-shell";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { JellyfinStatusPill } from "@/components/jellyfin/jellyfin-status-pill";
import { StickySubnavHost } from "@/components/nav/sticky-subnav";
import { getTranslations } from "next-intl/server";

const navItems = [
  { href: "/home", label: "home", icon: Home },
  { href: "/library", label: "discover", icon: Sparkles },
  { href: "/lists", label: "favorites", icon: Star },
  { href: "/me", label: "my", icon: User },
] as const;

const VALID_TYPES = new Set([
  "all",
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
]);

/**
 * Read `?type=` from the current URL. Server-side equivalent of
 * `useSearchParams()` — used here to forward the active media type on
 * the desktop nav links so the choice survives cross-hub navigation.
 */
async function readTypeFromReferer(): Promise<string> {
  // The desktop nav lives in the (app) layout; we don't get the per-page
  // pathname here directly. We can read the referer header from the
  // current request to find the source page's query string. If absent
  // or malformed, we just omit `?type=` — the server-side cookie
  // fallback in `resolveActiveType` will still apply, so the URL isn't
  // the only source of truth.
  try {
    const ref = headers().get("referer");
    if (!ref) return "";
    const url = new URL(ref);
    const t = url.searchParams.get("type") ?? "";
    return VALID_TYPES.has(t) && t !== "all" ? t : "";
  } catch {
    return "";
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const tNav = await getTranslations("nav");
  const tCommon = await getTranslations("common");
  const currentType = await readTypeFromReferer();
  const typeQuery = currentType ? `?type=${currentType}` : "";
  return (
    <Providers>
      <div className="min-h-screen bg-background text-foreground">
        {/*
          One sticky chrome for header + optional TypeTabs. TypeTabs portal
          into StickySubnavHost so they are not a second sticky element
          (that dual-sticky setup caused vertical jitter on scroll).
          Glass tokens match across the stack.
        */}
        <div className="sticky top-0 z-40 bg-background/90 backdrop-blur md:bg-background/85">
          {/* Desktop / tablet top bar — hidden on mobile */}
          <header className="hidden border-b border-border md:block">
            <div className="container flex h-14 items-center gap-4 lg:gap-6">
              <Link href="/" className="font-serif text-xl font-semibold tracking-tight">
                {tCommon("siteName")}
                <span className="text-primary">.</span>
              </Link>
              <nav className="flex items-center gap-1 overflow-x-auto scrollbar-thin">
                {navItems.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={`${href}${typeQuery}`}
                    className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tNav(label)}
                  </Link>
                ))}
              </nav>
              <div className="flex-1" />
              <JellyfinStatusPill />
              <LanguageSwitcher />
              {session?.user ? (
                <form
                  action={async () => {
                    "use server";
                    await signOut({ redirectTo: "/" });
                  }}
                >
                  <button
                    type="submit"
                    className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {tCommon("signOut")}
                  </button>
                </form>
              ) : (
                <Link
                  href="/sign-in"
                  className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
                >
                  {tCommon("signIn")}
                </Link>
              )}
            </div>
          </header>

          {/* Mobile top bar — logo + search icon only */}
          <header
            className="flex h-14 items-center gap-2 border-b border-border px-4 md:hidden"
            style={{ paddingTop: "env(safe-area-inset-top)" }}
          >
            <Link href="/" className="font-serif text-xl font-semibold tracking-tight">
              {tCommon("siteName")}
              <span className="text-primary">.</span>
            </Link>
            <div className="flex-1" />
            <JellyfinStatusPill />
            <LanguageSwitcher />
            {session?.user ? (
              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/" });
                }}
              >
                <button
                  type="submit"
                  aria-label={tCommon("signOut")}
                  className="min-h-[44px] min-w-[44px] rounded-md text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {tCommon("signOut")}
                </button>
              </form>
            ) : (
              <Link
                href="/sign-in"
                className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
              >
                {tCommon("signIn")}
              </Link>
            )}
          </header>

          <StickySubnavHost />
        </div>

        {/* Page content; dynamic pb to clear bottom tabs + floating search bar */}
        <MainShell>{children}</MainShell>

        <BottomTabs />
        <GlobalSearchBar />
        <GlobalBackButton />
      </div>
    </Providers>
  );
}
