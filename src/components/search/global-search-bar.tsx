"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X, Loader2, Film, Tv, Sparkles, BookOpen, BookText, Gamepad2, Music } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

type MediaKindGroup = "movie" | "tv" | "anime" | "manga" | "book" | "game" | "music";

interface SearchItem {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb" | "itunes";
  sourceId: string;
  title: string;
  year?: number | null;
  posterPath?: string | null;
  subtitle?: string | null;
  href: string;
}

interface SearchGroup {
  mediaType: MediaKindGroup;
  label: string;
  items: SearchItem[];
}

interface GlobalSearchResponse {
  query: string;
  groups: SearchGroup[];
  tookMs: number;
}

const KIND_ICONS: Record<MediaKindGroup, React.ComponentType<{ className?: string }>> = {
  movie: Film,
  tv: Tv,
  anime: Sparkles,
  manga: BookOpen,
  book: BookText,
  game: Gamepad2,
  music: Music,
};

const KIND_ORDER: ReadonlyArray<MediaKindGroup> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
  "music",
];

// Music items link out to external URLs; everything else navigates within the app.
// We render them in the dropdown but skip the "Show all music" pill since it has
// no in-app browse page yet.
const MUSIC_KINDS: ReadonlySet<MediaKindGroup> = new Set<MediaKindGroup>(["music"]);

export function GlobalSearchBar() {
  const t = useTranslations("search.global");
  const tCommon = useTranslations("common");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [expanded, setExpanded] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [data, setData] = React.useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const hasQuery = q.trim().length > 0;
  const dropdownOpen = expanded && hasQuery;

  // Hide entirely on `/me`.
  const hidden = pathname === "/me" || pathname?.startsWith("/me/");

  // Cmd/Ctrl + K focuses input when expanded.
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!expanded) setExpanded(true);
        queueMicrotask(() => inputRef.current?.focus());
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  // Debounced fetch.
  React.useEffect(() => {
    const trimmed = q.trim();
    if (!trimmed || !expanded) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search/global?q=${encodeURIComponent(trimmed)}&limit=4`,
          { credentials: "same-origin" }
        );
        if (!res.ok) {
          setData(null);
          return;
        }
        const json = (await res.json()) as GlobalSearchResponse;
        setData(json);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(handle);
      setLoading(false);
    };
  }, [q, expanded]);

  // While the dropdown is open, freeze the underlying page scroll so the
  // search overlay behaves like a modal — only the dropdown panel itself
  // scrolls. Uses the iOS-friendly `position: fixed; top: -scrollYpx` trick
  // so mobile Safari doesn't bounce-scroll the body.
  React.useEffect(() => {
    if (!dropdownOpen) return;
    const scrollY = window.scrollY;
    const prev = {
      position: document.body.style.position,
      top: document.body.style.top,
      left: document.body.style.left,
      right: document.body.style.right,
      overflow: document.body.style.overflow,
    };
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.position = prev.position;
      document.body.style.top = prev.top;
      document.body.style.left = prev.left;
      document.body.style.right = prev.right;
      document.body.style.overflow = prev.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [dropdownOpen]);

  const close = React.useCallback(() => {
    setExpanded(false);
    setQ("");
    setData(null);
    // If the user landed on a browse view via "Show all" (carrying `q` in
    // the URL), closing the search should drop `q` so the page re-renders
    // unfiltered. We rewrite the URL to the same path without `q` (and
    // without `isbn`, which is the books browse's counterpart).
    if (searchParams?.has("q") || searchParams?.has("isbn")) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("q");
      params.delete("isbn");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : (pathname ?? "/"), { scroll: false });
    }
  }, [pathname, router, searchParams]);

  const onItemClick = React.useCallback(() => {
    close();
  }, [close]);

  if (hidden) return null;

  const totalItems = data?.groups.reduce((acc, g) => acc + g.items.length, 0) ?? 0;

  return (
    <div
      className={cn(
        "fixed z-40 transition-all duration-200 ease-in-out",
        // Mobile: anchored above bottom-tabs (which is ~56-72px tall + safe area).
        // Desktop: floating bottom-right.
        "left-2 right-2 bottom-[calc(env(safe-area-inset-bottom)+72px)] md:left-auto md:right-4 md:bottom-4 md:w-[28rem]",
        expanded ? "opacity-100 scale-100" : "opacity-90 hover:opacity-100 scale-100"
      )}
      style={{ transformOrigin: "bottom right" }}
    >
      <div
        className={cn(
          "rounded-2xl border border-border/60 bg-card/80 backdrop-blur-xl shadow-lg",
          "overflow-hidden"
        )}
      >
        {/* Input row */}
        <div className="flex items-center gap-2 px-3 py-2">
          {expanded ? (
            <>
              <Search className="h-4 w-4 flex-none text-muted-foreground" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    close();
                  }
                }}
                placeholder={t("placeholder")}
                className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
                aria-label={t("placeholder")}
              />
              <button
                type="button"
                aria-label={t("close")}
                onClick={close}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              aria-label={t("placeholder")}
              onClick={() => {
                setExpanded(true);
                queueMicrotask(() => inputRef.current?.focus());
              }}
              className="flex w-full items-center gap-2 px-1 py-1 text-left"
            >
              <Search className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">{t("placeholder")}</span>
              <span className="ml-auto text-[10px] text-muted-foreground/60">⌘K</span>
            </button>
          )}
        </div>

        {/* Dropdown panel */}
        {dropdownOpen && (
          <div
            className={cn(
              "border-t border-border/60 bg-card/95 backdrop-blur-xl",
              "max-h-[60vh] overflow-y-auto md:max-h-[28rem]"
            )}
          >
            <DropdownContent
              query={q}
              loading={loading}
              data={data}
              totalItems={totalItems}
              onItemClick={onItemClick}
              t={t}
              tCommon={tCommon}
            />
          </div>
        )}
      </div>
    </div>
  );
}

interface DropdownContentProps {
  query: string;
  loading: boolean;
  data: GlobalSearchResponse | null;
  totalItems: number;
  onItemClick: () => void;
  t: ReturnType<typeof useTranslations<"search.global">>;
  tCommon: ReturnType<typeof useTranslations<"common">>;
}

function DropdownContent({
  query,
  loading,
  data,
  totalItems,
  onItemClick,
  t,
  tCommon,
}: DropdownContentProps) {
  if (loading && !data) {
    return (
      <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {tCommon("loading")}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="px-4 py-6 text-center text-sm text-muted-foreground">
        {t("error")}
      </div>
    );
  }

  if (totalItems === 0) {
    return (
      <div className="px-4 py-6 text-center text-sm text-muted-foreground">
        {t("empty", { q: query })}
      </div>
    );
  }

  return (
    <div className="py-1">
      {KIND_ORDER.map((kind) => {
        const group = data.groups.find((g) => g.mediaType === kind);
        if (!group || group.items.length === 0) return null;
        const Icon = KIND_ICONS[kind];
        const showAllHref = `/library?type=${kind}&q=${encodeURIComponent(query)}`;
        const isMusic = MUSIC_KINDS.has(kind);
        return (
          <div key={kind} className="border-b border-border/40 last:border-b-0">
            <div className="flex items-center justify-between px-3 pb-1 pt-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                <Icon className="h-3 w-3" />
                {t(`section.${kind}`)}
              </div>
              {!isMusic && (
                <Link
                  href={showAllHref}
                  onClick={onItemClick}
                  className="text-[11px] text-primary hover:underline"
                >
                  {t("showAll", { kind: t(`section.${kind}`) })}
                </Link>
              )}
            </div>
            <ul className="px-1 pb-1">
              {group.items.map((it) => {
                const isExternal = it.source === "itunes" || /^https?:\/\//.test(it.href);
                return (
                  <li key={`${it.source}-${it.sourceId}`}>
                    <Link
                      href={it.href}
                      onClick={onItemClick}
                      target={isExternal ? "_blank" : undefined}
                      rel={isExternal ? "noopener noreferrer" : undefined}
                      className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted"
                    >
                      <div className="relative h-[42px] w-[28px] flex-none overflow-hidden rounded bg-ink-800 ring-1 ring-white/5">
                        {it.posterPath ? (
                          <Image
                            src={it.posterPath}
                            alt={it.title}
                            fill
                            sizes="28px"
                            className="object-cover"
                            unoptimized
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center p-0.5 text-center text-[8px] text-muted-foreground">
                            {it.title.slice(0, 4)}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{it.title}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {[it.year, it.subtitle].filter(Boolean).join(" · ") || "—"}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}