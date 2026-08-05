"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { searchAction, type SearchResult } from "@/app/(app)/search/actions";
import { tmdbImage } from "@/lib/utils";
import Image from "next/image";

export function SearchBar() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [, start] = useTransition();

  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      start(async () => {
        const r = await searchAction(q);
        setResults(r);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="relative w-72 max-w-full">
      <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5">
        <Search className="h-3.5 w-3.5 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Search movies & TV…"
          className="w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[60vh] overflow-auto rounded-md border border-border bg-card shadow-lg">
          {results.map((r) => {
            const href = r.mediaType === "tv" ? `/shows/${r.tmdbId}` : `/movies/${r.tmdbId}`;
            const img = tmdbImage(r.posterPath, "w185");
            return (
              <Link
                key={`${r.mediaType}-${r.tmdbId}`}
                href={href}
                className="flex items-center gap-3 p-2 hover:bg-muted"
                onClick={() => setOpen(false)}
              >
                <div className="relative h-14 w-10 flex-none overflow-hidden rounded bg-ink-800">
                  {img && <Image src={img} alt={r.title} fill sizes="40px" className="object-cover" />}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {r.mediaType === "tv" ? "TV" : "Movie"} · {r.releaseDate?.slice(0, 4) ?? "—"}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}