# jrakt MCP server

A Model Context Protocol (MCP) server that lets AI agents query your jrakt
data with natural language. The server is a thin wrapper around jrakt's
REST API and runs as a separate stdio process — no direct database
access.

## What is MCP?

[Model Context Protocol](https://modelcontextprotocol.io) is an
open standard (JSON-RPC over stdio/HTTP) for AI agents to call
structured tools. Claude, Cursor, Aider, OpenClaw, and other agentic
clients can natively discover and invoke MCP servers, which makes
MCP the right fit for "let my AI assistant talk to my own data".

## Why jrakt chose MCP

jrakt is a self-hosted media tracker. The user wanted to ask their own
AI assistant things like *"what did I watch last month?"* or *"summarize
my 2026 viewing report"*. MCP is:

- **Structured** — every tool has a typed input/output schema, so the
  model can't go off the rails.
- **Local-first** — the server runs alongside Next.js on the same
  machine, talks to jrakt over HTTP, and never exposes data beyond
  what the bearer token allows.
- **Natively supported** — Claude Desktop, Cursor, OpenClaw, and other
  agentic clients configure MCP servers out of the box.

The alternative — copy-pasting SQL queries into chat — doesn't scale and
doesn't give the model clean tool boundaries. MCP it is.

## Install

The MCP server lives at `mcp-server.ts` at the project root. You have
two ways to run it.

### Dev (tsx — recommended during development)

```bash
cd /path/to/jrakt
JRAKT_URL=http://localhost:3000 \
JRAKT_TOKEN=jkt_xxx... \
pnpm dlx tsx mcp-server.ts
```

or via the npm script:

```bash
JRAKT_URL=http://localhost:3000 JRAKT_TOKEN=jkt_xxx... pnpm run mcp:dev
```

### Prod (compiled)

```bash
cd /path/to/jrakt
pnpm run mcp:build       # outputs dist/mcp-server.js + dist/package.json ({"type":"module"})
JRAKT_URL=… JRAKT_TOKEN=… ./dist/mcp-server.js
```

The compiled `dist/mcp-server.js` is exposed as the `jrakt-mcp` bin
entry, so once compiled globally linked (`npm link` or `npm install -g
/path/to/jrakt`) the server is on `PATH` as `jrakt-mcp`.

## Configure in clients

All clients want the same thing: the command, the args, and the env.

### Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS)

```json
{
  "mcpServers": {
    "jrakt": {
      "command": "pnpm",
      "args": ["dlx", "tsx", "/path/to/jrakt/mcp-server.ts"],
      "env": {
        "JRAKT_URL": "http://localhost:3000",
        "JRAKT_TOKEN": "jkt_xxx..."
      }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "jrakt": {
      "command": "pnpm",
      "args": ["dlx", "tsx", "/path/to/jrakt/mcp-server.ts"],
      "env": {
        "JRAKT_URL": "http://localhost:3000",
        "JRAKT_TOKEN": "jkt_xxx..."
      }
    }
  }
}
```

### OpenClaw / Aider / other

OpenClaw configuration uses the same shape — a `command` plus `env`. Use
`pnpm dlx tsx /path/to/jrakt/mcp-server.ts` for the command and the env
vars below.

## Required environment

| Variable       | Required | Default                   | Notes                                              |
| -------------- | -------- | ------------------------- | -------------------------------------------------- |
| `JRAKT_URL`    | No       | `http://localhost:3000`   | Base URL of your running jrakt instance.           |
| `JRAKT_TOKEN`  | **Yes**  | —                         | SyncToken from Settings → Sync API tokens.        |

Generate the token in **Settings → Sync API tokens → Create token**. Copy
the raw token (it is shown once) and pass it via env. Do not commit it.

## Tools

All tools are JSON-only — they return structured text. The MCP client
(Claude/etc.) is responsible for formatting the answer for the user.

### `jrakt_get_history`

List items from the user's watch history within a date window.

```ts
input: {
  since?: string,        // ISO datetime, default = 30 days ago
  until?: string,        // ISO datetime, default = now
  mediaType?: 'movie' | 'tv',
  limit?: number         // 1..1000, default 100
}
output: {
  items: Array<{
    title: string,
    mediaType: string,
    tmdbId: number,
    watchedAt: string,    // ISO
    rating?: number,      // 1..10
    runtime?: number,     // minutes
    genres?: string[]
  }>,
  count: number
}
```

### `jrakt_get_watchlist`

List items on the user's watchlist.

```ts
input: {
  mediaType?: 'movie' | 'tv',
  limit?: number
}
output: {
  items: Array<{
    title: string,
    tmdbId: number,
    mediaType: string,
    addedAt: string,      // ISO
    status: string        // 'queued' or a ShowStatus value
  }>,
  count: number
}
```

### `jrakt_get_ratings`

List the user's ratings.

```ts
input: {
  minRating?: number,    // 1..10
  since?: string,        // ISO
  limit?: number
}
output: {
  items: Array<{
    title: string,
    tmdbId: number,
    mediaType: string,
    rating: number,       // 1..10
    ratedAt: string       // ISO
  }>,
  count: number
}
```

### `jrakt_get_stats`

Aggregated stats over a window.

```ts
input: {
  period: 'last_30_days' | 'last_quarter' | 'last_year' | 'ytd' | 'all',
  mediaType?: 'movie' | 'tv'
}
output: {
  totalItems: number,
  totalMinutes: number,
  averageRating: number,
  byMonth: Array<{ month: string, count: number, minutes: number }>,
  topGenres: Array<{ genre: string, count: number }>,
  topRated: Array<{ title: string, rating: number, tmdbId: number }>
}
```

### `jrakt_search`

Search TMDB for a movie or show.

```ts
input: {
  query: string,
  mediaType?: 'movie' | 'tv'
}
output: {
  items: Array<{
    tmdbId: number,
    title: string,
    mediaType: string,
    year: number | null,
    posterPath: string | null,
    overview: string
  }>
}
```

### `jrakt_get_detail`

Full TMDB detail for a single title.

```ts
input: {
  tmdbId: number,
  mediaType: 'movie' | 'tv'
}
output: { /* whatever TMDB returns — pass through verbatim */ }
```

### `jrakt_list_lists`

List the user's custom collections.

```ts
input: {}
output: {
  items: Array<{
    id: string,
    name: string,
    description?: string,
    isPublic: boolean,
    itemCount: number,
    updatedAt: string
  }>,
  count: number
}
```

### `jrakt_generate_report`

Structured report for a period. The MCP host (Claude/etc.) turns this
into prose; the server does no LLM work itself.

```ts
input: {
  period: 'YYYY' | 'YYYY-MM' | 'last_30_days' | 'last_year' | 'all',
  mediaType?: 'movie' | 'tv',
  format: 'summary' | 'detailed' | 'narrative'  // accepted for forward-compat
}
output: {
  period: { start: string, end: string },
  totals: { count: number, totalMinutes: number, averageRating: number },
  highlights: string[],
  byMonth?: Array<{ month: string, count: number, minutes: number }>,
  topItems: Array<{ title: string, rating: number, count: number, tmdbId: number }>,
  topGenres: Array<{ genre: string, count: number }>,
  unrated: number,
  comparison?: { vsPriorPeriod: { countDelta: number, minutesDelta: number } }
}
```

## Example prompts

These are the kinds of questions the MCP server is designed to answer:

- *"What movies did I watch last month?"* → `jrakt_get_history` with `since` 30 days ago.
- *"Show me my 2026 watching trends."* → `jrakt_get_stats({ period: 'ytd' })`.
- *"Generate my 2026 annual report."* → `jrakt_generate_report({ period: '2026' })`.
- *"Find me sci-fi movies I rated above 8."* → `jrakt_get_history` + filter
  by `genres contains 'Sci-Fi'` and `rating >= 8` in the prompt layer; or
  `jrakt_search({ query: 'sci-fi' })` followed by per-title ratings.
- *"What's still on my watchlist that I haven't started?"* → `jrakt_get_watchlist`
  filtered to `status === 'queued'`.
- *"Tell me about The Bear."* → `jrakt_search({ query: 'The Bear' })` then
  `jrakt_get_detail({ tmdbId, mediaType: 'tv' })`.

## Security

A few rules worth being explicit about:

- **Token scoping.** Sync tokens are created with `read,write,sync`
  scopes by default. If you only want to use MCP for read-only querying,
  revoke the token and create a new one with `read` only — jrakt does
  not yet expose scope-aware MCP routing, so today a leaked token can
  call any sync endpoint. Treat it like a database password.
- **Network exposure.** jrakt must be reachable from where the MCP
  server runs. Default `JRAKT_URL=http://localhost:3000` assumes the
  MCP server is on the same host as jrakt. If you run the MCP server on
  a different machine, set `JRAKT_URL` to a reachable address — but
  remember that the bearer token is then transmitted over that network,
  so use HTTPS and a reverse proxy in front of jrakt in that case.
- **The MCP server is local-only.** It communicates with the host AI
  client over stdio (or, in future, a local HTTP port). It does not
  accept inbound connections from the network.
- **Never commit `JRAKT_TOKEN`.** Add `.env` to `.gitignore` if it
  isn't already.

## Backed by these REST endpoints

The MCP server doesn't talk to the database directly — every tool is a
thin client over jrakt's `/api/sync/*` routes. The endpoints backing
each tool:

| MCP tool              | jrakt endpoint                              |
| --------------------- | ------------------------------------------- |
| `jrakt_get_history`   | `GET /api/sync/history`                     |
| `jrakt_get_watchlist` | `GET /api/sync/watchlist`                   |
| `jrakt_get_ratings`   | `GET /api/sync/ratings`                     |
| `jrakt_get_stats`     | `GET /api/sync/stats`                       |
| `jrakt_search`        | `GET /api/sync/search`                      |
| `jrakt_get_detail`    | `GET /api/sync/detail`                      |
| `jrakt_list_lists`    | `GET /api/sync/lists`                       |
| `jrakt_generate_report` | `GET /api/sync/report`                    |

All endpoints require `Authorization: Bearer <JRAKT_TOKEN>` and are
rate-limited to 60 requests/min/user.