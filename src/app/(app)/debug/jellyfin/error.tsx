"use client";

/**
 * Error boundary for /debug/jellyfin.
 *
 * The debug page makes many parallel network calls to a user-controlled
 * Jellyfin server (often behind a proxy / tunnel). If anything in the render
 * tree throws — a malformed response, a missing optional field, a giant error
 * string — Next.js would normally show its default error UI which is opaque.
 * This boundary catches anything that escapes the page's `safe()` wrappers
 * and renders a clear "the page failed, here's what to do" message.
 */
import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, AlertTriangle } from "lucide-react";

export default function JellyfinDebugError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[debug/jellyfin] render error:", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/debug/jellyfin"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Jellyfin debug
      </Link>

      <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/5 px-4 py-2 text-xs font-medium uppercase tracking-wide text-yellow-300">
        Debug page — Temporary
      </div>

      <header>
        <h1 className="font-serif text-3xl">Jellyfin debug</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The debug page crashed while rendering. The page itself is fine —
          Jellyfin just returned data the page wasn't prepared for.
        </p>
      </header>

      <section className="space-y-3 rounded-lg border border-danger/40 bg-danger/5 p-5">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-none text-danger" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-danger">Render error</p>
            <p className="mt-1 text-sm text-foreground/90 break-words">
              {error.message || "Unknown error"}
            </p>
            {error.digest && (
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                digest: {error.digest}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:bg-card/80"
          >
            Try again
          </button>
          <Link
            href="/settings/jellyfin"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm hover:bg-card/80"
          >
            Open Jellyfin settings
          </Link>
        </div>
      </section>
    </div>
  );
}