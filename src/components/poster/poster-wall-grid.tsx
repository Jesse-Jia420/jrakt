"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { formatYear, tmdbImage } from "@/lib/utils";

export interface WallItem {
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  rating: number;
}

export function PosterWallGrid({ items }: { items: WallItem[] }) {
  const parentRef = useRef<HTMLDivElement>(null);
  // Responsive column count
  const colCount = 8; // tuned for desktop wall; CSS Grid will lay it out below anyway
  void colCount;

  const rowVirtualizer = useVirtualizer({
    count: Math.ceil(items.length / colCount),
    getScrollElement: () => parentRef.current,
    estimateSize: () => 260,
    overscan: 4,
  });

  if (!items.length) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
        Rate some films to populate your wall.
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      className="h-[calc(100vh-220px)] overflow-auto rounded-lg border border-border bg-card p-4 scrollbar-thin"
    >
      <div className="relative" style={{ height: rowVirtualizer.getTotalSize() }}>
        {rowVirtualizer.getVirtualItems().map((row) => {
          const start = row.index * colCount;
          const slice = items.slice(start, start + colCount);
          return (
            <div
              key={row.key}
              className="absolute left-0 top-0 grid w-full grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8"
              style={{ transform: `translateY(${row.start}px)` }}
            >
              {slice.map((it) => {
                const href =
                  it.mediaType === "tv" ? `/shows/${it.tmdbId}` : `/movies/${it.tmdbId}`;
                const img = tmdbImage(it.posterPath, "w342");
                return (
                  <Link
                    key={`${it.mediaType}-${it.tmdbId}`}
                    href={href}
                    className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow transition hover:scale-[1.02]"
                  >
                    {img ? (
                      <Image src={img} alt={it.title} fill sizes="200px" className="object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center p-2 text-center text-xs text-muted-foreground">
                        {it.title}
                      </div>
                    )}
                    <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-mono">
                      {it.rating}/10
                    </span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        {items.length} posters · {formatYear(items[0]?.releaseDate)}
      </p>
    </div>
  );
}