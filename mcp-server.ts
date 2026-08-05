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
      "manga, books, and (optionally) games. Tools return structured data " +
      "from your watch history, ratings, watchlist, and lists across all " +
      "media types. Chain tools together for richer answers (e.g. call " +
      "jrakt_get_history to find a title, then jrakt_get_detail for more " +
      "context). Use jrakt_generate_report for high-level summaries; the " +
      "structured output is meant to be narrated by the host LLM, not " +
      "consumed as-is by the user. When the user mentions anime/manga " +
      "use mediaType='anime'|'manga'; for books use mediaType='book'; for " +
      "movies/TV keep mediaType='movie'|'tv'.",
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