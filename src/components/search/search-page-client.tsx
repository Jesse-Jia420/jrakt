"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  X,
  Loader2,
  Film,
  Tv,
  Sparkles,
  BookOpen,
  BookText,
  Gamepad2,
  ChevronRight,
  User,
  Home,
  Star,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { TypeTabsBar, type TypeTabsActive } from "@/components/nav/type-tabs";
import { cn } from "@/lib/utils";
import type { MediaKind } from "@/lib/media";
import { searchModeStore } from "@/lib/stores/search-mode";
import { readActiveTypeClient } from "@/lib/active-type-client";

type SearchKind = MediaKind;
type ActiveType = TypeTabsActive;

interface SearchItem {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb" | "itunes";
  sourceId: string;
  title: string;
  year?: number | null;
  posterPath?: string | null;
  subtitle?: string | null;
  href: string;
  avatarPath?: string | null;
  detail?: string | null;
}

interface SearchGroup {
  mediaType: SearchKind | "person";
  label: string;
  items: SearchItem[];
}

interface SearchResponse {
  query: string;
  groups: SearchGroup[];
  tookMs: number;
}

const KIND_ICONS: Record<SearchKind, React.ComponentType<{ className?: string }>> = {
  movie: Film,
  tv: Tv,
  anime: Sparkles,
  manga: BookOpen,
  book: BookText,
  game: Gamepad2,
};

/** Per-group icon lookup that also covers the "person" group. */
function groupIcon(t: SearchKind | "person"): React.ComponentType<{ className?: string }> | null {
  if (t === "person") return User;
  return KIND_ICONS[t];
}

const KIND_ORDER: ReadonlyArray<SearchKind> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

const KIND_HREF: Record<SearchKind, (q: string) => string> = {
  movie: (q) => `/library?type=movie&q=${encodeURIComponent(q)}`,
  tv: (q) => `/library?type=tv&q=${encodeURIComponent(q)}`,
  anime: (q) => `/library?type=anime&q=${encodeURIComponent(q)}`,
  manga: (q) => `/library?type=manga&q=${encodeURIComponent(q)}`,
  book: (q) => `/library?type=book&q=${encodeURIComponent(q)}`,
  game: (q) => `/library?type=game&q=${encodeURIComponent(q)}`,
};

interface SearchPageClientProps {
  initialQ: string;
  initialType: ActiveType;
}

/**
 * Client-side search experience. Owns:
 *
 * - The visible input value (`q`)
 * - The selected type tab (`activeType`)
 * - Debounced fetch from `/api/search/top` (default) or
 *   `/api/search/global?q=…` (when `q` is non-empty)
 *
 * URL params are the source of truth for the *initial* state — when the
 * user changes a tab or types, we update the URL via `router.replace`
 * so the back/forward buttons work and the shareable URL reflects what
 * the user is looking at. The actual results fetch is keyed off the
 * committed URL params so debouncing doesn't fight navigation.
 */
export function SearchPageClient({ initialQ, initialType }: SearchPageClientProps) {
  const t = useTranslations("search");
  const tCommon = useTranslations("common");
  const tNav = useTranslations("nav");
  const router = useRouter();
  const searchParams = useSearchParams();

  // ---- Mirror URL → local state --------------------------------------------
  const urlQ = searchParams?.get("q")?.trim() ?? "";
  const urlType = parseType(searchParams?.get("type"));

  // The input field stays controlled by its own state so typing doesn't
  // trigger a re-render of the whole results region. We only sync it from
  // the URL on initial mount.
  const [q, setQ] = React.useState(urlQ || initialQ);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [activeType, setActiveType] = React.useState<ActiveType>(
    urlType !== "all" ? urlType : initialType
  );
  const [data, setData] = React.useState<SearchResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // ---- Sync activeType from URL when the user navigates (back/forward,
  //      external link with ?type=…) so the tab highlight stays correct.
  React.useEffect(() => {
    setActiveType(urlType !== "all" ? urlType : initialType);
  }, [urlType, initialType]);

  // Auto-focus the input on mount. Use queueMicrotask so it runs after the
  // browser has had a chance to paint the layout — autofocusing in the
  // initial render frame is a no-op in Safari.
  React.useEffect(() => {
    // Activate dock mode so the bottom-tabs hide, matching the global
    // search bar's active state on every other page. We DON'T overwrite
    // `previousTabHref` here — the floating global search bar already
    // captured the user's real previous tab via `setPreviousTab` based
    // on pathname, and the search page should respect that. Fall back
    // to "/home" only if no tab was captured (cold direct visit).
    const snap = searchModeStore.getSnapshot();
    if (!snap.isActive) {
      searchModeStore.activate(snap.previousTabHref || "/home");
    }
    queueMicrotask(() => inputRef.current?.focus());
    return () => {
      // Tear down: if the user navigates away (back/forward/link), the
      // bottom-tabs come back. onClose() also calls deactivate() — both
      // paths converge on the same store state.
      searchModeStore.deactivate();
    };
  }, []);

  // ---- Debounced fetch, keyed off the *trimmed* q and the active tab.
  //      We re-fetch on tab change too, because for "all" the response
  //      already contains every kind — but if the user picks a specific
  //      kind, the request gets a higher limit on that kind in the future.
  React.useEffect(() => {
    let cancelled = false;
    const trimmed = q.trim();
    setLoading(true);
    setError(null);
    const handle = setTimeout(async () => {
      try {
        const url = trimmed
          ? `/api/search/global?q=${encodeURIComponent(trimmed)}&limit=20`
          : `/api/search/top?limit=12`;
        const res = await fetch(url, { credentials: "same-origin" });
        if (cancelled) return;
        if (!res.ok) {
          setData(null);
          setError(res.status === 401 ? "unauthorized" : "search_failed");
          return;
        }
        const json = (await res.json()) as SearchResponse;
        if (cancelled) return;
        setData(json);
      } catch {
        if (!cancelled) {
          setData(null);
          setError("search_failed");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [q, activeType]);

  // ---- Debounced URL sync. We commit `?q=…&type=…` ~200ms after typing
  //      stops so back/forward buttons reflect the user's current view
  //      without thrashing the history on every keystroke.
  React.useEffect(() => {
    const handle = setTimeout(() => {
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      const trimmed = q.trim();
      if (trimmed) params.set("q", trimmed);
      else params.delete("q");
      if (activeType !== "all") params.set("type", activeType);
      else params.delete("type");
      const qs = params.toString();
      router.replace(qs ? `/search?${qs}` : "/search", { scroll: false });
    }, 200);
    return () => clearTimeout(handle);
    // intentionally omit `router` and `searchParams` from deps — they're
    // stable refs; re-running the effect on every keystroke defeats the
    // debounce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, activeType]);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Force-flush any pending debounced URL update so the Enter key
    // immediately navigates with the latest value.
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    const trimmed = q.trim();
    if (trimmed) params.set("q", trimmed);
    else params.delete("q");
    if (activeType !== "all") params.set("type", activeType);
    else params.delete("type");
    const qs = params.toString();
    router.replace(qs ? `/search?${qs}` : "/search", { scroll: false });
  };

  const onClose = () => {
    searchModeStore.deactivate();
    // Send the user back to the previous tab they were on before opening
    // search. Falls back to /home if no prior tab is recorded.
    const prev = searchModeStore.getSnapshot().previousTabHref || "/home";
    router.push(prev);
  };

  const onTypeChange = (next: ActiveType) => {
    setActiveType(next);
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (next !== "all") params.set("type", next);
    else params.delete("type");
    const qs = params.toString();
    router.replace(qs ? `/search?${qs}` : "/search", { scroll: false });
  };

  const trimmedQ = q.trim();
  const showAllGroups = activeType === "all";
  const visibleGroups = data?.groups.filter((g) => {
    if (g.mediaType === "person") return showAllGroups;
    return showAllGroups ? KIND_ORDER.includes(g.mediaType) : g.mediaType === activeType;
  }) ?? [];
  const totalItems = data?.groups.reduce((acc, g) => acc + g.items.length, 0) ?? 0;

  return (
    <div className="min-w-0 space-y-6 overflow-x-clip pb-32">
      <TypeTabsBar basePath="/search" active={activeType} onChange={onTypeChange} />

      {/* Results */}
      <div className="space-y-8">
        {error === "unauthorized" ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {t("signInRequired")}
          </div>
        ) : loading && !data ? (
          <div className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {tCommon("loading")}
          </div>
        ) : error ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
            {t("error")}
          </div>
        ) : !trimmedQ && totalItems === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {t("topEmpty")}
          </div>
        ) : trimmedQ && totalItems === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
            {t("empty", { q: trimmedQ })}
          </div>
        ) : (
          <ResultsBody
            groups={visibleGroups}
            query={trimmedQ}
            showAllGroups={showAllGroups}
          />
        )}
      </div>

      {/* Bottom-docked search bar. Same UI as the active global search bar,
          so the experience is consistent across every page. On /search the
          global bar hides itself, so we render this one inline. */}
      <SearchDock
        ref={inputRef}
        q={q}
        onQChange={setQ}
        onSubmit={onSubmit}
        onClose={onClose}
        onClear={() => setQ("")}
        t={t}
        tCommon={tCommon}
        tNav={tNav}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Bottom-docked search bar (used by /search page only)
// -----------------------------------------------------------------------------

interface SearchDockProps {
  q: string;
  onQChange: (next: string) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  onClear: () => void;
  t: ReturnType<typeof useTranslations>;
  tCommon: ReturnType<typeof useTranslations>;
  tNav: ReturnType<typeof useTranslations>;
}

const SearchDock = React.forwardRef<HTMLInputElement, SearchDockProps>(
  function SearchDock(
    { q, onQChange, onSubmit, onClose, onClear, t, tCommon, tNav },
    ref
  ) {
    // Pick the icon to show on the left flank. The active tab is
    // whatever was captured by the global search bar (or this page's
    // mount effect) — re-read from the store so dock mode and the
    // global bar stay in sync.
    const [previousTabHref, setPreviousTabHref] = React.useState(
      () => searchModeStore.getSnapshot().previousTabHref || "/home"
    );
    React.useEffect(() => {
      return searchModeStore.subscribe(() => {
        setPreviousTabHref(searchModeStore.getSnapshot().previousTabHref);
      });
    }, []);
    const flank = React.useMemo(() => dockFlank(previousTabHref), [previousTabHref]);

    return (
      <div
        className={cn(
          "fixed left-0 right-0 z-50 px-2 transition-all duration-300",
          "bottom-[env(safe-area-inset-bottom)] md:bottom-4",
          "md:left-1/2 md:right-auto md:w-[36rem] md:-translate-x-1/2 md:px-0"
        )}
      >
        <div
          className={cn(
            "flex items-center gap-2 rounded-2xl border border-border bg-card/95 px-3 py-2",
            "shadow-lg ring-1 ring-primary/10 backdrop-blur-xl"
          )}
        >
          <button
            type="button"
            aria-label={tNav("backTo", { tab: tNav(flank.label) })}
            title={tNav(flank.label)}
            onClick={() => {
              searchModeStore.deactivate();
              // Defer one tick so the dock collapse animation has a
              // moment to play before the route change.
              setTimeout(() => {
                window.location.assign(previousTabHref);
              }, 120);
            }}
            className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-primary transition-colors hover:bg-muted"
          >
            <flank.Icon className="h-4 w-4" />
          </button>
          <form onSubmit={onSubmit} className="min-w-0 flex-1">
            <input
              ref={ref}
              value={q}
              onChange={(e) => onQChange(e.target.value)}
              placeholder={t("placeholder")}
              aria-label={t("placeholder")}
              className="w-full bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none"
              enterKeyHint="search"
              autoFocus
            />
          </form>
          {q.length > 0 && (
            <button
              type="button"
              aria-label={tCommon("cancel")}
              onClick={onClear}
              className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            aria-label={tCommon("close")}
            onClick={onClose}
            className="flex h-7 w-7 flex-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">{tCommon("close")}</span>
          </button>
        </div>
      </div>
    );
  }
);

function dockFlank(href: string): { Icon: LucideIcon; label: string } {
  // Pick the icon matching whichever hub tab the user came from
  // (captured by the global bar's `setPreviousTab` via `topLevelHref`).
  switch (href) {
    case "/library":
      return { Icon: Sparkles, label: "discover" };
    case "/lists":
      return { Icon: Star, label: "favorites" };
    case "/me":
      return { Icon: User, label: "my" };
    case "/home":
    default:
      return { Icon: Home, label: "home" };
  }
}

interface ResultsBodyProps {
  groups: SearchGroup[];
  query: string;
  showAllGroups: boolean;
}

function ResultsBody({ groups, query, showAllGroups }: ResultsBodyProps) {
  const t = useTranslations("search");
  // Sort people first, then keep the rest in their declared order.
  const ordered = [...groups].sort((a, b) => {
    if (a.mediaType === "person" && b.mediaType !== "person") return -1;
    if (b.mediaType === "person" && a.mediaType !== "person") return 1;
    return 0;
  });
  return (
    <div className="space-y-8">
      {!query && (
        <header>
          <h2 className="font-serif text-2xl">{t("topTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("topBody")}
          </p>
        </header>
      )}
      {ordered.map((group) => (
        <ResultGroup
          key={group.mediaType}
          group={group}
          query={query}
          showShowAll={showAllGroups}
        />
      ))}
    </div>
  );
}

function ResultGroup({
  group,
  query,
  showShowAll,
}: {
  group: SearchGroup;
  query: string;
  showShowAll: boolean;
}) {
  const t = useTranslations("search");
  const Icon = groupIcon(group.mediaType);
  const isPerson = group.mediaType === "person";
  const showAllHref: string | null = isPerson
    ? null
    : (KIND_HREF[group.mediaType as SearchKind](query) as string);
  return (
    <section className="space-y-3">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
          {isPerson ? t("section.person") : t(`section.${group.mediaType}`)}
        </div>
        {showShowAll && query && showAllHref && (
          <Link
            href={showAllHref}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            {t("showAll", { kind: t(`section.${group.mediaType}`) })}
            <ChevronRight className="h-3 w-3" />
          </Link>
        )}
      </header>
      {group.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-xs text-muted-foreground">
          {t("emptyForKind")}
        </div>
      ) : isPerson ? (
        <PersonRow items={group.items} />
      ) : (
        <ul
          className={cn(
            "grid gap-3",
            "grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7"
          )}
        >
          {group.items.map((it) => (
            <li key={`${it.source}-${it.sourceId}`}>
              <ResultItemCard item={it} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Horizontal strip of circular avatars. The row scrolls horizontally on
 * small screens so we can show 8+ people without taking vertical space
 * away from the media results below. Each avatar links to the author
 * page (or external source URL when the source isn't yet routable).
 */
function PersonRow({ items }: { items: SearchItem[] }) {
  return (
    <ul className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2">
      {items.map((it) => (
        <li
          key={`${it.source}-${it.sourceId}`}
          className="flex w-24 flex-none snap-start flex-col items-center gap-1.5"
        >
          <PersonAvatar item={it} />
          <p className="line-clamp-2 text-center text-[11px] leading-tight text-foreground/90">
            {it.title}
          </p>
          {it.detail ? (
            <p className="line-clamp-1 w-full text-center text-[10px] text-muted-foreground">
              {it.detail}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function PersonAvatar({ item }: { item: SearchItem }) {
  const isExternal = /^https?:\/\//.test(item.href);
  return (
    <Link
      href={item.href}
      target={isExternal ? "_blank" : undefined}
      rel={isExternal ? "noopener noreferrer" : undefined}
      className="group block"
    >
      <div className="relative h-16 w-16 overflow-hidden rounded-full bg-ink-800 ring-1 ring-white/10 transition-transform group-hover:scale-105 group-hover:ring-primary/40">
        {item.avatarPath ? (
          <Image
            src={item.avatarPath}
            alt={item.title}
            fill
            sizes="64px"
            className="object-cover"
            unoptimized
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-sm font-medium text-muted-foreground">
            {item.title.slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
    </Link>
  );
}

function ResultItemCard({ item }: { item: SearchItem }) {
  const isExternal = /^https?:\/\//.test(item.href);
  return (
    <Link
      href={item.href}
      target={isExternal ? "_blank" : undefined}
      rel={isExternal ? "noopener noreferrer" : undefined}
      className="group mx-auto flex w-full max-w-[160px] flex-col gap-2 rounded-md p-1 transition-colors hover:bg-muted/60"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5">
        {item.posterPath ? (
          <Image
            src={item.posterPath}
            alt={item.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw"
            className="object-cover transition-transform duration-300 group-hover:scale-105"
            unoptimized
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">
            {item.title.slice(0, 8)}
          </div>
        )}
      </div>
      <div className="min-w-0 px-1">
        <p className="truncate text-sm font-medium">{item.title}</p>
        <p className="truncate text-[11px] text-muted-foreground">
          {[item.year, item.subtitle].filter(Boolean).join(" · ") || "—"}
        </p>
      </div>
    </Link>
  );
}

function parseType(value: string | null | undefined): ActiveType {
  if (value && (KIND_ORDER as ReadonlyArray<string>).includes(value)) {
    return value as SearchKind;
  }
  // Fall back to the jrakt:type cookie so the active type carries over
  // from other pages (e.g. picking "anime" in /discover, then opening
  // /search should keep the search scoped to anime).
  return readActiveTypeClient();
}
