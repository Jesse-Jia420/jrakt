import Link from "next/link";
import { mediaImage, personImage } from "@/lib/utils";
import { afterCachePersonProfile } from "@/lib/cache/after-image-cache";
import { PersonAvatarImg } from "@/components/media/person-avatar-img";
import type { DirectorCompletionRow } from "@/lib/director-completion";

interface DirectorCompletionRowProps {
  row: DirectorCompletionRow;
}

/**
 * Single director's completion-progress row.
 *
 * Layout: director avatar (round) + name + "watched X / total" label +
 * a horizontal scrolling poster strip. Watched posters are full color
 * and link through to the movie page; unwatched posters are grayscale
 * and a darker pill at the corner marks them as "not watched".
 */
export function DirectorCompletionRowView({ row }: DirectorCompletionRowProps) {
  const profileSrc = personImage({
    localProfilePath: row.localProfilePath,
    profilePath: row.profilePath,
  });
  const personHref = `/people/${row.source}/${encodeURIComponent(row.sourceId)}`;
  // Background-cache the profile picture on first render.
  afterCachePersonProfile({
    id: row.personId,
    source: row.source,
    sourceId: row.sourceId,
    profilePath: row.profilePath,
    localProfilePath: row.localProfilePath,
  });
  return (
    <article className="min-w-0 space-y-2">
      <header className="flex items-end justify-between gap-3 px-1">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Link
            href={personHref}
            className="block h-10 w-10 flex-none overflow-hidden rounded-full bg-ink-800 ring-1 ring-white/10 transition-transform hover:scale-105"
            title={row.name}
          >
            {profileSrc || row.profilePath ? (
              <PersonAvatarImg
                localSrc={
                  row.localProfilePath
                    ? `/api/image/${row.localProfilePath}`
                    : null
                }
                profilePath={row.profilePath}
                alt={row.name}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-xs font-medium text-muted-foreground">
                {row.name.slice(0, 1).toUpperCase()}
              </div>
            )}
          </Link>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-semibold" title={row.name}>
              <Link href={personHref} className="hover:underline">
                {row.name}
              </Link>
            </h3>
            <p className="truncate text-xs text-muted-foreground">
              {row.watched} / {row.total} · {row.percent}%
            </p>
          </div>
        </div>
        <CompletionBar percent={row.percent} />
      </header>
      <div
        role="list"
        className="flex min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain pb-1 scrollbar-thin"
      >
        {row.films.map((f) => (
          <div
            key={f.tmdbId}
            role="listitem"
            className="w-[88px] flex-none snap-start sm:w-[100px]"
          >
            <DirectorPoster
              tmdbId={f.tmdbId}
              title={f.title}
              year={f.year}
              posterPath={f.posterPath}
              localPosterPath={f.localPosterPath ?? null}
              watched={f.watched}
            />
          </div>
        ))}
      </div>
    </article>
  );
}

function DirectorPoster({
  tmdbId,
  title,
  year,
  posterPath,
  localPosterPath,
  watched,
}: {
  tmdbId: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  localPosterPath: string | null;
  watched: boolean;
}) {
  const cover = mediaImage(
    { posterPath, localPosterPath },
    "poster",
    "w185"
  );
  return (
    <Link
      href={`/movies/${tmdbId}`}
      title={title}
      className="group block focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div
        className={[
          "poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow",
          watched ? "" : "opacity-50 saturate-0",
        ].join(" ")}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
            {title}
          </div>
        )}
        {year !== null && (
          <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 py-0.5 text-[9px] font-medium text-white">
            {year}
          </span>
        )}
        {!watched && (
          <span className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-white">
            ✕
          </span>
        )}
      </div>
    </Link>
  );
}

function CompletionBar({ percent }: { percent: number }) {
  return (
    <div className="flex flex-none items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted sm:w-24">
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
