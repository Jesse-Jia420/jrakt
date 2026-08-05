"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

export function AnimeSearch({ initialQuery = "" }: { initialQuery?: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const [q, setQ] = useState(initialQuery || search.get("q") || "");
  const [, start] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = q.trim();
    start(() => {
      const params = new URLSearchParams();
      if (trimmed) params.set("q", trimmed);
      router.push(`/anime${params.toString() ? `?${params.toString()}` : ""}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-xl gap-2">
      <div className="flex flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search anime by title…"
          className="w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
      <button
        type="submit"
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        Search
      </button>
    </form>
  );
}
