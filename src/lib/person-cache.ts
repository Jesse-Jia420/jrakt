import { prisma } from "@/lib/db";
import { tmdb } from "@/lib/tmdb";

/**
 * Cache layer for non-realtime author / company data.
 *
 * Read paths should always go through these helpers instead of calling
 * the upstream APIs directly. The contract:
 *
 *   - Hit + fresh → return the cached row, never call the network.
 *   - Hit + stale → return the cached row, refresh in the background
 *     (best-effort, errors are swallowed — we never block the response).
 *   - Miss        → synchronously call the upstream API, write to the
 *     DB, return the fresh row.
 *
 * The freshness window defaults to 30 days for fast-changing fields
 * (name, profilePath) and 365 days for slow-changing fields
 * (biography, birthday). Callers can override.
 */

const DEFAULT_FRESHNESS_DAYS = 30;
const DEFAULT_BIO_FRESHNESS_DAYS = 365;

function freshnessDays(opts?: { bio?: boolean }) {
  return opts?.bio ? DEFAULT_BIO_FRESHNESS_DAYS : DEFAULT_FRESHNESS_DAYS;
}

function isFresh(until: Date, now: Date = new Date()): boolean {
  return until.getTime() > now.getTime();
}

// --- Person -----------------------------------------------------------------

export interface PersonInput {
  source: "tmdb" | "anilist" | "openlibrary" | "igdb";
  sourceId: string;
  name: string;
  originalName?: string | null;
  profilePath?: string | null;
  knownForDepartment?: string | null;
  biography?: string | null;
  birthday?: string | null;
  deathday?: string | null;
  placeOfBirth?: string | null;
  metadata?: Record<string, unknown> | null;
}

interface CachedPerson {
  id: string;
  source: string;
  sourceId: string;
  name: string;
  originalName: string | null;
  profilePath: string | null;
  knownForDepartment: string | null;
  biography: string | null;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  metadata: string | null;
  cachedAt: Date;
  freshnessUntil: Date;
  /** Local image cache — see lib/cache/image-store. */
  localProfilePath: string | null;
  /** Last download attempt timestamp (success or failure). */
  profileDownloadedAt: Date | null;
}

function rowToPerson(row: CachedPerson) {
  return {
    id: row.id,
    source: row.source as PersonInput["source"],
    sourceId: row.sourceId,
    name: row.name,
    originalName: row.originalName,
    profilePath: row.profilePath,
    knownForDepartment: row.knownForDepartment,
    biography: row.biography,
    birthday: row.birthday,
    deathday: row.deathday,
    placeOfBirth: row.placeOfBirth,
    metadata: row.metadata,
    cachedAt: row.cachedAt,
    freshnessUntil: row.freshnessUntil,
  };
}

/**
 * Upsert a Person row by (source, sourceId) and bump the freshness
 * window. Returns the resulting row.
 */
async function upsertPerson(input: PersonInput): Promise<CachedPerson> {
  const until = new Date(
    Date.now() + freshnessDays({ bio: !!input.biography }) * 86_400_000
  );
  return prisma.person.upsert({
    where: {
      source_sourceId: { source: input.source, sourceId: input.sourceId },
    },
    create: {
      source: input.source,
      sourceId: input.sourceId,
      name: input.name,
      originalName: input.originalName ?? null,
      profilePath: input.profilePath ?? null,
      knownForDepartment: input.knownForDepartment ?? null,
      biography: input.biography ?? null,
      birthday: input.birthday ?? null,
      deathday: input.deathday ?? null,
      placeOfBirth: input.placeOfBirth ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      freshnessUntil: until,
    },
    update: {
      // Always update name fields — TMDB is the source of truth there.
      name: input.name,
      originalName: input.originalName ?? null,
      knownForDepartment: input.knownForDepartment ?? null,
      biography: input.biography ?? null,
      birthday: input.birthday ?? null,
      deathday: input.deathday ?? null,
      placeOfBirth: input.placeOfBirth ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      // Only overwrite profilePath / metadata when the caller actually
      // supplied a non-null value. Otherwise we'd wipe an already-
      // cached avatar on every shallow re-upsert.
      ...(input.profilePath ? { profilePath: input.profilePath } : {}),
      freshnessUntil: until,
    },
  });
}

/**
 * Read a cached Person row by (source, sourceId). Returns null on miss.
 */
export async function findCachedPerson(
  source: string,
  sourceId: string
): Promise<CachedPerson | null> {
  return prisma.person.findUnique({
    where: { source_sourceId: { source, sourceId } },
  });
}

/**
 * TMDB-only: get-or-fetch a Person row. If the cache is stale, refresh
 * in the background and return the stale-but-usable row. On miss, fetch
 * synchronously and write.
 *
 * Other sources (AniList staff, OpenLibrary author, IGDB company) get
 * simpler `findOrFetchPerson` callers — they only need name + profile
 * for now, so the basic upsert path is enough.
 */
export async function getOrFetchTmdbPerson(
  tmdbId: number
): Promise<CachedPerson | null> {
  const cached = await findCachedPerson("tmdb", String(tmdbId));
  if (cached) {
    if (!isFresh(cached.freshnessUntil)) {
      // Refresh in the background — caller never waits.
      void refreshTmdbPerson(tmdbId).catch(() => {
        /* swallowed: stale-but-usable is better than throwing */
      });
    }
    return cached;
  }
  return refreshTmdbPerson(tmdbId);
}

async function refreshTmdbPerson(tmdbId: number): Promise<CachedPerson | null> {
  try {
    const detail = await tmdb.person(tmdbId);
    return await upsertPerson({
      source: "tmdb",
      sourceId: String(detail.id),
      name: detail.name,
      originalName: detail.name,
      profilePath: detail.profile_path ?? null,
      knownForDepartment: (detail as { known_for_department?: string })
        .known_for_department ?? null,
      biography: (detail as { biography?: string | null }).biography ?? null,
      birthday: (detail as { birthday?: string | null }).birthday ?? null,
      deathday: (detail as { deathday?: string | null }).deathday ?? null,
      placeOfBirth: (detail as { place_of_birth?: string | null })
        .place_of_birth ?? null,
    });
  } catch {
    return null;
  }
}

/**
 * Bulk upsert: persist a list of (source, sourceId, name) tuples from
 * a TMDB /search/person response. We don't fetch full bios in this
 * path because the user only typed a query — the bio will be fetched
 * lazily the first time the user opens the /people/[id] page.
 */
export async function upsertTmdbPersonShallow(
  rows: Array<{
    id: number;
    name: string;
    known_for_department?: string;
    profile_path?: string | null;
  }>
): Promise<CachedPerson[]> {
  const out: CachedPerson[] = [];
  for (const r of rows) {
    out.push(
      await upsertPerson({
        source: "tmdb",
        sourceId: String(r.id),
        name: r.name,
        profilePath: r.profile_path ?? null,
        knownForDepartment: r.known_for_department ?? null,
      })
    );
  }
  return out;
}

export async function upsertAniListStaff(
  rows: Array<{ id: number; name: { full: string }; siteUrl?: string }>
): Promise<CachedPerson[]> {
  const out: CachedPerson[] = [];
  for (const r of rows) {
    out.push(
      await upsertPerson({
        source: "anilist",
        sourceId: String(r.id),
        name: r.name.full,
        originalName: r.name.full,
      })
    );
  }
  return out;
}

export async function upsertOpenLibraryAuthor(
  key: string,
  name: string
): Promise<CachedPerson> {
  return upsertPerson({
    source: "openlibrary",
    sourceId: key,
    name,
    originalName: name,
  });
}

/**
 * Unified get-or-fetch dispatcher for Person rows.
 *
 * Routes the (source, sourceId) pair to the right underlying fetcher
 * and returns a cached-or-fresh `CachedPerson` row (or null on miss).
 *
 * Today only TMDB has a real "fetch on miss" path — AniList / OpenLibrary /
 * IGDB callers upsert the row at search-time via `upsertAniListStaff` /
 * `upsertOpenLibraryAuthor` and rely on `findCachedPerson` afterward.
 * Once we add a network path for each, this dispatcher will pick them
 * up automatically.
 */
export async function getOrFetchPerson(
  source: "tmdb" | "anilist" | "openlibrary" | "igdb",
  sourceId: string
): Promise<CachedPerson | null> {
  if (!sourceId) return null;
  if (source === "tmdb") {
    const numeric = Number(sourceId);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    return getOrFetchTmdbPerson(numeric);
  }
  // For non-TMDB sources, just consult the local cache.
  // Callers should have already populated the row via the relevant
  // `upsert*` helper during ingest (search, detail page, etc.).
  return findCachedPerson(source, sourceId);
}

export { rowToPerson as personRowToDTO };

// --- Company ----------------------------------------------------------------

export interface CompanyInput {
  source: "tmdb" | "igdb" | "openlibrary" | "anilist";
  sourceId: string;
  name: string;
  logoPath?: string | null;
  description?: string | null;
  country?: string | null;
  foundedYear?: number | null;
  headquarters?: string | null;
  homepage?: string | null;
  metadata?: Record<string, unknown> | null;
}

interface CachedCompany {
  id: string;
  source: string;
  sourceId: string;
  name: string;
  logoPath: string | null;
  description: string | null;
  country: string | null;
  foundedYear: number | null;
  headquarters: string | null;
  homepage: string | null;
  metadata: string | null;
  cachedAt: Date;
  freshnessUntil: Date;
}

export async function findCachedCompany(
  source: string,
  sourceId: string
): Promise<CachedCompany | null> {
  return prisma.company.findUnique({
    where: { source_sourceId: { source, sourceId } },
  });
}

/**
 * Upsert a Company row by (source, sourceId). Used when the upstream
 * source already gave us the metadata (e.g. /search/company payload
 * from TMDB, IGDB company search response). For now, no auto-fetch
 * from TMDB's /company/{id} endpoint is wired up — that arrives in a
 * later PR.
 */
export async function upsertCompanyShallow(input: CompanyInput): Promise<CachedCompany> {
  const until = new Date(
    Date.now() + DEFAULT_FRESHNESS_DAYS * 86_400_000
  );
  return prisma.company.upsert({
    where: {
      source_sourceId: { source: input.source, sourceId: input.sourceId },
    },
    create: {
      source: input.source,
      sourceId: input.sourceId,
      name: input.name,
      logoPath: input.logoPath ?? null,
      description: input.description ?? null,
      country: input.country ?? null,
      foundedYear: input.foundedYear ?? null,
      headquarters: input.headquarters ?? null,
      homepage: input.homepage ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      freshnessUntil: until,
    },
    update: {
      name: input.name,
      logoPath: input.logoPath ?? null,
      description: input.description ?? null,
      country: input.country ?? null,
      foundedYear: input.foundedYear ?? null,
      headquarters: input.headquarters ?? null,
      homepage: input.homepage ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      freshnessUntil: until,
    },
  });
}

// --- Credits -----------------------------------------------------------------

interface TmdbCreditCrew {
  id: number;
  name?: string;
  job?: string;
  department?: string;
  credit_id?: string;
}
interface TmdbCreditCast {
  id: number;
  name?: string;
  character?: string;
  order?: number;
  credit_id?: string;
}

/**
 * Materialize credits for a movie into the local cache.
 *
 * For each crew/cast entry we ensure a Person row exists (by TMDB id),
 * then upsert a Credit row. The function is idempotent — running it
 * twice yields the same final state.
 *
 * `mediaItemId` must already point at a persisted MediaItem row.
 *
 * `scope` limits which roles we persist. Default = director + actor +
 * writer, which covers the home-page "completion" feature and the
 * upcoming detail-page authors strip. Pass "all" to grab every crew
 * row.
 */
export async function persistMovieCredits(
  mediaItemId: string,
  tmdbId: number,
  options: { scope?: "completion" | "all" } = {}
): Promise<void> {
  const scope = options.scope ?? "completion";
  const detail = await tmdb.movieCredits(tmdbId);
  const crew = ((detail as { crew?: TmdbCreditCrew[] }).crew ?? []).filter(
    Boolean
  ) as TmdbCreditCrew[];
  const cast = ((detail as { cast?: TmdbCreditCast[] }).cast ?? []).filter(
    Boolean
  ) as TmdbCreditCast[];

  // 1. Bucket crew by job → role.
  const wantedCrewJobs = new Set<string>();
  if (scope === "all") {
    for (const c of crew) wantedCrewJobs.add(c.job ?? "");
  } else {
    // "completion" scope: only the roles that drive Completion + the
    // detail-page authors strip.
    wantedCrewJobs.add("Director");
    wantedCrewJobs.add("Writer");
    wantedCrewJobs.add("Screenplay");
    wantedCrewJobs.add("Story");
    wantedCrewJobs.add("Novel");
  }

  const roleMap: Record<string, string> = {
    Director: "director",
    Writer: "writer",
    Screenplay: "writer",
    Story: "writer",
    Novel: "writer",
  };

  // 2. Ensure Person rows exist (TMDB-id based, shallow fetch — we
  //    don't need bios here, just names + profile path for avatars).
  const personIdsToUpsert = new Map<
    string,
    { tmdbId: number; name: string; knownForDepartment: string; profilePath: string | null }
  >();

  for (const c of crew) {
    if (!c.id || !wantedCrewJobs.has(c.job ?? "")) continue;
    personIdsToUpsert.set(`tmdb:${c.id}`, {
      tmdbId: c.id,
      name: c.name ?? "Unknown",
      knownForDepartment: c.department ?? "Directing",
      profilePath: (c as { profile_path?: string | null }).profile_path ?? null,
    });
  }
  // Main cast only (top 10 by billing order).
  const sortedCast = [...cast].sort(
    (a, b) => (a.order ?? 999) - (b.order ?? 999)
  );
  const mainCast = sortedCast.slice(0, 10);
  for (const a of mainCast) {
    if (!a.id) continue;
    personIdsToUpsert.set(`tmdb:${a.id}`, {
      tmdbId: a.id,
      name: a.name ?? "Unknown",
      knownForDepartment: "Acting",
      profilePath: (a as { profile_path?: string | null }).profile_path ?? null,
    });
  }

  if (personIdsToUpsert.size === 0) return;

  await upsertTmdbPersonShallow(
    Array.from(personIdsToUpsert.values()).map((p) => ({
      id: p.tmdbId,
      name: p.name,
      known_for_department: p.knownForDepartment,
      profile_path: p.profilePath,
    }))
  );

  // 3. Now write the Credit rows.
  for (const c of crew) {
    if (!c.id || !wantedCrewJobs.has(c.job ?? "")) continue;
    const role = roleMap[c.job ?? ""] ?? "other";
    const personId = (
      await prisma.person.findUniqueOrThrow({
        where: {
          source_sourceId: { source: "tmdb", sourceId: String(c.id) },
        },
        select: { id: true },
      })
    ).id;
    // Skip if any Credit row already exists for this (person, media, role)
    // regardless of sourceCreditId. The compound unique constraint
    // [personId, mediaItemId, role, sourceCreditId] does NOT dedupe NULL
    // values (SQL NULL semantics), and TMDB can return the same person
    // multiple times in a movie's crew array with different credit_ids
    // for different jobs (e.g. Story + Writer) that both map to the same
    // role bucket.
    const existing = await prisma.credit.findFirst({
      where: { personId, mediaItemId, role },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.credit.upsert({
      where: {
        personId_mediaItemId_role_sourceCreditId: {
          personId,
          mediaItemId,
          role,
          sourceCreditId: c.credit_id ?? "",
        },
      },
      create: {
        personId,
        mediaItemId,
        role,
        sourceCreditId: c.credit_id ?? null,
        mediaItemType: "movie",
        orderIndex: 0,
      },
      update: {},
    });
  }

  for (const a of mainCast) {
    if (!a.id) continue;
    const person = await prisma.person.findUniqueOrThrow({
      where: {
        source_sourceId: { source: "tmdb", sourceId: String(a.id) },
      },
      select: { id: true },
    });
    // Skip if any Credit row already exists for this (person, media, role)
    // regardless of sourceCreditId — see crew loop above for rationale.
    const existing = await prisma.credit.findFirst({
      where: { personId: person.id, mediaItemId, role: "actor" },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.credit.upsert({
      where: {
        personId_mediaItemId_role_sourceCreditId: {
          personId: person.id,
          mediaItemId,
          role: "actor",
          sourceCreditId: a.credit_id ?? "",
        },
      },
      create: {
        personId: person.id,
        mediaItemId,
        role: "actor",
        characterName: a.character ?? null,
        sourceCreditId: a.credit_id ?? null,
        mediaItemType: "movie",
        orderIndex: a.order ?? 0,
      },
      update: {
        characterName: a.character ?? null,
        orderIndex: a.order ?? 0,
      },
    });
  }
}

/**
 * Materialize credits for a TV show into the local cache.
 *
 * Mirrors `persistMovieCredits` but pulls from `/tv/{id}/aggregate_credits`
 * instead of `/movie/{id}/credits`. Aggregate credits dedup the same
 * person across multiple episodes / seasons (so Kit Harington for Game
 * of Thrones appears once even though he's in 30+ episodes).
 *
 * Idempotent — calling twice yields the same final state.
 *
 * `mediaItemId` must already point at a persisted MediaItem row with
 * mediaType "tv".
 */
export async function persistTvCredits(
  mediaItemId: string,
  tmdbId: number
): Promise<void> {
  const detail = await tmdb.tvCredits(tmdbId);
  const crew = ((detail as { crew?: TmdbCreditCrew[] }).crew ?? []).filter(
    Boolean
  ) as TmdbCreditCrew[];
  const cast = ((detail as { cast?: TmdbCreditCast[] }).cast ?? []).filter(
    Boolean
  ) as TmdbCreditCast[];

  // 1. Filter crew to roles we care about for the author strip:
  //    Creator, Director, Writer, Screenplay, Story, Novel.
  const wantedCrewJobs = new Set<string>([
    "Director",
    "Writer",
    "Screenplay",
    "Story",
    "Novel",
    "Creator",
    "Showrunner",
  ]);

  const roleMap: Record<string, string> = {
    Director: "director",
    Creator: "creator",
    Showrunner: "creator",
    Writer: "writer",
    Screenplay: "writer",
    Story: "writer",
    Novel: "writer",
  };

  // 2. Aggregate crew by person — aggregate_credits lists a person
  //    multiple times if they wore multiple hats. We collapse to one
  //    Credit row per (person, role) for the show as a whole.
  const personIdsToUpsert = new Map<
    string,
    { tmdbId: number; name: string; knownForDepartment: string }
  >();

  for (const c of crew) {
    if (!c.id || !wantedCrewJobs.has(c.job ?? "")) continue;
    personIdsToUpsert.set(`tmdb:${c.id}`, {
      tmdbId: c.id,
      name: c.name ?? "Unknown",
      knownForDepartment: c.department ?? "Writing",
    });
  }

  // 3. Top-billed cast (aggregate_credits already collapses
  //    recurring roles into one entry per character/actor).
  const sortedCast = [...cast].sort(
    (a, b) => (a.order ?? 999) - (b.order ?? 999)
  );
  const mainCast = sortedCast.slice(0, 10);
  for (const a of mainCast) {
    if (!a.id) continue;
    personIdsToUpsert.set(`tmdb:${a.id}`, {
      tmdbId: a.id,
      name: a.name ?? "Unknown",
      knownForDepartment: "Acting",
    });
  }

  if (personIdsToUpsert.size === 0) return;

  await upsertTmdbPersonShallow(
    Array.from(personIdsToUpsert.values()).map((p) => ({
      id: p.tmdbId,
      name: p.name,
      known_for_department: p.knownForDepartment,
      profile_path: null,
    }))
  );

  // 4. Resolve person local ids once.
  const tmdbIds = Array.from(personIdsToUpsert.keys()).map((k) =>
    Number(k.replace(/^tmdb:/, ""))
  );
  const personRows = await prisma.person.findMany({
    where: { source: "tmdb", sourceId: { in: tmdbIds.map(String) } },
    select: { id: true, sourceId: true },
  });
  const personIdByTmdb = new Map<string, string>();
  for (const p of personRows) personIdByTmdb.set(p.sourceId, p.id);

  // 5. Write crew credits (one per (person, role)).
  for (const c of crew) {
    if (!c.id || !wantedCrewJobs.has(c.job ?? "")) continue;
    const role = roleMap[c.job ?? ""] ?? "other";
    const personId = personIdByTmdb.get(String(c.id));
    if (!personId) continue;
    // Skip if any Credit row already exists for this (person, media, role)
    // regardless of sourceCreditId. See persistMovieCredits for the
    // underlying rationale (compound unique doesn't dedupe NULLs).
    const existing = await prisma.credit.findFirst({
      where: { personId, mediaItemId, role },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.credit.upsert({
      where: {
        personId_mediaItemId_role_sourceCreditId: {
          personId,
          mediaItemId,
          role,
          sourceCreditId: c.credit_id ?? "",
        },
      },
      create: {
        personId,
        mediaItemId,
        role,
        sourceCreditId: c.credit_id ?? null,
        mediaItemType: "tv",
        orderIndex: 0,
      },
      update: {},
    });
  }

  // 6. Write cast credits.
  for (const a of mainCast) {
    if (!a.id) continue;
    const personId = personIdByTmdb.get(String(a.id));
    if (!personId) continue;
    // Skip if any Credit row already exists for this (person, media, role)
    // regardless of sourceCreditId. See persistMovieCredits for rationale.
    const existing = await prisma.credit.findFirst({
      where: { personId, mediaItemId, role: "actor" },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.credit.upsert({
      where: {
        personId_mediaItemId_role_sourceCreditId: {
          personId,
          mediaItemId,
          role: "actor",
          sourceCreditId: a.credit_id ?? "",
        },
      },
      create: {
        personId,
        mediaItemId,
        role: "actor",
        characterName: a.character ?? null,
        sourceCreditId: a.credit_id ?? null,
        mediaItemType: "tv",
        orderIndex: a.order ?? 0,
      },
      update: {
        characterName: a.character ?? null,
        orderIndex: a.order ?? 0,
      },
    });
  }
}

/**
 * Load the people strip for a given media item. Used by detail pages.
 *
 * Returns the union of distinct (person, role) pairs, sorted so that
 * directors come first, then actors (by billing order), then writers.
 * One Person may appear in multiple roles — we keep all rows so the
 * UI can render them grouped by role.
 */
export interface CreditRow {
  personId: string;
  source: "tmdb" | "anilist" | "openlibrary" | "igdb";
  sourceId: string;
  name: string;
  profilePath: string | null;
  knownForDepartment: string | null;
  role: "director" | "actor" | "writer" | "producer" | "composer" | "other";
  characterName: string | null;
  orderIndex: number;
}

export async function loadMediaItemCredits(
  mediaItemId: string
): Promise<CreditRow[]> {
  const credits = await prisma.credit.findMany({
    where: { mediaItemId },
    include: { person: true },
  });
  return credits
    .map<CreditRow>((c) => ({
      personId: c.person.id,
      source: c.person.source as CreditRow["source"],
      sourceId: c.person.sourceId,
      name: c.person.name,
      profilePath: c.person.profilePath,
      knownForDepartment: c.person.knownForDepartment,
      role: c.role as CreditRow["role"],
      characterName: c.characterName,
      orderIndex: c.orderIndex,
    }))
    .sort((a, b) => {
      const roleRank: Record<CreditRow["role"], number> = {
        director: 0,
        writer: 1,
        actor: 2,
        producer: 3,
        composer: 4,
        other: 5,
      };
      // Tolerate un-bucketed role strings (legacy "writing" / "acting"
      // data) by falling back to the "other" bucket — otherwise the
      // comparator produces NaN and the order becomes undefined.
      const ra = roleRank[a.role] ?? roleRank.other;
      const rb = roleRank[b.role] ?? roleRank.other;
      if (ra !== rb) return ra - rb;
      return a.orderIndex - b.orderIndex;
    });
}