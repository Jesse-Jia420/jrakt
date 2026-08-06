#!/usr/bin/env node
/**
 * jrakt MCP server.
 *
 * A stdio MCP server that exposes jrakt's data through 8 tools backed by
 * jrakt's REST API. jrakt is self-hosted, so the MCP server runs alongside
 * Next.js and talks to it over HTTP — no direct DB access from here.
 *
 * Required env:
 *   JRAKT_URL    Base URL of the jrakt instance (default http://localhost:3000).
 *   JRAKT_TOKEN  SyncToken (see jrakt Settings → Sync API tokens).
 *
 * Run with tsx for dev:
 *   pnpm dlx tsx mcp-server.ts
 *
 * Or compile and invoke:
 *   npm run mcp:build && ./dist/mcp-server.js
 *
 * Implementation note: this uses the lower-level `Server` + `setRequestHandler`
 * API rather than `McpServer.tool()` because the SDK's zod-compat types
 * require `zod >= 3.25`, while jrakt pins `zod@3.23.8`. The Server class
 * itself doesn't pull in any project-side zod types, so the version skew
 * doesn't matter.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const JRAKT_URL = (process.env.JRAKT_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const JRAKT_TOKEN = process.env.JRAKT_TOKEN ?? "";

if (!JRAKT_TOKEN) {
  console.error(
    "[jrakt-mcp] JRAKT_TOKEN is not set. Generate a token in jrakt Settings → Sync API tokens " +
      "and pass it via the environment. See docs/mcp-server.md."
  );
  // Don't exit — let the failure surface as an MCP error rather than a crash loop.
}

// ---------------------------------------------------------------------------
// jrakt HTTP client
// ---------------------------------------------------------------------------

type JraktFetchOpts = { query?: Record<string, string | number | undefined> };

async function jraktGet<T>(path: string, opts: JraktFetchOpts = {}): Promise<T> {
  if (!JRAKT_TOKEN) {
    throw new Error("JRAKT_TOKEN is not configured");
  }
  const url = new URL(`${JRAKT_URL}${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && `${v}` !== "") {
      url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${JRAKT_TOKEN}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    let body = "";
    try {
      body = await res.text();
    } catch {
      /* ignore */
    }
    throw new Error(`jrakt ${path} → ${res.status} ${res.statusText} ${body}`.trim());
  }
  return (await res.json()) as T;
}

/**
 * POST a JSON body to a jrakt REST route. Used by the write tools; same
 * auth + error-shape contract as jraktGet.
 */
async function jraktPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  if (!JRAKT_TOKEN) {
    throw new Error("JRAKT_TOKEN is not configured");
  }
  const url = `${JRAKT_URL}${path}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${JRAKT_TOKEN}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let text = "";
    try {
      text = await res.text();
    } catch {
      /* ignore */
    }
    throw new Error(`jrakt ${path} → ${res.status} ${res.statusText} ${text}`.trim());
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------
//
// Each tool has:
//   - name
//   - description
//   - inputSchema: a JSON Schema describing the tool's input arguments
//   - handler: (args: Record<string, unknown>) => unknown — produces the
//     response payload (will be wrapped in MCP's `{ content: [{type:"text",
//     text: JSON.stringify(payload)}] }` envelope).
//
// v2 source routing: search/detail/history/watchlist/stats/ratings accept
// `mediaType` from the v2 enum (movie/tv + anime/manga/book + game if IGDB
// is wired up). The REST API behind each tool is responsible for routing
// to the right source — TMDB for movie/tv, AniList for anime/manga,
// OpenLibrary for books, IGDB for games.

type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>;

interface ToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties?: Record<string, unknown>;
    required?: string[];
  };
  handler: ToolHandler;
}

function textResult(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
}

// v2 media-type enum. `game` is included for forward compatibility with the
// IGDB-backed game integration. The REST endpoints handle each value;
// `mediaType=game` paths require IGDB_CLIENT_ID / IGDB_CLIENT_SECRET env
// vars to return data (otherwise search returns [] and detail returns 501).
const MEDIA_TYPE_VALUES = ["movie", "tv", "anime", "manga", "book", "game"];

const TOOLS: ToolDef[] = [
  // -----------------------------------------------------------------------
  {
    name: "jrakt_get_history",
    description:
      "List items from the user's watch history within a date window. " +
      "When mediaType is omitted, the response is a cross-type feed " +
      "covering movie, tv, anime (EpisodeProgress seasonNumber=0), " +
      "manga (MangaProgress), book (BookProgress) and game (GameProgress) — " +
      "each row tagged with a `kind` ('movie_watched' | 'tv_episode' | " +
      "'anime_episode' | 'manga_chapter' | 'book_progress' | " +
      "'game_progress'). Pass mediaType=movie|tv|anime|manga|book|game to " +
      "restrict to a single type.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "string", format: "date-time", description: "ISO datetime; default = 30 days ago." },
        until: { type: "string", format: "date-time", description: "ISO datetime; default = now." },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description:
            "Filter by media type. movie/tv via WatchHistory, anime via " +
            "EpisodeProgress (seasonNumber=0), manga via MangaProgress, " +
            "book via BookProgress, game via GameProgress. Omit to receive " +
            "a cross-type feed across all six types.",
        },
        limit: { type: "integer", minimum: 1, maximum: 1000, default: 100, description: "Max rows to return." },
      },
    },
    handler: async (args) => {
      const since =
        (args.since as string | undefined) ??
        new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const until = (args.until as string | undefined) ?? new Date().toISOString();
      const mediaType = args.mediaType as string | undefined;
      const limit = (args.limit as number | undefined) ?? 100;
      return jraktGet("/api/sync/history", {
        query: { since, until, mediaType, limit },
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_get_watchlist",
    description: "List items on the user's watchlist.",
    inputSchema: {
      type: "object",
      properties: {
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Filter by media type (movie/tv/anime/manga/book/game).",
        },
        limit: { type: "integer", minimum: 1, maximum: 1000, default: 100, description: "Max rows to return." },
      },
    },
    handler: async (args) => {
      return jraktGet("/api/sync/watchlist", {
        query: { mediaType: args.mediaType as string | undefined, limit: (args.limit as number | undefined) ?? 100 },
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_get_ratings",
    description:
      "List the user's ratings, optionally filtered by minimum score, recency, " +
      "or media type (movie/tv/anime/manga/book/game).",
    inputSchema: {
      type: "object",
      properties: {
        minRating: { type: "integer", minimum: 1, maximum: 10, description: "Minimum score (1–10)." },
        since: { type: "string", format: "date-time", description: "Only ratings made on or after this date." },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Restrict the listing to one media type (movie/tv/anime/manga/book/game).",
        },
        limit: { type: "integer", minimum: 1, maximum: 1000, default: 100, description: "Max rows to return." },
      },
    },
    handler: async (args) => {
      return jraktGet("/api/sync/ratings", {
        query: {
          minRating: args.minRating as number | undefined,
          since: args.since as string | undefined,
          mediaType: args.mediaType as string | undefined,
          limit: (args.limit as number | undefined) ?? 100,
        },
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_get_stats",
    description:
      "Aggregate watch stats for a time window: total items, total minutes, " +
      "average rating, breakdown by month, top genres, top rated titles. " +
      "When mediaType is omitted, the response aggregates across all six " +
      "media types — totalItems / totalMinutes / averageRating.byType are " +
      "keyed by movie|tv|anime|manga|book|game, and byMonth carries a " +
      "byType breakdown per month. Pass mediaType=movie|tv|anime|manga|" +
      "book|game to restrict to a single type (legacy flat shape).",
    inputSchema: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: ["last_30_days", "last_quarter", "last_year", "ytd", "all"],
          default: "all",
          description: "Time window to compute stats over.",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description:
            "Filter by media type. anime uses EpisodeProgress, manga uses " +
            "MangaProgress, book uses BookProgress, game uses GameProgress. " +
            "Omit for a cross-type aggregate.",
        },
      },
    },
    handler: async (args) => {
      return jraktGet("/api/sync/stats", {
        query: {
          period: (args.period as string | undefined) ?? "all",
          mediaType: args.mediaType as string | undefined,
        },
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_search",
    description:
      "Search across media types. Movie/tv go through TMDB, anime/manga " +
      "through AniList, books through OpenLibrary. Returns title, year, and " +
      "overview for each hit. Each item carries a `source` field (" +
      "'tmdb' | 'anilist' | 'openlibrary') and a `sourceId` string.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", minLength: 1, description: "Search text." },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description:
            "Restrict the search to one type (movie/tv via TMDB, " +
            "anime/manga via AniList, book via OpenLibrary).",
        },
      },
    },
    handler: async (args) => {
      return jraktGet("/api/sync/search", {
        query: {
          q: args.query as string,
          mediaType: args.mediaType as string | undefined,
        },
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_get_detail",
    description:
      "Get full detail for any media item. tmdbId for movies/tv, anilistId " +
      "for anime/manga, openlibraryWorkKey for books (e.g. 'OL45804W'), " +
      "igdbId for games. Pass the id as the `id` string and pair it with " +
      "the right mediaType.",
    inputSchema: {
      type: "object",
      required: ["id", "mediaType"],
      properties: {
        id: {
          type: "string",
          minLength: 1,
          description:
            "Source-specific id. Numeric TMDB id for movie/tv, AniList id " +
            "for anime/manga, OpenLibrary work key (e.g. 'OL45804W') for " +
            "books, IGDB id for games.",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Media type — drives source routing.",
        },
      },
    },
    handler: async (args) => {
      const id = args.id as string;
      const mediaType = args.mediaType as string;
      // For backward compatibility, the REST endpoint still accepts the
      // legacy `tmdbId` query param when mediaType is movie/tv. For all
      // other media types we use the new `id`/`source` shape.
      if (mediaType === "movie" || mediaType === "tv") {
        return jraktGet("/api/sync/detail", {
          query: { tmdbId: id, mediaType },
        });
      }
      return jraktGet("/api/sync/detail", {
        query: { id, mediaType },
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_list_lists",
    description: "List the user's custom collections with their item counts.",
    inputSchema: { type: "object", properties: {} },
    handler: async () => jraktGet("/api/sync/lists"),
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_generate_report",
    description:
      "Produce a structured report for a period (year, month, last_30_days, " +
      "last_year, all). Returns totals, by-month breakdown, top items, top " +
      "genres, unrated count, and a comparison vs. the prior period of the " +
      "same length. The MCP host (Claude/etc.) is responsible for " +
      "converting the structured output into prose.",
    inputSchema: {
      type: "object",
      properties: {
        period: {
          oneOf: [
            { type: "string", pattern: "^\\d{4}$", description: "YYYY — calendar year" },
            { type: "string", pattern: "^\\d{4}-\\d{2}$", description: "YYYY-MM — calendar month" },
            { type: "string", enum: ["last_30_days", "last_year", "all"] },
          ],
          default: "all",
          description: "'YYYY', 'YYYY-MM', 'last_30_days', 'last_year', or 'all'.",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Filter by media type.",
        },
        format: {
          type: "string",
          enum: ["summary", "detailed", "narrative"],
          default: "summary",
          description: "Output shape; all formats currently return the same structured data.",
        },
      },
    },
    handler: async (args) => {
      return jraktGet("/api/sync/report", {
        query: {
          period: (args.period as string | undefined) ?? "all",
          mediaType: args.mediaType as string | undefined,
          format: (args.format as string | undefined) ?? "summary",
        },
      });
    },
  },

  // =======================================================================
  // Write tools
  // =======================================================================
  //
  // Every write tool covers all six media types (movie, tv, anime, manga,
  // book, game) and their respective data sources (TMDB, AniList,
  // OpenLibrary, IGDB). The `mediaType` + `source` pair is the v2 dispatch
  // key — see src/lib/media.ts for the helper that resolves a
  // (source, sourceId) tuple to a local MediaItem.
  //
  // All write routes require a JRAKT_TOKEN whose underlying SyncToken has
  // the `write` scope (current tokens ship with `read,write,sync`).

  // -----------------------------------------------------------------------
  {
    name: "jrakt_delete_history_entry",
    description:
      "Delete a single entry from the user's watch history by its id. " +
      "Idempotent — deleting a non-existent id (or an id that doesn't " +
      "belong to the user) returns 404, not an error. Use this when the " +
      "user says 'remove that one entry', 'clear the 9pm Odyssey entry', " +
      "etc. For bulk cleanup of duplicate Trakt imports use " +
      "jrakt_dedupe_history instead. Supports all 6 media types " +
      "(movie, tv, anime, manga, book, game) and their respective data " +
      "sources (TMDB, AniList, OpenLibrary, IGDB).",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: {
          type: "string",
          minLength: 1,
          description: "The WatchHistory row id (returned by jrakt_get_history).",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/history/delete", { id: args.id as string });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_dedupe_history",
    description:
      "Deduplicate the user's WatchHistory rows. Default mode " +
      "(fuzzyWindowMinutes=0) groups by (mediaItemId, watchedAt) and " +
      "keeps the row with the smallest id; deletes the rest. Fuzzy mode " +
      "(fuzzyWindowMinutes>0) treats any two rows for the same media as " +
      "duplicates when their watchedAt is within ±fuzzyWindowMinutes — " +
      "useful for Trakt imports where the same rewatch arrives with " +
      "slightly different timestamps. Returns `{ removed, kept, removedIds, " +
      "keptSample, dryRun, fuzzyWindowMinutes }`. Always run with dryRun=true " +
      "first to preview, then call again with dryRun=false (or omitted) " +
      "to commit. Supports all 6 media types (movie, tv, anime, manga, " +
      "book, game) and their respective data sources (TMDB, AniList, " +
      "OpenLibrary, IGDB).",
    inputSchema: {
      type: "object",
      properties: {
        dryRun: {
          type: "boolean",
          default: true,
          description: "When true, don't delete anything; just report what would be removed.",
        },
        fuzzyWindowMinutes: {
          type: "integer",
          minimum: 0,
          maximum: 1440,
          default: 0,
          description:
            "If > 0, treat rows of the same media as duplicates when their " +
            "watchedAt is within ±fuzzyWindowMinutes of a kept anchor.",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/history/dedupe", {
        dryRun: args.dryRun as boolean | undefined,
        fuzzyWindowMinutes: args.fuzzyWindowMinutes as number | undefined,
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_upsert_rating",
    description:
      "Upsert a rating (1–10) for any media item the user has logged. " +
      "Creates or updates the (userId, mediaItemId) row; returns the " +
      "rating id. If the MediaItem isn't cached locally it's upserted as " +
      "a placeholder; open the detail page to fetch full metadata. " +
      "source must match mediaType: tmdb→{movie,tv}, anilist→{anime,manga}, " +
      "openlibrary→book, igdb→game, manual→any. Supports all 6 media " +
      "types (movie, tv, anime, manga, book, game) and their respective " +
      "data sources (TMDB, AniList, OpenLibrary, IGDB).",
    inputSchema: {
      type: "object",
      required: ["source", "sourceId", "mediaType", "score"],
      properties: {
        source: {
          type: "string",
          enum: ["tmdb", "anilist", "openlibrary", "igdb", "manual"],
          description: "Which data source the sourceId belongs to.",
        },
        sourceId: {
          type: "string",
          minLength: 1,
          description: "Source-specific id (e.g. TMDB 550, AniList 21, OpenLibrary 'OL45804W').",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Media type — must be compatible with `source`.",
        },
        score: {
          type: "integer",
          minimum: 1,
          maximum: 10,
          description: "Rating score from 1 to 10.",
        },
        watchedAt: {
          type: "string",
          format: "date-time",
          description: "Optional ISO datetime; defaults to now().",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/ratings/upsert", {
        source: args.source as string,
        sourceId: args.sourceId as string,
        mediaType: args.mediaType as string,
        score: args.score as number,
        watchedAt: args.watchedAt as string | undefined,
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_mark_watched",
    description:
      "Append a WatchHistory row for a movie or tv item the user just " +
      "finished. If the MediaItem isn't cached locally it's upserted as " +
      "a placeholder. Currently supports mediaType=movie|tv (other types " +
      "have richer progress flows — episode/chapter/page — and aren't " +
      "covered by 'mark watched' semantics). Source must be 'tmdb'. " +
      "Supports all 6 media types (movie, tv, anime, manga, book, game) " +
      "and their respective data sources (TMDB, AniList, OpenLibrary, " +
      "IGDB) — though anime/manga/book/game will return 400 with a hint.",
    inputSchema: {
      type: "object",
      required: ["source", "sourceId", "mediaType"],
      properties: {
        source: {
          type: "string",
          enum: ["tmdb", "anilist", "openlibrary", "igdb", "manual"],
          description: "Currently only 'tmdb' is accepted for movie/tv mark-watched.",
        },
        sourceId: {
          type: "string",
          minLength: 1,
          description: "TMDB id (string form accepted for consistency).",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "movie | tv for now; other types return 400.",
        },
        watchedAt: {
          type: "string",
          format: "date-time",
          description: "Optional ISO datetime; defaults to now().",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/history/mark-watched", {
        source: args.source as string,
        sourceId: args.sourceId as string,
        mediaType: args.mediaType as string,
        watchedAt: args.watchedAt as string | undefined,
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_add_to_watchlist",
    description:
      "Add an item to the user's default watchlist for the given " +
      "mediaType. After the watchlist-unification migration, the " +
      "default watchlist is a CustomList with isDefault=true (e.g. " +
      "\"Movies: Watchlist\") — adding here creates a ListEntry on that " +
      "list. Idempotent: re-adding the same item is a no-op. Supports " +
      "all 6 media types (movie, tv, anime, manga, book, game) and " +
      "their respective data sources (TMDB, AniList, OpenLibrary, IGDB).",
    inputSchema: {
      type: "object",
      required: ["source", "sourceId", "mediaType"],
      properties: {
        source: {
          type: "string",
          enum: ["tmdb", "anilist", "openlibrary", "igdb", "manual"],
          description: "Which data source the sourceId belongs to.",
        },
        sourceId: {
          type: "string",
          minLength: 1,
          description: "Source-specific id (TMDB id, AniList id, OpenLibrary work key, IGDB id).",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Determines which default list the entry lands on.",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/watchlist/add", {
        source: args.source as string,
        sourceId: args.sourceId as string,
        mediaType: args.mediaType as string,
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_remove_from_watchlist",
    description:
      "Remove an item from the user's default watchlist for the given " +
      "mediaType. Idempotent: removing an item that isn't on the list " +
      "returns `{ removed: 0 }` and is not an error. Returns 404 when " +
      "the MediaItem isn't cached locally (the FK can't be resolved). " +
      "Supports all 6 media types (movie, tv, anime, manga, book, game) " +
      "and their respective data sources (TMDB, AniList, OpenLibrary, " +
      "IGDB).",
    inputSchema: {
      type: "object",
      required: ["source", "sourceId", "mediaType"],
      properties: {
        source: {
          type: "string",
          enum: ["tmdb", "anilist", "openlibrary", "igdb", "manual"],
          description: "Which data source the sourceId belongs to.",
        },
        sourceId: {
          type: "string",
          minLength: 1,
          description: "Source-specific id.",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Determines which default list the entry is removed from.",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/watchlist/remove", {
        source: args.source as string,
        sourceId: args.sourceId as string,
        mediaType: args.mediaType as string,
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_create_list",
    description:
      "Create a new custom list. The CustomList row is keyed on " +
      "(userId, name) — duplicate names return 409. `mediaType` is " +
      "metadata only; CustomList doesn't carry a media type column but " +
      "every write tool asks for one for parity. Use jrakt_add_to_list to " +
      "add items after creation. Supports all 6 media types (movie, tv, " +
      "anime, manga, book, game) and their respective data sources " +
      "(TMDB, AniList, OpenLibrary, IGDB) when adding items.",
    inputSchema: {
      type: "object",
      required: ["name", "mediaType"],
      properties: {
        name: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "List name. Must be unique within the user's lists.",
        },
        description: {
          type: "string",
          maxLength: 500,
          description: "Optional description.",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Primary media type for the list (metadata only).",
        },
        isPublic: {
          type: "boolean",
          default: false,
          description: "Whether the list is publicly viewable via /lists/public/{id}.",
        },
      },
    },
    handler: async (args) => {
      return jraktPost("/api/sync/lists/create", {
        name: args.name as string,
        description: args.description as string | undefined,
        mediaType: args.mediaType as string,
        isPublic: args.isPublic as boolean | undefined,
      });
    },
  },

  // -----------------------------------------------------------------------
  {
    name: "jrakt_add_to_list",
    description:
      "Add a media item to a specific custom list by id. The list must " +
      "belong to the authenticated user — calling with another user's " +
      "listId returns 404. Idempotent: re-adding the same item is a " +
      "no-op (the (customListId, mediaItemId) unique constraint covers " +
      "this). Use jrakt_create_list first if you don't have a listId. " +
      "Supports all 6 media types (movie, tv, anime, manga, book, game) " +
      "and their respective data sources (TMDB, AniList, OpenLibrary, " +
      "IGDB).",
    inputSchema: {
      type: "object",
      required: ["listId", "source", "sourceId", "mediaType"],
      properties: {
        listId: {
          type: "string",
          minLength: 1,
          description: "The CustomList id (returned by jrakt_create_list or jrakt_list_lists).",
        },
        source: {
          type: "string",
          enum: ["tmdb", "anilist", "openlibrary", "igdb", "manual"],
          description: "Which data source the sourceId belongs to.",
        },
        sourceId: {
          type: "string",
          minLength: 1,
          description: "Source-specific id.",
        },
        mediaType: {
          type: "string",
          enum: MEDIA_TYPE_VALUES,
          description: "Media type — used to resolve to a local MediaItem.",
        },
      },
    },
    handler: async (args) => {
      const listId = args.listId as string;
      return jraktPost(`/api/sync/lists/${encodeURIComponent(listId)}/add`, {
        source: args.source as string,
        sourceId: args.sourceId as string,
        mediaType: args.mediaType as string,
      });
    },
  },
];

// ---------------------------------------------------------------------------
// Server bootstrap
// ---------------------------------------------------------------------------

const server = new Server(
  { name: "jrakt-mcp", version: "0.1.0" },
  {
    capabilities: { tools: {} },
    instructions:
      "jrakt is a self-hosted media tracker for movies, TV shows, anime, " +
      "manga, books, and (optionally) games. Read tools return structured " +
      "data from your watch history, ratings, watchlist, and lists across " +
      "all media types. Write tools (jrakt_delete_history_entry, " +
      "jrakt_dedupe_history, jrakt_upsert_rating, jrakt_mark_watched, " +
      "jrakt_add_to_watchlist, jrakt_remove_from_watchlist, " +
      "jrakt_create_list, jrakt_add_to_list) mutate the user's library — " +
      "always preview destructive operations (e.g. jrakt_dedupe_history " +
      "with dryRun=true) before committing. Chain tools together for " +
      "richer answers (e.g. call jrakt_get_history to find a title, then " +
      "jrakt_get_detail for more context). Use jrakt_generate_report for " +
      "high-level summaries; the structured output is meant to be narrated " +
      "by the host LLM, not consumed as-is by the user. When the user " +
      "mentions anime/manga use mediaType='anime'|'manga'; for books use " +
      "mediaType='book'; for movies/TV keep mediaType='movie'|'tv'.",
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
  })),
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: rawArgs } = request.params;
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) {
    return {
      content: [{ type: "text" as const, text: `Unknown tool: ${name}` }],
      isError: true,
    };
  }
  const args = (rawArgs ?? {}) as Record<string, unknown>;
  try {
    const payload = await tool.handler(args);
    return textResult(payload);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text" as const, text: `Error: ${msg}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout must remain clean for JSON-RPC framing.
  console.error("[jrakt-mcp] connected; talking to " + JRAKT_URL);
}

main().catch((err) => {
  console.error("[jrakt-mcp] fatal:", err);
  process.exit(1);
});