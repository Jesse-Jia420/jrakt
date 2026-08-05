import Link from "next/link";
import { Film, ListChecks, History, BarChart3, ImageIcon, Code2, Settings, ListPlus, Sparkles, Play, CalendarDays, Tv, Sparkle, BookOpen, BookText, Gamepad2, Activity } from "lucide-react";
import { auth, signOut } from "@/lib/auth";
import { Providers } from "../providers";
import { SearchBar } from "@/components/search/search-bar";
import { BottomTabs } from "@/components/nav/bottom-tabs";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { getTranslations } from "next-intl/server";

const navItems = [
  { href: "/movies", label: "movies", icon: Film },
  { href: "/shows", label: "tv", icon: Tv },
  { href: "/anime", label: "anime", icon: Sparkle },
  { href: "/manga", label: "manga", icon: BookOpen },
  { href: "/books", label: "books", icon: BookText },
  { href: "/games", label: "games", icon: Gamepad2 },
  { href: "/discover", label: "discover", icon: Sparkles },
  { href: "/up-next", label: "upNext", icon: Play },
  { href: "/calendar", label: "calendar", icon: CalendarDays },
  { href: "/feed", label: "feed", icon: Activity },
  { href: "/watchlist", label: "watchlist", icon: ListChecks },
  { href: "/lists", label: "lists", icon: ListPlus },
  { href: "/history", label: "history", icon: History },
  { href: "/stats", label: "stats", icon: BarChart3 },
  { href: "/poster-wall", label: "posterWall", icon: ImageIcon },
  { href: "/docs/api", label: "api", icon: Code2 },
  { href: "/settings", label: "settings", icon: Settings },
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const tNav = await getTranslations("nav");
  const tCommon = await getTranslations("common");
  return (
    <Providers>
      <div className="min-h-screen bg-background text-foreground">
        {/* Desktop / tablet top bar — hidden on mobile */}
        <header className="sticky top-0 z-40 hidden border-b border-border bg-background/85 backdrop-blur md:block">
          <div className="container flex h-14 items-center gap-4 lg:gap-6">
            <Link href="/" className="font-serif text-xl font-semibold tracking-tight">
              jrakt<span className="text-primary">.</span>
            </Link>
            <nav className="flex items-center gap-1 overflow-x-auto scrollbar-thin">
              {navItems.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tNav(label)}
                </Link>
              ))}
            </nav>
            <div className="flex-1" />
            <SearchBar />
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
          className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur md:hidden"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <Link href="/" className="font-serif text-xl font-semibold tracking-tight">
            jrakt<span className="text-primary">.</span>
          </Link>
          <div className="flex-1" />
          <SearchBar />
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

        {/* Page content; pb on mobile to clear bottom tab bar */}
        <main className="container py-6 pb-24 md:pb-6">{children}</main>

        <BottomTabs />
      </div>
    </Providers>
  );
}