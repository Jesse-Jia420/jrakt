/**
 * Tests for the /settings/jellyfin "Test connection" path.
 *
 * The server action (`testJellyfin` in src/app/(app)/settings/jellyfin/actions.ts)
 * probes three endpoints and returns a structured per-endpoint result. We mock
 * the Jellyfin HTTP client so the test runs without a live server, then call
 * the action directly.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";

// --- Mocks ------------------------------------------------------------------

const { clientMock, signedInRef } = vi.hoisted(() => ({
  clientMock: {
    getPublicSystemInfo: vi.fn(),
    getSystemInfo: vi.fn(),
    getUsers: vi.fn(),
    getActiveSessions: vi.fn(),
    JellyfinError: class JellyfinError extends Error {
      constructor(
        message: string,
        public status: number,
        public url: string
      ) {
        super(message);
        this.name = "JellyfinError";
      }
    },
  },
  signedInRef: { current: true },
}));

vi.mock("@/lib/auth", () => ({
  auth: () =>
    Promise.resolve(signedInRef.current ? { user: { id: "u_test" } } : null),
}));

vi.mock("@/lib/jellyfin/client", () => clientMock);

// `use server` modules export plain async functions; importing them is fine in
// Vitest because we mocked the network underneath.
import { testJellyfin } from "@/app/(app)/settings/jellyfin/actions";

// --- Helpers ----------------------------------------------------------------

function setSignedIn(value: boolean) {
  signedInRef.current = value;
}

const PUBLIC = { ServerName: "Jellyfin", Version: "10.9.7" };
const SYSTEM = { Version: "10.9.7", OperatingSystem: "Linux" };
const USERS = [{ Id: "u1", Name: "alice" }, { Id: "u2", Name: "bob" }];

function mockHappyPath() {
  clientMock.getPublicSystemInfo.mockResolvedValue(PUBLIC);
  clientMock.getSystemInfo.mockResolvedValue(SYSTEM);
  clientMock.getUsers.mockResolvedValue(USERS);
  clientMock.getActiveSessions.mockResolvedValue([]);
}

function mockUpstreamDown() {
  const { JellyfinError } = clientMock;
  const err502 = new JellyfinError(
    "Jellyfin /Users → 502 Bad Gateway: ...",
    502,
    "https://example/"
  );
  clientMock.getPublicSystemInfo.mockRejectedValue(err502);
  clientMock.getSystemInfo.mockRejectedValue(err502);
  clientMock.getUsers.mockRejectedValue(err502);
  clientMock.getActiveSessions.mockRejectedValue(err502);
}

function mockAuthFailed() {
  const { JellyfinError } = clientMock;
  const err401 = new JellyfinError(
    "Jellyfin /System/Info → 401",
    401,
    "https://example/"
  );
  // /System/Info/Public is unauthed and still works
  clientMock.getPublicSystemInfo.mockResolvedValue(PUBLIC);
  clientMock.getSystemInfo.mockRejectedValue(err401);
  clientMock.getUsers.mockRejectedValue(err401);
  clientMock.getActiveSessions.mockRejectedValue(err401);
}

beforeEach(() => {
  setSignedIn(true);
  vi.clearAllMocks();
});

// --- Tests ------------------------------------------------------------------

describe("testJellyfin", () => {
  it("rejects when not signed in", async () => {
    setSignedIn(false);
    const r = await testJellyfin("https://jellyfin.example", "key");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Not signed in/i);
  });

  it("rejects empty API key without making network calls", async () => {
    const r = await testJellyfin("https://jellyfin.example", "");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/API key/i);
    expect(clientMock.getPublicSystemInfo).not.toHaveBeenCalled();
    expect(clientMock.getSystemInfo).not.toHaveBeenCalled();
    expect(clientMock.getUsers).not.toHaveBeenCalled();
  });

  it("rejects an empty URL", async () => {
    const r = await testJellyfin("", "somekey");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/URL|hostname/i);
  });

  it("returns ok=true with per-endpoint summaries when everything works", async () => {
    mockHappyPath();
    const r = await testJellyfin("https://jellyfin.example", "goodkey");
    expect(r.ok).toBe(true);
    expect(r.public.ok).toBe(true);
    expect(r.public.status).toBe(200);
    expect(r.public.summary).toMatch(/Jellyfin/);
    expect(r.system.ok).toBe(true);
    expect(r.system.summary).toMatch(/10\.9\.7/);
    expect(r.usersEndpoint.ok).toBe(true);
    expect(r.usersEndpoint.summary).toMatch(/2 users/);
    expect(r.users).toHaveLength(2);
    expect(r.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  it("treats 502 upstream-proxy failures as not-ok and surfaces the status", async () => {
    mockUpstreamDown();
    const r = await testJellyfin("https://jellyfin.example", "goodkey");
    expect(r.ok).toBe(false);
    expect(r.public.ok).toBe(false);
    expect(r.public.status).toBe(502);
    expect(r.public.error).toMatch(/502|upstream|proxy/i);
    expect(r.system.ok).toBe(false);
    expect(r.system.error).toMatch(/502|upstream|proxy/i);
    expect(r.usersEndpoint.ok).toBe(false);
    expect(r.usersEndpoint.error).toMatch(/502|upstream|proxy/i);
  });

  it("flags auth failure with a friendly message", async () => {
    mockAuthFailed();
    const r = await testJellyfin("https://jellyfin.example", "badkey");
    expect(r.ok).toBe(false);
    // Public info still works (no auth needed)
    expect(r.public.ok).toBe(true);
    // Authed endpoints fail with our friendly 401 message
    expect(r.system.ok).toBe(false);
    expect(r.system.error).toMatch(/authentication failed|401/i);
    expect(r.usersEndpoint.ok).toBe(false);
    expect(r.usersEndpoint.error).toMatch(/authentication failed|401/i);
  });

  it("prepends http:// if the user omitted the scheme", async () => {
    mockHappyPath();
    const r = await testJellyfin("jellyfin.example", "goodkey");
    expect(r.ok).toBe(true);
    expect(clientMock.getPublicSystemInfo).toHaveBeenCalledWith(
      "http://jellyfin.example",
    );
  });

  it("strips trailing slashes from the URL", async () => {
    mockHappyPath();
    await testJellyfin("https://jellyfin.example///", "goodkey");
    expect(clientMock.getPublicSystemInfo).toHaveBeenCalledWith(
      "https://jellyfin.example",
    );
  });
});