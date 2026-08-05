import Link from "next/link";
import { Film, ListChecks, History, BarChart3, ImageIcon, Code2, Settings } from "lucide-react";
import { auth, signOut } from "@/lib/auth";
import { Providers } from "../providers";
import { SearchBar } from "@/components/search/search-bar";

const navItems = [
  { href: "/movies", label: "Movies", icon: Film },
  { href: "/shows", label: "TV", icon: Film },
  { href: "/watchlist", label: "Watchlist", icon: ListChecks },
  { href: "/history", label: "History", icon: History },
  { href: "/stats", label: "Stats", icon: BarChart3 },
  { href: "/poster-wall", label: "Poster Wall", icon: ImageIcon },
  { href: "/docs/api", label: "API", icon: Code2 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  return (
    <Providers>
      <div className="min-h-screen bg-background text-foreground">
        <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
          <div className="container flex h-14 items-center gap-6">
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
                  {label}
                </Link>
              ))}
            </nav>
            <div className="flex-1" />
            <SearchBar />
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
                  Sign out
                </button>
              </form>
            ) : (
              <Link
                href="/sign-in"
                className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
              >
                Sign in
              </Link>
            )}
          </div>
        </header>
        <main className="container py-6">{children}</main>
      </div>
    </Providers>
  );
}