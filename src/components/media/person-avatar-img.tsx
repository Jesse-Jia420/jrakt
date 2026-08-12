"use client";

import { useState } from "react";
import { tmdbImage } from "@/lib/utils";

/**
 * Person avatar that falls back to the TMDB CDN URL when a local
 * `/api/image/...` src 404s (stale localProfilePath / wiped image root).
 */
export function PersonAvatarImg({
  localSrc,
  profilePath,
  alt,
  className,
  size = "w185",
}: {
  localSrc: string | null;
  profilePath: string | null;
  alt: string;
  className?: string;
  size?: "w45" | "w92" | "w154" | "w185" | "h632";
}) {
  const remote = tmdbImage(profilePath, size);
  const initial = localSrc || remote;
  const [src, setSrc] = useState<string | null>(initial);
  const [failedRemote, setFailedRemote] = useState(false);

  if (!src || failedRemote) {
    return (
      <div
        className={
          className ??
          "flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-xs font-medium text-muted-foreground"
        }
        aria-hidden
      >
        {alt.slice(0, 1).toUpperCase()}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={className ?? "h-full w-full object-cover"}
      onError={() => {
        if (remote && src !== remote) {
          setSrc(remote);
          return;
        }
        setFailedRemote(true);
      }}
    />
  );
}
