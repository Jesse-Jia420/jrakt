"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/**
 * Bottom-anchored search launcher.
 *
 * Click the bar (or hit Enter while the input is focused) to open the
 * dedicated `/search?q=…` page. All the search experience — type tabs,
 * grouped results, top search default — lives there; this component is
 * just an entry point.
 *
 * Hidden on `/search` itself so the dedicated page owns the focus surface.
 * Hidden on `/me` like before — that's a personal hub, no global chrome.
 */
export function GlobalSearchBar() {
  const t = useTranslations("search");
  const pathname = usePathname();
  const router = useRouter();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [q, setQ] = React.useState("");

  const onSearchPage = pathname === "/search" || pathname?.startsWith("/search/");
  const hidden = onSearchPage || pathname === "/me" || pathname?.startsWith("/me/");

  // Cmd/Ctrl + K anywhere on the app: jump to /search, focusing the input
  // on the page once it mounts.
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        router.push(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : "/search");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // router is a stable ref from next/navigation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  if (hidden) return null;

  const open = (search: string) => {
    const trimmed = search.trim();
    router.push(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : "/search");
  };

  return (
    <div
      className={cn(
        "fixed z-40 transition-all duration-200 ease-in-out",
        // Mobile: anchored above bottom-tabs (which is ~56-72px tall + safe area).
        // Desktop: floating bottom-right.
        "left-2 right-2 bottom-[calc(env(safe-area-inset-bottom)+72px)] md:left-auto md:right-4 md:bottom-4 md:w-[28rem]"
      )}
      style={{ transformOrigin: "bottom right" }}
    >
      <div className="rounded-2xl border border-border/60 bg-card/80 backdrop-blur-xl shadow-lg">
        <div className="flex items-center gap-2 px-3 py-2">
          <Search className="h-4 w-4 flex-none text-muted-foreground" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                open(q);
              }
            }}
            onClick={() => open(q)}
            placeholder={t("placeholder")}
            aria-label={t("placeholder")}
            className="min-w-0 flex-1 cursor-pointer bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
          />
          <span className="ml-auto text-[10px] text-muted-foreground/60">⌘K</span>
        </div>
      </div>
    </div>
  );
}
