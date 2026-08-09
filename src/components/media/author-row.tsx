import Link from "next/link";
import Image from "next/image";
import type { CreditRow } from "@/lib/person-cache";
import { tmdbImage } from "@/lib/utils";

interface AuthorRowProps {
  credits: CreditRow[];
  /** i18n: section heading + role label (导演 / 演员 / 编剧). */
  labels: {
    sectionTitle: string;
    director: string;
    actor: string;
    writer: string;
    more: string;
  };
}

const ROLE_RANK: Record<CreditRow["role"], number> = {
  director: 0,
  writer: 1,
  actor: 2,
  producer: 3,
  composer: 4,
  other: 5,
};

/**
 * Order credits as a single stream: directors → writers → actors →
 * producers → composers → other. Within a role, the order from
 * `persistMovieCredits` / `persistTvCredits` is preserved (billing
 * order, with credits-by-season merged for TV).
 *
 * Roles outside the canonical union (e.g. legacy "writing" / "acting"
 * before a normalize migration) fall back to rank `other` so we don't
 * produce `NaN` in the comparator (which is undefined behavior in
 * `Array.prototype.sort`).
 */
function flattenCredits(credits: CreditRow[]): CreditRow[] {
  return [...credits].sort((a, b) => {
    const ra = ROLE_RANK[a.role] ?? ROLE_RANK.other;
    const rb = ROLE_RANK[b.role] ?? ROLE_RANK.other;
    if (ra !== rb) return ra - rb;
    return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
  });
}

function avatarHref(c: CreditRow): string {
  if (c.source === "tmdb" && /^\d+$/.test(c.sourceId)) {
    return `/people/tmdb/${c.sourceId}`;
  }
  if (c.source === "anilist") {
    return `/people/anilist/${encodeURIComponent(c.sourceId)}`;
  }
  if (c.source === "igdb" && /^\d+$/.test(c.sourceId)) {
    return `/people/igdb/${c.sourceId}`;
  }
  return `/people/${c.source}/${encodeURIComponent(c.sourceId)}`;
}

function avatarUrl(c: CreditRow): string | null {
  if (c.source === "tmdb") return tmdbImage(c.profilePath, "h632");
  return null;
}

function avatarFallback(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

function roleLabel(role: CreditRow["role"], labels: AuthorRowProps["labels"]): string {
  if (role === "director") return labels.director;
  if (role === "actor") return labels.actor;
  if (role === "writer") return labels.writer;
  return role;
}

/**
 * Short role badge rendered under each avatar so the user can tell what
 * job the person did (导演 / 编剧 / 演员). For actors, the badge
 * gracefully defers to the character name (since that's more
 * recognizable to readers than the bare role).
 */
function subtitleFor(c: CreditRow, labels: AuthorRowProps["labels"]): string | null {
  // Legacy data may carry an un-bucketed role string. Don't crash; fall
  // back to the role literal so the avatar still shows *something*.
  if (c.role === "actor") return c.characterName || labels.actor;
  if (c.role === "director") return labels.director;
  if (c.role === "writer") return labels.writer;
  if (c.role === "producer" || c.role === "composer" || c.role === "other") {
    return c.role;
  }
  return c.role || null;
}

/**
 * Render the cast/crew of a media item as a SINGLE horizontally
 * scrollable row. From left to right: directors → writers → actors.
 * Each avatar links to the corresponding /people/[source]/[id] page
 * and shows a tiny role / character subtitle underneath.
 */
export function AuthorRow({ credits, labels }: AuthorRowProps) {
  const items = flattenCredits(credits);
  if (items.length === 0) return null;

  // Cap the visible avatars so the row stays focused; the "more" pill
  // signals overflow.
  const MAX_VISIBLE = 30;
  const visible = items.slice(0, MAX_VISIBLE);
  const overflow = items.length - visible.length;

  return (
    <section data-author-row aria-label={labels.sectionTitle}>
      <h2 className="font-serif text-xl">{labels.sectionTitle}</h2>
      <div className="-mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        {visible.map((c) => {
          const href = avatarHref(c);
          const url = avatarUrl(c);
          const subtitle = subtitleFor(c, labels);
          return (
            <Link
              key={`${c.personId}-${c.role}`}
              href={href}
              data-author-role={c.role}
              className="group flex w-20 shrink-0 flex-col items-center text-center"
            >
              <span className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-muted ring-1 ring-white/10 transition group-hover:ring-primary/50">
                {url ? (
                  <Image
                    src={url}
                    alt={c.name}
                    fill
                    sizes="64px"
                    className="object-cover"
                  />
                ) : (
                  <span className="font-serif text-lg text-muted-foreground">
                    {avatarFallback(c.name)}
                  </span>
                )}
              </span>
              <span className="mt-1.5 line-clamp-2 text-xs leading-tight text-foreground/90 group-hover:text-primary">
                {c.name}
              </span>
              {subtitle ? (
                <span className="line-clamp-1 text-[10px] text-muted-foreground">
                  {subtitle}
                </span>
              ) : null}
            </Link>
          );
        })}
        {overflow > 0 ? (
          <span className="flex w-16 shrink-0 items-center justify-center text-xs text-muted-foreground">
            {labels.more}
          </span>
        ) : null}
      </div>
    </section>
  );
}