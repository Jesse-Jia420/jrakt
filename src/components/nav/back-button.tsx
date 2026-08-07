"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

interface BackButtonProps {
  /**
   * Where to go when clicked. If unset, we use the browser history
   * (`router.back()`) so users return to wherever they came from —
   * typically the library browse, search results, or a custom list.
   */
  href?: string;
  fallbackHref?: string;
  className?: string;
  label?: string;
}

/**
 * Sticky back button used at the top of detail pages (movies, shows,
 * anime, manga, books, games). Uses the browser history by default so
 * the user returns to the page they came from (search results,
 * library browse, custom list, etc.). If there's no history to pop,
 * it falls back to `fallbackHref` (defaults to `/library`).
 */
export function BackButton({
  href,
  fallbackHref = "/library",
  className,
  label,
}: BackButtonProps) {
  const router = useRouter();
  const onClick = (e: React.MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => {
    if (href) return; // anchor handles it
    e.preventDefault();
    // If there's a navigation entry to pop, use it; otherwise jump to
    // the fallback URL. `history.length` includes the current page so
    // > 1 means we have something to go back to.
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallbackHref);
    }
  };
  const klass = cn(
    "inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/80 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur transition-colors hover:bg-card hover:text-foreground",
    className
  );
  if (href) {
    return (
      <a href={href} className={klass}>
        <ArrowLeft className="h-3.5 w-3.5" />
        {label ?? <span>返回</span>}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={klass}>
      <ArrowLeft className="h-3.5 w-3.5" />
      {label ?? <span>返回</span>}
    </button>
  );
}