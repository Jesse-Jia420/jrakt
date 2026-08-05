"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";

export function BookSearch({
  initialQuery = "",
  initialIsbn = "",
}: {
  initialQuery?: string;
  initialIsbn?: string;
}) {
  const router = useRouter();
  const search = useSearchParams();
  const [q, setQ] = useState(initialQuery || search.get("q") || "");
  const [isbn, setIsbn] = useState(initialIsbn || search.get("isbn") || "");
  const [mode, setMode] = useState<"title" | "isbn">(
    initialIsbn ? "isbn" : "title"
  );
  const [, start] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (mode === "isbn") {
      const trimmed = isbn.trim();
      if (trimmed) params.set("isbn", trimmed);
    } else {
      const trimmed = q.trim();
      if (trimmed) params.set("q", trimmed);
    }
    start(() => {
      router.push(`/books${params.toString() ? `?${params.toString()}` : ""}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-xl flex-col gap-2">
      <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-xs">
        <button
          type="button"
          onClick={() => setMode("title")}
          className={
            "rounded px-3 py-1 " +
            (mode === "title" ? "bg-primary text-primary-foreground" : "text-muted-foreground")
          }
        >
          Title / Author
        </button>
        <button
          type="button"
          onClick={() => setMode("isbn")}
          className={
            "rounded px-3 py-1 " +
            (mode === "isbn" ? "bg-primary text-primary-foreground" : "text-muted-foreground")
          }
        >
          ISBN
        </button>
      </div>
      {mode === "title" ? (
        <div className="flex gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search books by title or author…"
              className="w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Search
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={isbn}
              onChange={(e) => setIsbn(e.target.value)}
              placeholder="Enter ISBN-10 or ISBN-13…"
              className="w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Lookup
          </button>
        </div>
      )}
    </form>
  );
}
