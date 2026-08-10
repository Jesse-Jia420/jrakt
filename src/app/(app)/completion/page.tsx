import { auth } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { TypeTabs, type TypeTabsActive } from "@/components/nav/type-tabs";
import {
  backfillUserMovieCredits,
  getPersonCompletions,
  personProfileImage,
  type CompletionRow,
} from "@/lib/completion";
import { tmdbImage } from "@/lib/utils";
import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { resolveActiveType } from "@/lib/active-type";
import { MediaKind } from "@/lib/media";

export const dynamic = "force-dynamic";

/**
 * /completion
 *
 * Cross-type, cross-role "how much of this person's catalog have you
 * seen" feed. Backed by the local Credit + WatchHistory tables — no
 * upstream API calls on the hot path.
 *
 * Query params:
 *   ?type=<mediaKind>   filter to one media type
 *
 * Per-row ordering: completion% desc, watched desc, total desc.
 * Filter: only rows with watched >= 1 (progress > 0%) per spec.
 */
export default async function CompletionPage({
  searchParams,
}: {
  searchParams: { type?: string };
}) {
  const session = await auth();
  const t = await getTranslations("completion");
  const tc = await getTranslations("common");
  const tRole = await getTranslations("completion.role");
  const active = parseType(searchParams.type);

  if (!session?.user?.id) {
    return (
      <div className="space-y-6">
        <header>
          <h1 className="font-serif text-3xl">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
          {tc("signIn") + " — " + t("signInBody")}
        </div>
      </div>
    );
  }

  // Backfill Credit rows for any watched movie that hasn't been
  // indexed yet. Best-effort; the SQL query below will simply skip
  // rows without credits.
  await backfillUserMovieCredits(session.user.id).catch(() => {
    /* swallow */
  });

  const filterMediaType = active === "all" ? null : active;
  const rows = await getPersonCompletions(session.user.id, {
    mediaType: filterMediaType,
    minWatched: 1,
    limit: 1000,
  });

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="font-serif text-3xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </header>

      <TypeTabs basePath="/completion" active={active} />

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center text-sm text-muted-foreground">
          {t("empty")}
        </div>
      ) : (
          <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            {t("count", { count: rows.length })}
          </p>
          <ul className="space-y-4">
            {rows.map((row) => (
              <li key={`${row.personId}::${row.role}`}>
                <CompletionRowView row={row} tKind={(k) => tc(`kind.${k}` as "kind.movie")} tRole={tRole} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function parseType(value: string | undefined): TypeTabsActive {
  const valid: ReadonlyArray<MediaKind> = [
    "movie",
    "tv",
    "anime",
    "manga",
    "book",
    "game",
  ];
  if (!value) return "all";
  return (valid as ReadonlyArray<string>).includes(value)
    ? (value as TypeTabsActive)
    : "all";
}

function CompletionRowView({
  row,
  tKind,
  tRole,
}: {
  row: CompletionRow;
  tKind: (key: string) => string;
  tRole: Awaited<ReturnType<typeof getTranslations>>;
}) {
  const profileSrc = row.profilePath ? personProfileImage(row.profilePath) : null;
  const href = `/people/${row.source}/${row.sourceId}`;
  return (
    <article className="rounded-lg border border-border bg-card p-4">
      <header className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={href}
            className="block h-12 w-12 flex-none overflow-hidden rounded-full bg-ink-800 ring-1 ring-white/10 transition-transform hover:scale-105"
            title={row.name}
          >
            {profileSrc ? (
              <Image
                src={profileSrc}
                alt={row.name}
                width={48}
                height={48}
                className="h-full w-full object-cover"
                unoptimized
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-sm font-medium text-muted-foreground">
                {row.name.slice(0, 1).toUpperCase()}
              </div>
            )}
          </Link>
          <div className="min-w-0">
            <Link
              href={href}
              className="truncate text-base font-semibold hover:underline"
              title={row.name}
            >
              {row.name}
            </Link>
            <p className="text-xs text-muted-foreground">
              <RoleLabel role={row.role} tRole={tRole} />
              {" · "}
              {row.watchedMediaTypes.map((mt) => tKind(mt)).join(" / ")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <p className="text-xs tabular-nums text-muted-foreground">
            {row.watched} / {row.total}
          </p>
          <CompletionBar percent={row.percent} />
        </div>
      </header>
      <div
        role="list"
        className="-mx-1 mt-3 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin"
      >
        {row.films.map((f) => (
          <div
            key={f.mediaItemId}
            role="listitem"
            className="w-[88px] flex-none snap-start sm:w-[100px]"
          >
            <CompletionPoster film={f} />
          </div>
        ))}
      </div>
    </article>
  );
}

function RoleLabel({
  role,
  tRole,
}: {
  role: CompletionRow["role"];
  tRole: Awaited<ReturnType<typeof getTranslations>>;
}) {
  return <span>{tRole(role as Parameters<typeof tRole>[0])}</span>;
}

function CompletionPoster({ film }: { film: CompletionRow["films"][number] }) {
  const cover = tmdbImage(film.posterPath, "w185");
  const href = hrefForFilm(film);
  return (
    <Link
      href={href}
      title={film.title}
      className="group block focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div
        className={cn(
          "poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow",
          film.watched ? "" : "opacity-50 saturate-0"
        )}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={film.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
            {film.title}
          </div>
        )}
        {film.year !== null && (
          <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 py-0.5 text-[9px] font-medium text-white">
            {film.year}
          </span>
        )}
        {!film.watched && (
          <span className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-white">
            ✕
          </span>
        )}
      </div>
    </Link>
  );
}

function hrefForFilm(film: CompletionRow["films"][number]): string {
  // Prefer TMDB-style href when we have a TMDB id (movies / tv). For
  // anime / manga / book / game, fall back to the canonical /<kind>/<id>
  // path. When tmdbId is missing we use the MediaItem cuid so the link
  // still resolves to the local detail page.
  switch (film.mediaType) {
    case "movie":
      return film.tmdbId ? `/movies/${film.tmdbId}` : `/movies/_/${film.mediaItemId}`;
    case "tv":
      return film.tmdbId ? `/shows/${film.tmdbId}` : `/shows/_/${film.mediaItemId}`;
    case "anime":
      return `/anime/${film.mediaItemId}`;
    case "manga":
      return `/manga/${film.mediaItemId}`;
    case "book":
      return `/books/${encodeURIComponent(film.mediaItemId)}`;
    case "game":
      return `/games/${film.mediaItemId}`;
    default:
      return `/library`;
  }
}

function CompletionBar({ percent }: { percent: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
          aria-hidden
        />
      </div>
      <span className="text-xs font-medium tabular-nums text-primary">
        {percent}%
      </span>
    </div>
  );
}