import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { tmdbImage, personImage } from "@/lib/utils";
import { afterCachePersonProfile } from "@/lib/cache/after-image-cache";
import { ArrowLeft, Globe, Calendar, MapPin, Film, Tv, BookOpen, Gamepad2, Music, Sparkles, BookText, Pencil } from "lucide-react";
import {
  findCachedPerson,
  getOrFetchTmdbPerson,
  findCachedCompany,
} from "@/lib/person-cache";
import {
  getPersonFilmography,
  getPersonCompletionFor,
  personProfileImage,
  type PersonFilmography,
  type PersonFilmographyItem,
  type PersonRole,
} from "@/lib/person-page";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const VALID_SOURCES = new Set(["tmdb", "anilist", "openlibrary", "igdb"]);
type SourceKind = "tmdb" | "anilist" | "openlibrary" | "igdb";
type PageKind = "person" | "company";

/**
 * `/people/[source]/[id]` — author/company detail page.
 *
 * Two-page-in-one: handles both Person rows (director / actor / writer /
 * author / composer / creator) and Company rows (movie studio, game
 * developer, record label, publisher). The component switches shape
 * based on which kind the URL resolves to.
 *
 * The page is intentionally server-rendered: bio + filmography come
 * from the local Credit + Person tables. For TMDB-person sources we
 * lazily refresh the bio in the background — the user never waits.
 */
export default async function PersonPage({
  params,
}: {
  params: { source: string; id: string };
}) {
  if (!VALID_SOURCES.has(params.source)) notFound();
  const source = params.source as SourceKind;
  const rawId = decodeURIComponent(params.id);
  const idNum = Number(rawId);
  const hasNumericId = Number.isFinite(idNum) && idNum > 0;

  const session = await auth();
  const t = await getTranslations("people");
  const tc = await getTranslations("common");
  // `common.kind.*` is the canonical namespace for media-type labels —
  // there's no top-level "kind" namespace. Keep this alias so the
  // PeopleBody call site reads naturally.
  const tKind = tc;

  // Person lookup — try cache first; for TMDB, fall back to a network
  // refresh so we always have *something* to show.
  let person = await findCachedPerson(source, rawId);
  if (!person && source === "tmdb" && hasNumericId) {
    person = await getOrFetchTmdbPerson(idNum);
  }

  // Company lookup is parallel.
  const company = !person ? await findCachedCompany(source, rawId) : null;

  if (!person && !company) {
    // We have neither — render a friendly 404 with the URL echoed back.
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <BackToSearch />
        <h1 className="font-serif text-3xl">{t("notFound")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("notFoundBody", { source, id: rawId })}
        </p>
      </div>
    );
  }

  // Person path.
  if (person) {
    const [filmography, completion] = await Promise.all([
      getPersonFilmography(source, rawId, session?.user?.id ?? null),
      session?.user?.id
        ? getPersonCompletionFor(source, rawId, session.user.id)
        : Promise.resolve({ total: 0, watched: 0, percent: 0, watchedMediaTypes: [] }),
    ]);
    return (
      <PersonBody
        source={source}
        rawId={rawId}
        name={person.name}
        profilePath={person.profilePath}
        localProfilePath={person.localProfilePath ?? null}
        personLocalId={person.id}
        knownForDepartment={person.knownForDepartment}
        biography={person.biography}
        birthday={person.birthday}
        deathday={person.deathday}
        placeOfBirth={person.placeOfBirth}
        filmography={filmography}
        completion={completion}
        signedIn={!!session?.user?.id}
        t={t}
        tc={tc}
        tKind={tKind}
      />
    );
  }

  // Company path.
  if (company) {
    return (
      <CompanyBody
        source={source}
        rawId={rawId}
        name={company.name}
        logoPath={company.logoPath}
        description={company.description}
        country={company.country}
        foundedYear={company.foundedYear}
        headquarters={company.headquarters}
        homepage={company.homepage}
        t={t}
        tc={tc}
      />
    );
  }

  // Unreachable — defensive.
  notFound();
}

function BackToSearch() {
  return (
    <Link
      href="/search"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" />
      <span>Back</span>
    </Link>
  );
}

// -----------------------------------------------------------------------------
// Person body
// -----------------------------------------------------------------------------

interface PersonBodyProps {
  source: SourceKind;
  rawId: string;
  name: string;
  profilePath: string | null;
  /** Local-cached profile image path (preferred over `profilePath`). */
  localProfilePath: string | null;
  /** Local Person.id — used to schedule the background image cache. */
  personLocalId: string;
  knownForDepartment: string | null;
  biography: string | null;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  filmography: PersonFilmography;
  completion: {
    total: number;
    watched: number;
    percent: number;
    watchedMediaTypes: string[];
  };
  signedIn: boolean;
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
  tKind: Awaited<ReturnType<typeof getTranslations>>;
}

function PersonBody(props: PersonBodyProps) {
  const {
    name,
    profilePath,
    localProfilePath,
    personLocalId,
    source,
    rawId,
    knownForDepartment,
    biography,
    birthday,
    deathday,
    placeOfBirth,
    filmography,
    completion,
    signedIn,
    t,
    tc,
    tKind,
  } = props;
  const profileSrc = personImage({ localProfilePath, profilePath });

  // Schedule a background download of the TMDB profile picture into the
  // local image store on first visit. Best-effort: the page already
  // renders fine via the upstream CDN URL, and the next visit will
  // hit the cached WebP.
  afterCachePersonProfile({
    id: personLocalId,
    source,
    sourceId: rawId,
    profilePath,
    localProfilePath,
  });

  // Render-friendly date strings (just the year is enough — TMDB gives
  // us ISO strings; we keep the prefix of the prefix).
  const years = [
    birthday ? birthday.slice(0, 4) : null,
    deathday ? deathday.slice(0, 4) : null,
  ].filter((y): y is string => !!y);
  const lifeSpan = years.length > 0 ? years.join(" – ") : null;

  return (
    <div className="space-y-8">
      <BackToSearch />

      <header className="flex flex-col gap-6 sm:flex-row sm:items-start">
        <div className="mx-auto h-40 w-40 flex-none overflow-hidden rounded-full bg-ink-800 ring-2 ring-white/10 sm:mx-0">
          {profileSrc ? (
            <Image
              src={profileSrc}
              alt={name}
              width={160}
              height={160}
              className="h-full w-full object-cover"
              unoptimized
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-3xl font-medium text-muted-foreground">
              {name.slice(0, 1).toUpperCase()}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-serif text-4xl">{name}</h1>
            {knownForDepartment && (
              <span className="inline-flex items-center rounded-full bg-primary/15 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-primary">
                {knownForDepartment}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {lifeSpan && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                {lifeSpan}
              </span>
            )}
            {placeOfBirth && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                {placeOfBirth}
              </span>
            )}
          </div>
          {signedIn && completion.total > 0 && (
            <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-xs">
              <span className="tabular-nums font-medium">
                {completion.watched} / {completion.total}
              </span>
              <span className="text-muted-foreground">·</span>
              <CompletionBar percent={completion.percent} />
            </div>
          )}
        </div>
      </header>

      {biography && (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">{t("bio")}</h2>
          <BioParagraphs text={biography} />
        </section>
      )}

      <FilmographySection
        filmography={filmography}
        t={t}
        tc={tc}
        tKind={tKind}
        signedIn={signedIn}
      />

      {signedIn && completion.total > 0 && filmography.byRole.length > 0 && (
        <CompletionSection
          completion={completion}
          t={t}
          tKind={tKind}
          tc={tc}
        />
      )}
    </div>
  );
}

function BioParagraphs({ text }: { text: string }) {
  // TMDB biographies often come as a single long string. Split on
  // double newlines into paragraphs when present; otherwise split on
  // // sentence boundaries heuristically.
  const paragraphs =
    text.includes("\n\n")
      ? text.split(/\n\n+/).map((p) => p.trim()).filter(Boolean)
      : [text.trim()];
  return (
    <div className="space-y-3 text-sm leading-relaxed text-foreground/85">
      {paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

function CompletionBar({ percent }: { percent: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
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

// -----------------------------------------------------------------------------
// Filmography
// -----------------------------------------------------------------------------

interface FilmographySectionProps {
  filmography: PersonFilmography;
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
  tKind: Awaited<ReturnType<typeof getTranslations>>;
  signedIn: boolean;
}

function FilmographySection({ filmography, t, tc, tKind, signedIn }: FilmographySectionProps) {
  if (filmography.byRole.length === 0) {
    return (
      <section className="space-y-3">
        <h2 className="font-serif text-2xl">{t("filmography")}</h2>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {t("filmographyEmpty")}
        </div>
      </section>
    );
  }
  return (
    <section className="space-y-5">
      <h2 className="font-serif text-2xl">{t("filmography")}</h2>
      {filmography.byRole.map((g) => (
        <RoleGroup key={g.role} group={g} t={t} tc={tc} tKind={tKind} signedIn={signedIn} />
      ))}
    </section>
  );
}

interface RoleGroupProps {
  group: { role: PersonRole; items: PersonFilmographyItem[]; total: number; watched: number };
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
  tKind: Awaited<ReturnType<typeof getTranslations>>;
  signedIn: boolean;
}

function RoleGroup({ group, t, signedIn }: RoleGroupProps) {
  const label = roleLabel(group.role, t);
  return (
    <article className="space-y-2">
      <header className="flex items-end justify-between gap-3">
        <h3 className="font-serif text-lg">{label}</h3>
        {signedIn && (
          <p className="text-xs tabular-nums text-muted-foreground">
            {group.watched} / {group.total}
          </p>
        )}
      </header>
      <div
        role="list"
        className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin"
      >
        {group.items.map((item) => (
          <div
            key={`${item.mediaItemId}-${item.role}-${item.characterName ?? ""}`}
            role="listitem"
            className="w-[100px] flex-none snap-start sm:w-[112px]"
          >
            <FilmographyCard item={item} />
          </div>
        ))}
      </div>
    </article>
  );
}

function roleLabel(
  role: PersonRole,
  t: Awaited<ReturnType<typeof getTranslations>>
): string {
  // Use the completion.role.* keys we already defined.
  const map: Record<PersonRole, string> = {
    director: t("role.director"),
    actor: t("role.actor"),
    writer: t("role.writer"),
    producer: t("role.producer"),
    composer: t("role.composer"),
    creator: t("role.creator"),
    author: t("role.author"),
    developer: t("role.developer"),
    other: t("role.other"),
  };
  return map[role] ?? role;
}

function FilmographyCard({ item }: { item: PersonFilmographyItem }) {
  const cover = tmdbImage(item.posterPath, "w185");
  const href = hrefForFilm(item);
  return (
    <Link
      href={href}
      title={item.title}
      className="group block focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div
        className={[
          "poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow",
          item.watched ? "" : "opacity-60 saturate-[0.7]",
        ].join(" ")}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={item.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
            {item.title}
          </div>
        )}
        {item.year !== null && (
          <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 py-0.5 text-[9px] font-medium text-white">
            {item.year}
          </span>
        )}
        {item.watched && (
          <span className="absolute right-1 top-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground ring-1 ring-white/30">
            ✓
          </span>
        )}
      </div>
      <p className="mt-1 truncate text-[11px] font-medium" title={item.title}>
        {item.title}
      </p>
      {item.characterName && item.role === "actor" && (
        <p className="truncate text-[10px] text-muted-foreground" title={item.characterName}>
          {item.characterName}
        </p>
      )}
    </Link>
  );
}

function hrefForFilm(item: PersonFilmographyItem): string {
  switch (item.mediaType) {
    case "movie":
      return item.tmdbId ? `/movies/${item.tmdbId}` : `/movies/_/${item.mediaItemId}`;
    case "tv":
      return item.tmdbId ? `/shows/${item.tmdbId}` : `/shows/_/${item.mediaItemId}`;
    case "anime":
      return `/anime/${item.mediaItemId}`;
    case "manga":
      return `/manga/${item.mediaItemId}`;
    case "book":
      return `/books/${encodeURIComponent(item.mediaItemId)}`;
    case "game":
      return `/games/${item.mediaItemId}`;
    default:
      return `/library`;
  }
}

// -----------------------------------------------------------------------------
// Completion section (re-uses completion values computed earlier)
// -----------------------------------------------------------------------------

function CompletionSection({
  completion,
  t,
  tKind,
  tc,
}: {
  completion: { total: number; watched: number; percent: number; watchedMediaTypes: string[] };
  t: Awaited<ReturnType<typeof getTranslations>>;
  tKind: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
}) {
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-5">
      <header className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl">{t("completion")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("completionBody", {
              watched: completion.watched,
              total: completion.total,
            })}
          </p>
        </div>
        <div className="text-right">
          <div className="text-3xl font-serif tabular-nums text-primary">
            {completion.percent}%
          </div>
        </div>
      </header>
      {completion.watchedMediaTypes.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {completion.watchedMediaTypes.map((mt) => (
            <span
              key={mt}
              className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-primary"
            >
              <KindIcon type={mt} className="h-3 w-3" />
              {tc(`kind.${mt}` as `kind.movie`)}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function KindIcon({ type, className }: { type: string; className?: string }) {
  switch (type) {
    case "movie":
      return <Film className={className} />;
    case "tv":
      return <Tv className={className} />;
    case "anime":
    case "manga":
      return <Sparkles className={className} />;
    case "book":
      return <BookOpen className={className} />;
    case "game":
      return <Gamepad2 className={className} />;
    case "music":
      return <Music className={className} />;
    default:
      return <Pencil className={className} />;
  }
}

// -----------------------------------------------------------------------------
// Company body
// -----------------------------------------------------------------------------

interface CompanyBodyProps {
  source: SourceKind;
  rawId: string;
  name: string;
  logoPath: string | null;
  description: string | null;
  country: string | null;
  foundedYear: number | null;
  headquarters: string | null;
  homepage: string | null;
  t: Awaited<ReturnType<typeof getTranslations>>;
  tc: Awaited<ReturnType<typeof getTranslations>>;
}

function CompanyBody(props: CompanyBodyProps) {
  const { name, logoPath, description, country, foundedYear, headquarters, homepage, t } = props;
  return (
    <div className="space-y-8">
      <BackToSearch />

      <header className="flex flex-col gap-6 sm:flex-row sm:items-start">
        <div className="mx-auto flex h-32 w-32 flex-none items-center justify-center overflow-hidden rounded-lg bg-ink-800 ring-1 ring-white/10 sm:mx-0">
          {logoPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tmdbImage(logoPath, "w300") ?? ""}
              alt={name}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-2xl font-medium text-muted-foreground">
              {name.slice(0, 1).toUpperCase()}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <h1 className="font-serif text-4xl">{name}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {foundedYear !== null && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                {t("companyFounded", { year: foundedYear })}
              </span>
            )}
            {country && (
              <span className="inline-flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5" />
                {country}
              </span>
            )}
            {headquarters && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                {headquarters}
              </span>
            )}
          </div>
          {homepage && (
            <a
              href={homepage}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              <Globe className="h-3 w-3" />
              {homepage}
            </a>
          )}
        </div>
      </header>

      {description && (
        <section className="space-y-3">
          <h2 className="font-serif text-2xl">{t("about")}</h2>
          <BioParagraphs text={description} />
        </section>
      )}

      <CompanyCreditsSection
        companyId={props.source + ":" + props.rawId}
        t={t}
      />
    </div>
  );
}

async function CompanyCreditsSection({
  companyId,
  t,
}: {
  companyId: string;
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  const [source, sourceId] = companyId.split(":");
  if (!source || !sourceId) return null;
  const company = await prisma.company.findUnique({
    where: { source_sourceId: { source, sourceId } },
    select: { id: true },
  });
  if (!company) return null;

  const credits = await prisma.companyCredit.findMany({
    where: { companyId: company.id },
    include: { mediaItem: true },
    orderBy: { cachedAt: "desc" },
    take: 60,
  });
  if (credits.length === 0) {
    return (
      <section className="space-y-3">
        <h2 className="font-serif text-2xl">{t("filmography")}</h2>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {t("filmographyEmpty")}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <h2 className="font-serif text-2xl">{t("filmography")}</h2>
      <div
        role="list"
        className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1 scrollbar-thin"
      >
        {credits.map((c) => {
          const cover = tmdbImage(c.mediaItem.posterPath, "w185");
          const href = hrefForFilm({
            mediaItemId: c.mediaItemId,
            tmdbId: c.mediaItem.tmdbId,
            mediaType: c.mediaItem.mediaType,
            source: "",
            sourceId: "",
            title: "",
            year: null,
            posterPath: null,
            role: "other",
            characterName: null,
            watched: false,
          });
          return (
            <Link
              key={c.id}
              href={href}
              role="listitem"
              className="block w-[100px] flex-none snap-start focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-[112px]"
              title={c.mediaItem.title}
            >
              <div className="poster-aspect overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5">
                {cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cover} alt={c.mediaItem.title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-2 text-center text-[10px] text-muted-foreground">
                    {c.mediaItem.title}
                  </div>
                )}
              </div>
              <p className="mt-1 truncate text-[11px] font-medium">{c.mediaItem.title}</p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}