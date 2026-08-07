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

interface AvatarGroup {
  role: CreditRow["role"];
  items: CreditRow[];
}

const ROLE_RANK: Record<CreditRow["role"], number> = {
  director: 0,
  writer: 1,
  actor: 2,
  producer: 3,
  composer: 4,
  other: 5,
};

function groupCredits(credits: CreditRow[]): AvatarGroup[] {
  const buckets = new Map<CreditRow["role"], CreditRow[]>();
  for (const c of credits) {
    let list = buckets.get(c.role);
    if (!list) {
      list = [];
      buckets.set(c.role, list);
    }
    list.push(c);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => ROLE_RANK[a] - ROLE_RANK[b])
    .map(([role, items]) => ({ role, items }));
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
 * Render the cast/crew of a media item as horizontally scrollable
 * circular avatars, grouped by role (directors, then writers, then
 * actors). Each avatar links to the corresponding /people/[source]/[id]
 * page.
 */
export function AuthorRow({ credits, labels }: AuthorRowProps) {
  const groups = groupCredits(credits);
  if (groups.length === 0) return null;

  return (
    <section data-author-row aria-label={labels.sectionTitle}>
      <h2 className="font-serif text-xl">{labels.sectionTitle}</h2>
      <div className="mt-3 space-y-4">
        {groups.map((g) => (
          <div key={g.role}>
            <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">
              {roleLabel(g.role, labels)}
            </p>
            <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
              {g.items.slice(0, 24).map((c) => {
                const href = avatarHref(c);
                const url = avatarUrl(c);
                return (
                  <Link
                    key={`${c.personId}-${c.role}`}
                    href={href}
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
                    {c.role === "actor" && c.characterName ? (
                      <span className="line-clamp-1 text-[10px] italic text-muted-foreground">
                        {c.characterName}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
              {g.items.length > 24 ? (
                <span className="flex w-16 shrink-0 items-center justify-center text-xs text-muted-foreground">
                  {labels.more}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}