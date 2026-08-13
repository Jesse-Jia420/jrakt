/**
 * Minimal Jellyfin HTTP client used by the pull-sync worker and the "Test
 * connection" UI button. Endpoints we use:
 *   - `/Sessions`
 *   - `/Users/{userId}/Items/Resume`
 *   - `/Users/{userId}/Items` (recently played — DatePlayed)
 *   - `/Users` (username → id)
 *
 * Auth: the user's personal API key is sent via the legacy `X-Emby-Token`
 * header — Jellyfin kept Emby's header name for backwards compatibility.
 *
 * See https://api.jellyfin.org/ for the full API surface.
 */

// 1 .NET Ticks = 100 nanoseconds. 1 second = 10,000,000 ticks.
export const TICKS_PER_SECOND = 10_000_000;
export const TICKS_PER_MS = 10_000;

/** Convert a Jellyfin tick count (100-ns units, like .NET DateTime.Ticks)
 *  to milliseconds. Note: tick counts returned for *durations* (RunTimeTicks,
 *  PositionTicks, PlaybackPositionTicks) are NOT a .NET DateTime — they are
 *  raw 100-ns counts of elapsed time. Subtract the .NET epoch only when
 *  converting a DateTime.Ticks value (e.g. LastActivityDate). */
export function ticksToMs(ticks: number | null | undefined): number | null {
  if (ticks == null || !Number.isFinite(ticks) || ticks < 0) return null;
  return Math.floor(ticks / TICKS_PER_MS);
}

/** Format a tick count (a duration, NOT a DateTime) as `HH:MM:SS` or
 *  `MM:SS` when under an hour. Returns `null` for nullish / non-finite /
 *  negative input. */
export function ticksToHms(ticks: number | null | undefined): string | null {
  const ms = ticksToMs(ticks);
  if (ms == null) return null;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  // Use absolute values for padding, then re-attach sign so the result is
  // always `[-]MM:SS` or `[-]H:MM:SS` rather than `-50:-48`.
  const sign = totalSec < 0 ? "-" : "";
  return h > 0
    ? `${sign}${Math.abs(h)}:${pad(m)}:${pad(s)}`
    : `${sign}${pad(m)}:${pad(s)}`;
}

// ---------------------------------------------------------------------------
// Public types — just the fields we actually read.
// ---------------------------------------------------------------------------

export interface JellyfinUser {
  Id: string;
  Name: string;
}

export interface JellyfinProviderIds {
  Tmdb?: string | number | null;
  Tvdb?: string | number | null;
  Imdb?: string | number | null;
}

export interface JellyfinBaseItem {
  Id: string;
  Name: string;
  Type?: string; // "Movie" | "Episode" | "Series" | ...
  SeriesName?: string | null;
  IndexNumber?: number | null; // episode number
  ParentIndexNumber?: number | null; // season number
  RunTimeTicks?: number | null;
  ProviderIds?: JellyfinProviderIds | null;
  ProductionYear?: number | null;
  PremiereDate?: string | null;
  Overview?: string | null;
  ImageTags?: { Primary?: string | null } | null;
}

export interface JellyfinNowPlayingItem extends JellyfinBaseItem {
  Type: "Movie" | "Episode" | "Series" | string;
}

export interface JellyfinPlayState {
  PositionTicks?: number | null;
  IsPaused?: boolean | null;
  PlayMethod?: string | null; // "DirectPlay" | "Transcode" | ...
  CanSeek?: boolean | null;
}

export interface JellyfinSession {
  Id: string;
  UserId: string;
  UserName?: string | null;
  Client?: string | null;
  DeviceName?: string | null;
  DeviceId?: string | null;
  NowPlayingItem?: JellyfinNowPlayingItem | null;
  PlayState?: JellyfinPlayState | null;
  LastActivityDate?: string | null; // ISO
  LastPlaybackCheckIn?: string | null;
}

export interface JellyfinResumeItem extends JellyfinBaseItem {
  Type: "Movie" | "Episode" | "Series" | string;
  UserData?: {
    PlaybackPositionTicks?: number | null;
    PlayedPercentage?: number | null;
    IsPaused?: boolean | null;
    Played?: boolean | null;
    LastPlayedDate?: string | null;
  } | null;
}

export interface JellyfinSystemInfo {
  ServerName?: string;
  Version?: string;
  Id?: string;
  ProductName?: string;
  OperatingSystem?: string;
  HasPendingRestart?: boolean;
  HasUpdateAvailable?: boolean;
}

export interface JellyfinAdminUser {
  Id: string;
  Name: string;
  LastActivityDate?: string | null;
  LastLoginDate?: string | null;
  IsAdministrator?: boolean;
  IsHidden?: boolean;
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class JellyfinError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly url: string
  ) {
    super(message);
    this.name = "JellyfinError";
  }
}

/** Collapse a response body into something safe to embed in an error message.
 *  Strips HTML tags, collapses whitespace, truncates. The Jellyfin / Lucky /
 *  Cloudflare proxy sometimes returns a full HTML page on 502/530 — we don't
 *  want to render 4 KB of HTML into a UI error box. */
function stripForError(body: string, maxLen = 120): string {
  return body
    .replace(/<[^>]*>/g, " ") // strip HTML tags
    .replace(/\s+/g, " ") // collapse whitespace
    .trim()
    .slice(0, maxLen);
}

function normalizeBaseUrl(serverUrl: string): string {
  let s = serverUrl.trim();
  if (!s) throw new Error("Jellyfin serverUrl is empty");
  if (!/^https?:\/\//i.test(s)) s = "http://" + s;
  return s.replace(/\/+$/, "");
}

async function jfFetch<T>(
  baseUrl: string,
  apiKey: string,
  path: string,
  timeoutMs = 15_000
): Promise<T> {
  const url = `${normalizeBaseUrl(baseUrl)}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        "X-Emby-Token": apiKey,
        Accept: "application/json",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new JellyfinError(
        `Jellyfin ${path} → ${res.status} ${res.statusText}${body ? `: ${stripForError(body, 120)}` : ""}`,
        res.status,
        url
      );
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof JellyfinError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new JellyfinError(`Jellyfin ${path} timed out after ${timeoutMs}ms`, 0, url);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new JellyfinError(`Jellyfin ${path} failed: ${msg}`, 0, url);
  } finally {
    clearTimeout(timer);
  }
}

/** `GET /Sessions` — returns every active session on the server. */
export async function getActiveSessions(
  serverUrl: string,
  apiKey: string
): Promise<JellyfinSession[]> {
  const res = await jfFetch<JellyfinSession[] | { Sessions?: JellyfinSession[] }>(
    serverUrl,
    apiKey,
    "/Sessions"
  );
  if (Array.isArray(res)) return res;
  return res?.Sessions ?? [];
}

/** `GET /Users/{userId}/Items/Resume` — "Continue Watching" rows.
 *  Jellyfin returns `{ Items: [...], TotalRecordCount: N }`, not a bare array.
 *
 *  `Fields=ProviderIds` is required: without it Resume payloads omit TMDB/IMDB
 *  ids and pull-sync silently skips every item (tmdbIdFromItem → null). */
export async function getResumeItems(
  serverUrl: string,
  apiKey: string,
  userId: string,
  limit = 50
): Promise<JellyfinResumeItem[]> {
  const qs = new URLSearchParams({
    Limit: String(limit),
    Fields: "ProviderIds,UserData",
  });
  const res = await jfFetch<JellyfinResumeItem[] | { Items?: JellyfinResumeItem[] }>(
    serverUrl,
    apiKey,
    `/Users/${encodeURIComponent(userId)}/Items/Resume?${qs.toString()}`
  );
  if (Array.isArray(res)) return res;
  return res?.Items ?? [];
}

/**
 * Recently touched playback rows (`SortBy=DatePlayed`).
 *
 * Resume alone is not enough for the e55ba51 state machine: once a title is
 * finished Emby/Jellyfin typically sets `UserData.Played=true`, clears the
 * position, and **drops it from Resume**. Pull-sync must also read this list
 * or completed watches never become jrakt `WatchHistory` / 「最近」.
 */
export async function getRecentlyPlayedItems(
  serverUrl: string,
  apiKey: string,
  userId: string,
  limit = 50
): Promise<JellyfinResumeItem[]> {
  const qs = new URLSearchParams({
    SortBy: "DatePlayed",
    SortOrder: "Descending",
    Recursive: "true",
    IncludeItemTypes: "Movie,Episode",
    Fields: "ProviderIds,UserData",
    Limit: String(limit),
  });
  const res = await jfFetch<JellyfinResumeItem[] | { Items?: JellyfinResumeItem[] }>(
    serverUrl,
    apiKey,
    `/Users/${encodeURIComponent(userId)}/Items?${qs.toString()}`
  );
  if (Array.isArray(res)) return res;
  return res?.Items ?? [];
}

/** `GET /Users` — used to map username → Jellyfin user id when none is stored. */
export async function getUsers(
  serverUrl: string,
  apiKey: string
): Promise<JellyfinUser[]> {
  return jfFetch<JellyfinUser[]>(serverUrl, apiKey, "/Users");
}

/**
 * Find the Jellyfin user id for the given display name. Returns null if the
 * server has no user with that name. Case-insensitive, trims whitespace.
 */
export async function findUserIdByName(
  serverUrl: string,
  apiKey: string,
  username: string
): Promise<string | null> {
  const users = await getUsers(serverUrl, apiKey);
  const target = username.trim().toLowerCase();
  if (!target) return null;
  const match = users.find((u) => u.Name.trim().toLowerCase() === target);
  return match?.Id ?? null;
}

/** `GET /System/Info/Public` — no auth required. Useful for "is the server up" checks. */
export async function getPublicSystemInfo(
  serverUrl: string
): Promise<JellyfinSystemInfo> {
  return jfFetchPublic<JellyfinSystemInfo>(serverUrl, "/System/Info/Public");
}

/** `GET /System/Info` — requires API key. Returns more detail (OS, update flags, …). */
export async function getSystemInfo(
  serverUrl: string,
  apiKey: string
): Promise<JellyfinSystemInfo> {
  return jfFetch<JellyfinSystemInfo>(serverUrl, apiKey, "/System/Info");
}

/** `GET /Users` with full detail (last activity, is admin, …).
 *  Some Jellyfin versions / endpoints return `{ Users: [...] }`, others return
 *  a top-level array. We accept both. */
export async function getUsersDetailed(
  serverUrl: string,
  apiKey: string
): Promise<JellyfinAdminUser[]> {
  const res = await jfFetch<JellyfinAdminUser[] | { Users?: JellyfinAdminUser[] }>(
    serverUrl,
    apiKey,
    "/Users"
  );
  if (Array.isArray(res)) return res;
  return res?.Users ?? [];
}

/** `GET /Items/Latest?Limit=20` — latest items added to the library.
 *  Jellyfin returns `{ Items: [...] }`, not a bare array. */
export async function getLatestItems(
  serverUrl: string,
  apiKey: string,
  limit = 20
): Promise<JellyfinBaseItem[]> {
  const res = await jfFetch<JellyfinBaseItem[] | { Items?: JellyfinBaseItem[] }>(
    serverUrl,
    apiKey,
    `/Items/Latest?Limit=${limit}`
  );
  if (Array.isArray(res)) return res;
  return res?.Items ?? [];
}

/** `GET /Items/{id}?Fields=ProviderIds` — single library item detail. */
export async function getItemById(
  serverUrl: string,
  apiKey: string,
  itemId: string
): Promise<JellyfinBaseItem | null> {
  if (!itemId) return null;
  try {
    return await jfFetch<JellyfinBaseItem>(
      serverUrl,
      apiKey,
      `/Items/${encodeURIComponent(itemId)}?Fields=ProviderIds`
    );
  } catch {
    return null;
  }
}

/**
 * Recent Movie / Series rows for a Jellyfin user, with ProviderIds so we can
 * build the local library index used by Anticipated badges.
 */
export async function listLibraryItemsWithTmdb(
  serverUrl: string,
  apiKey: string,
  userId: string,
  itemType: "Movie" | "Series",
  limit = 200
): Promise<JellyfinBaseItem[]> {
  const qs = new URLSearchParams({
    Recursive: "true",
    IncludeItemTypes: itemType,
    Fields: "ProviderIds",
    SortBy: "DateCreated",
    SortOrder: "Descending",
    Limit: String(limit),
  });
  const res = await jfFetch<JellyfinBaseItem[] | { Items?: JellyfinBaseItem[] }>(
    serverUrl,
    apiKey,
    `/Users/${encodeURIComponent(userId)}/Items?${qs.toString()}`
  );
  if (Array.isArray(res)) return res;
  return res?.Items ?? [];
}

// Same as `jfFetch` but without the `X-Emby-Token` header — used for the
// unauthenticated /System/Info/Public endpoint.
async function jfFetchPublic<T>(
  baseUrl: string,
  path: string,
  timeoutMs = 15_000
): Promise<T> {
  const url = `${normalizeBaseUrl(baseUrl)}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new JellyfinError(
        `Jellyfin ${path} → ${res.status} ${res.statusText}${body ? `: ${stripForError(body, 120)}` : ""}`,
        res.status,
        url
      );
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof JellyfinError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new JellyfinError(`Jellyfin ${path} timed out after ${timeoutMs}ms`, 0, url);
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new JellyfinError(`Jellyfin ${path} failed: ${msg}`, 0, url);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Read the TMDB id from a Jellyfin base item's ProviderIds. Returns null if
 *  the item is not mapped to TMDB (very common: not every library item is). */
export function tmdbIdFromItem(
  item: JellyfinBaseItem | JellyfinNowPlayingItem | JellyfinResumeItem | null | undefined
): number | null {
  if (!item?.ProviderIds) return null;
  const raw = item.ProviderIds.Tmdb;
  if (raw == null) return null;
  const n = typeof raw === "string" ? parseInt(raw, 10) : raw;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** A session is "actively playing" iff it has a NowPlayingItem AND the play
 *  state reports it's not paused. Paused sessions are not interesting for
 *  the active-pull path; they show up via `/Items/Resume` instead. */
export function isSessionPlaying(s: JellyfinSession): boolean {
  if (!s.NowPlayingItem) return false;
  if (s.PlayState?.IsPaused) return false;
  return true;
}

/** Map a Jellyfin Type to jrakt's mediaType. Episodes are TV; everything
 *  else (including Series, which Jellyfin sometimes surfaces here) falls
 *  back to whatever the TMDB lookup returns. */
export function jellyfinTypeToMediaType(
  jfType: string | undefined
): "movie" | "tv" | null {
  if (!jfType) return null;
  const t = jfType.toLowerCase();
  if (t === "movie") return "movie";
  if (t === "episode" || t === "series") return "tv";
  return null;
}

/**
 * `GET /Items` filtered to a single TMDB id. Jellyfin's `AnyProviderIdEquals`
 * matches TMDB / IMDb / MusicBrainz / etc. — we use it to look up the exact
 * library item that jrakt's TMDB id refers to, so the "▶ Jellyfin" button
 * can deep-link straight to the right `web/index.html#/details?id=…` page.
 *
 * Returns `null` when:
 *   - no Jellyfin items match (movie not in the user's library)
 *   - the call fails (server down / bad key)
 *   - the matched item is missing an Id (extremely defensive — should never happen)
 *
 * `Recursive=false` so we don't scan every episode; we only want the top-level
 * Movie/Series row.
 */
export async function findJellyfinItemByTmdb(
  serverUrl: string,
  apiKey: string,
  tmdbId: number,
  kind: "movie" | "tv"
): Promise<{ id: string; name: string } | null> {
  if (!tmdbId || tmdbId <= 0) return null;
  const qs = new URLSearchParams({
    AnyProviderIdEquals: String(tmdbId),
    Recursive: String(false),
    IncludeItemTypes: kind === "movie" ? "Movie" : "Series",
    Fields: "ProviderIds",
    Limit: "5",
  });
  let res: JellyfinBaseItem[] | { Items?: JellyfinBaseItem[] };
  try {
    res = await jfFetch<JellyfinBaseItem[] | { Items?: JellyfinBaseItem[] }>(
      serverUrl,
      apiKey,
      `/Items?${qs.toString()}`
    );
  } catch {
    return null;
  }
  const items = Array.isArray(res) ? res : res?.Items ?? [];
  // AnyProviderIdEquals is fuzzy (matches TMDB OR IMDb OR ...). For an exact
  // TMDB hit, filter again on the parsed id — Jellyfin occasionally returns
  // a row whose TMDB id is null/empty even when AnyProviderIdEquals matched.
  for (const it of items) {
    if (tmdbIdFromItem(it) === tmdbId && it.Id && it.Name) {
      return { id: it.Id, name: it.Name };
    }
  }
  return null;
}
