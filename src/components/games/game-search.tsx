"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

export function GameSearch({ initialQuery = "" }: { initialQuery?: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const [q, setQ] = useState(initialQuery || search.get("q") || "");
  const [, start] = useTransition();
  return <form onSubmit={(event) => { event.preventDefault(); const value = q.trim(); start(() => router.push(`/games${value ? `?q=${encodeURIComponent(value)}` : ""}`)); }} className="flex w-full max-w-xl gap-2">
    <div className="flex flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 py-2"><Search className="h-4 w-4 text-muted-foreground" /><input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search games by title…" className="w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none" /></div>
    <button type="submit" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">Search</button>
  </form>;
}
