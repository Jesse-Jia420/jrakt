import Link from "next/link";
import { Film, ListChecks, BarChart3, Image as ImageIcon, History, Code2 } from "lucide-react";

const features = [
  {
    icon: Film,
    title: "Cinematic library",
    body: "From silent-era classics to upcoming releases. Browse, filter, and discover via TMDB's 1M+ catalogue.",
  },
  {
    icon: ListChecks,
    title: "Watchlists that scale",
    body: "Default watchlist plus custom lists — 'Weekend marathon', 'Date night', whatever you want.",
  },
  {
    icon: History,
    title: "Ratings & reviews",
    body: "1–10 scores, Markdown reviews with spoiler tags, a timeline of every film you've finished.",
  },
  {
    icon: BarChart3,
    title: "Stats & insights",
    body: "Annual heatmap, genre breakdown, decade distribution. A reflection of your taste.",
  },
  {
    icon: ImageIcon,
    title: "Poster wall",
    body: "A virtualized grid of everything you've seen, sortable by rating, year, or genre.",
  },
  {
    icon: Code2,
    title: "Sync API",
    body: "REST endpoints + personal access tokens. Hook up Plex, Kodi, or a scrobbler with curl.",
  },
];

export default function Home() {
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
            Sign in
          </Link>
          <Link
            href="/movies"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Open the app
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="container relative pb-24 pt-12 lg:pt-24">
        <div className="grid gap-12 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-7">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs uppercase tracking-widest text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              For people who keep a list
            </p>
            <h1 className="font-serif text-5xl leading-[1.05] tracking-tight md:text-7xl">
              A modern home for the movies <span className="italic text-primary">you've actually watched.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-muted-foreground">
              jrakt is a Letterboxd-flavored, Trakt-compatible tracker that lives in your browser.
              Watchlists, ratings, reviews, stats, a poster wall — and a sync API for the tools you already use.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/movies"
                className="rounded-md bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Browse the library
              </Link>
              <Link
                href="/docs/api"
                className="rounded-md border border-border bg-card px-5 py-3 text-sm font-medium hover:bg-muted"
              >
                Read the API docs
              </Link>
            </div>
          </div>

          {/* Mock poster wall */}
          <div className="lg:col-span-5">
            <div className="grid grid-cols-4 gap-2">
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
          <h2 className="font-serif text-3xl md:text-4xl">Everything a tracker needs.</h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Built for habitual movie watchers — and the apps that keep track for them.
          </p>
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, body }) => (
              <div
                key={title}
                className="rounded-lg border border-border bg-card p-6 transition-colors hover:border-primary/30"
              >
                <Icon className="h-6 w-6 text-primary" />
                <h3 className="mt-4 font-serif text-xl">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-border py-10 text-center text-xs text-muted-foreground">
        MIT licensed · Built with Next.js, Prisma, TMDB · <Link href="/movies" className="underline">Get started</Link>
      </footer>
    </main>
  );
}