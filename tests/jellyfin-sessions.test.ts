/**
 * Tests for the "live Jellyfin sessions" feature:
 *   - the new `ticksToHMS` UI formatter
 *   - the `/api/jellyfin/sessions` route serializer (mocks Prisma + the
 *     Jellyfin client)
 *   - the pill's session-rendering code path (string checks only — no
 *     React renderer here; we read the source file as text)
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { ticksToHMS } from "@/components/jellyfin/format-ticks";

// ---------------------------------------------------------------------------
// ticksToHMS
// ---------------------------------------------------------------------------

describe("ticksToHMS (pill formatter)", () => {
  // 1 Jellyfin second = 10,000,000 ticks (100-ns units).
  const TICK_SECOND = 10_000_000;
  const TICKS = {
    zero: 0,
    oneMinute: 60 * TICK_SECOND,
    oneHour: 60 * 60 * TICK_SECOND,
    oneHourOneMinOneSec:
      (60 * 60 + 60 + 1) * TICK_SECOND,
  };

  it("formats 0 ticks as `0:00`", () => {
    expect(ticksToHMS(TICKS.zero)).toBe("0:00");
  });

  it("formats exactly 60 seconds as `1:00` (no hour component)", () => {
    expect(ticksToHMS(TICKS.oneMinute)).toBe("1:00");
  });

  it("formats exactly 1 hour as `1:00:00` (with hour component)", () => {
    expect(ticksToHMS(TICKS.oneHour)).toBe("1:00:00");
  });

  it("formats 1h1m1s as `1:01:01` with zero-padded minutes/seconds", () => {
    expect(ticksToHMS(TICKS.oneHourOneMinOneSec)).toBe("1:01:01");
  });

  it("returns `0:00` for nullish / non-finite / negative input", () => {
    expect(ticksToHMS(null)).toBe("0:00");
    expect(ticksToHMS(undefined)).toBe("0:00");
    expect(ticksToHMS(-1)).toBe("0:00");
    expect(ticksToHMS(Number.NaN)).toBe("0:00");
    expect(ticksToHMS(Number.POSITIVE_INFINITY)).toBe("0:00");
  });
});

// ---------------------------------------------------------------------------
// /api/jellyfin/sessions route serializer
// ---------------------------------------------------------------------------

// Mocks MUST be hoisted before the dynamic import of the route module.
const { prismaMock, clientMock, authRef } = vi.hoisted(() => ({
  prismaMock: {
    jellyfinConnection: {
      findMany: vi.fn(),
    },
  },
  clientMock: {
    getActiveSessions: vi.fn(),
  },
  authRef: { current: { user: { id: "u_test" } } as null | { user: { id: string } } },
}));

vi.mock("@/lib/auth", () => ({
  auth: () => Promise.resolve(authRef.current),
}));

vi.mock("@/lib/db", () => ({ prisma: prismaMock }));

vi.mock("@/lib/jellyfin/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/jellyfin/client")>(
    "@/lib/jellyfin/client"
  );
  return { ...actual, getActiveSessions: clientMock.getActiveSessions };
});

// Late import so the mocks above are wired in.
import { GET } from "@/app/api/jellyfin/sessions/route";

beforeEach(() => {
  authRef.current = { user: { id: "u_test" } };
  vi.clearAllMocks();
});

function jsonOf(res: Response): Promise<unknown> {
  return res.json();
}

describe("GET /api/jellyfin/sessions", () => {
  it("returns { sessions: [] } when not signed in", async () => {
    authRef.current = null;
    prismaMock.jellyfinConnection.findMany.mockResolvedValue([]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await jsonOf(res)).toEqual({ sessions: [] });
  });

  it("returns { sessions: [] } when the user has no enabled connections", async () => {
    prismaMock.jellyfinConnection.findMany.mockResolvedValue([]);
    const res = await GET();
    expect(await jsonOf(res)).toEqual({ sessions: [] });
    expect(clientMock.getActiveSessions).not.toHaveBeenCalled();
  });

  it("flattens NowPlayingItems across multiple connections into one list", async () => {
    prismaMock.jellyfinConnection.findMany.mockResolvedValue([
      {
        id: "c1",
        serverUrl: "https://a.example",
        apiKey: "k1",
        username: "alice",
      },
      {
        id: "c2",
        serverUrl: "https://b.example",
        apiKey: "k2",
        username: "bob",
      },
    ]);
    clientMock.getActiveSessions.mockImplementation(async (serverUrl: string) => {
      if (serverUrl === "https://a.example") {
        return [
          {
            Id: "sess-1",
            UserName: "alice",
            Client: "Jellyfin Web",
            DeviceName: "Laptop",
            NowPlayingItem: {
              Id: "m1",
              Name: "The Matrix",
              Type: "Movie",
              RunTimeTicks: 136_000_000_000, // ~3h46m
            },
            PlayState: {
              PositionTicks: 50_250_000_000, // ~1h23m45s
              IsPaused: false,
            },
            LastActivityDate: "2026-08-07T10:00:00.000Z",
          },
        ];
      }
      return [
        {
          Id: "sess-2",
          UserName: "bob",
          Client: "Jellyfin Mobile",
          DeviceName: "Phone",
          NowPlayingItem: {
            Id: "e1",
            Name: "The Pilot",
            Type: "Episode",
            SeriesName: "Severance",
            ParentIndexNumber: 1,
            IndexNumber: 1,
            RunTimeTicks: 60 * 10_000_000 * 50, // 50 min
          },
          PlayState: {
            PositionTicks: 60 * 10_000_000 * 5, // 5 min
            IsPaused: true,
          },
        },
      ];
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await jsonOf(res)) as { sessions: Record<string, unknown>[] };
    expect(body.sessions).toHaveLength(2);

    const movie = body.sessions.find((s) => s.id === "sess-1");
    expect(movie).toMatchObject({
      id: "sess-1",
      connectionId: "c1",
      serverUrl: "https://a.example",
      username: "alice",
      client: "Jellyfin Web",
      deviceName: "Laptop",
      mediaTitle: "The Matrix",
      mediaType: "Movie",
      seriesName: null,
      seasonNumber: null,
      episodeNumber: null,
      positionTicks: 50_250_000_000,
      runtimeTicks: 136_000_000_000,
      isPaused: false,
      lastActivityDate: "2026-08-07T10:00:00.000Z",
    });

    const episode = body.sessions.find((s) => s.id === "sess-2");
    expect(episode).toMatchObject({
      id: "sess-2",
      connectionId: "c2",
      mediaType: "Episode",
      mediaTitle: "The Pilot",
      seriesName: "Severance",
      seasonNumber: 1,
      episodeNumber: 1,
      isPaused: true,
    });
  });

  it("skips idle sessions (no NowPlayingItem)", async () => {
    prismaMock.jellyfinConnection.findMany.mockResolvedValue([
      { id: "c1", serverUrl: "https://a.example", apiKey: "k1", username: null },
    ]);
    clientMock.getActiveSessions.mockResolvedValue([
      { Id: "idle", UserName: "alice", NowPlayingItem: null },
      {
        Id: "playing",
        UserName: "alice",
        NowPlayingItem: {
          Id: "m1",
          Name: "Inception",
          Type: "Movie",
          RunTimeTicks: 0,
        },
        PlayState: { PositionTicks: 0, IsPaused: false },
      },
    ]);

    const res = await GET();
    const body = (await jsonOf(res)) as { sessions: { id: string }[] };
    expect(body.sessions).toHaveLength(1);
    expect(body.sessions[0].id).toBe("playing");
  });

  it("does not 5xx when one connection throws — others still surface", async () => {
    prismaMock.jellyfinConnection.findMany.mockResolvedValue([
      { id: "c_bad", serverUrl: "https://bad.example", apiKey: "k", username: null },
      { id: "c_good", serverUrl: "https://good.example", apiKey: "k2", username: null },
    ]);
    clientMock.getActiveSessions.mockImplementation(async (serverUrl: string) => {
      if (serverUrl === "https://bad.example") {
        throw new Error("connection refused");
      }
      return [
        {
          Id: "s_ok",
          UserName: "alice",
          NowPlayingItem: {
            Id: "m1",
            Name: "Dune",
            Type: "Movie",
            RunTimeTicks: 100_000_000,
          },
          PlayState: { PositionTicks: 10_000_000, IsPaused: false },
        },
      ];
    });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await jsonOf(res)) as { sessions: { id: string }[] };
    expect(body.sessions.map((s) => s.id)).toEqual(["s_ok"]);
  });

  it("normalizes missing PlayState fields to safe defaults", async () => {
    prismaMock.jellyfinConnection.findMany.mockResolvedValue([
      { id: "c1", serverUrl: "https://a.example", apiKey: "k1", username: null },
    ]);
    clientMock.getActiveSessions.mockResolvedValue([
      {
        Id: "sess-1",
        UserName: null,
        Client: null,
        DeviceName: null,
        NowPlayingItem: {
          Id: "m1",
          Name: "Tenet",
          // no Type, no RunTimeTicks, no SeriesName / episode indices
        },
        // no PlayState at all
        LastActivityDate: null,
      },
    ]);

    const res = await GET();
    const body = (await jsonOf(res)) as {
      sessions: Record<string, unknown>[];
    };
    expect(body.sessions).toHaveLength(1);
    expect(body.sessions[0]).toMatchObject({
      id: "sess-1",
      mediaTitle: "Tenet",
      mediaType: "Unknown",
      seriesName: null,
      seasonNumber: null,
      episodeNumber: null,
      positionTicks: 0,
      runtimeTicks: 0,
      isPaused: false,
      lastActivityDate: null,
      username: null,
      client: null,
      deviceName: null,
    });
  });
});

// ---------------------------------------------------------------------------
// JellyfinStatusPill source — static-string checks for the session code path
// ---------------------------------------------------------------------------

describe("JellyfinStatusPill (source-level)", () => {
  const root = join(__dirname, "..");
  const src = readFileSync(
    join(root, "src/components/jellyfin/jellyfin-status-pill.tsx"),
    "utf8"
  );

  it("polls /api/jellyfin/sessions with an 8s / 30s adaptive interval", () => {
    expect(src).toMatch(/SESSION_POLL_ACTIVE_MS\s*=\s*8_000/);
    expect(src).toMatch(/SESSION_POLL_IDLE_MS\s*=\s*30_000/);
    expect(src).toMatch(/fetch\("\/api\/jellyfin\/sessions"/);
  });

  it("still polls /api/jellyfin/status every 30s (no regression)", () => {
    expect(src).toMatch(/STATUS_POLL_MS\s*=\s*30_000/);
    expect(src).toMatch(/fetch\("\/api\/jellyfin\/status"/);
    expect(src).toMatch(/STALE_AFTER_MS\s*=\s*30\s*\*\s*60\s*\*\s*1000/);
  });

  it("renders a Play icon when the featured session is playing", () => {
    // The Play icon is imported from lucide-react and used inside the
    // featured-row branch (text-emerald-500 for playing sessions).
    expect(src).toMatch(/Play,\s*\n\s*\}\s*from\s*"lucide-react"/);
    expect(src).toMatch(/Play className="h-3 w-3 fill-current text-emerald-500"/);
  });

  it("renders a Pause icon when the featured session is paused", () => {
    expect(src).toMatch(/Pause className="h-3 w-3 fill-current text-muted-foreground"/);
  });

  it("shows an episode label (S{season}E{episode}) for episodes", () => {
    expect(src).toMatch(/jellyfinPillEpisode/);
    expect(src).toMatch(/season:\s*session\.seasonNumber/);
    expect(src).toMatch(/episode:\s*session\.episodeNumber/);
  });

  it("falls back to the legacy last-sync pill when no sessions exist", () => {
    // The legacy dot/icon/text path must still exist untouched.
    expect(src).toMatch(/h-1\.5 w-1\.5 rounded-full/);
    expect(src).toMatch(/\{conn\.lastSyncSessions\s*>\s*0\s*&&\s*tone\s*===\s*"ok"\s*\?\s*\(/);
  });

  it("caps the popup's session list at 3 entries", () => {
    expect(src).toMatch(/MAX_SESSIONS_IN_POPUP\s*=\s*3/);
  });
});

// ---------------------------------------------------------------------------
// format-ticks module exists
// ---------------------------------------------------------------------------

describe("format-ticks module", () => {
  const root = join(__dirname, "..");
  const path = join(root, "src/components/jellyfin/format-ticks.ts");

  it("lives at the expected path and exports ticksToHMS", () => {
    expect(existsSync(path)).toBe(true);
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/export function ticksToHMS/);
  });
});

// ---------------------------------------------------------------------------
// i18n keys for the new pill strings
// ---------------------------------------------------------------------------

describe("jellyfin session i18n keys", () => {
  const root = join(__dirname, "..");
  const zh = readFileSync(join(root, "src/i18n/dictionaries/zh.ts"), "utf8");
  const en = readFileSync(join(root, "src/i18n/dictionaries/en.ts"), "utf8");

  for (const key of [
    "jellyfinPillPlaying",
    "jellyfinPillPaused",
    "jellyfinPillEpisode",
  ]) {
    it(`ships ${key} in both dictionaries`, () => {
      expect(zh).toMatch(new RegExp(key + ":"));
      expect(en).toMatch(new RegExp(key + ":"));
    });
  }
});
