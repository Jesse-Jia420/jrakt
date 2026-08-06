/**
 * Tests for the `/history` delete-from-timeline server action
 * (`deleteHistoryEntry` in src/app/(app)/actions.ts).
 *
 * The action guards against:
 *   - missing session  → throws "Not signed in"
 *   - row not found    → throws Error("not_found")
 *   - row owned by another user → throws Error("not_found")
 *
 * On success it calls `prisma.watchHistory.delete({ where: { id } })`
 * and then `revalidatePath("/history")`.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// --- Mocks ------------------------------------------------------------------
//
// Hoisted state so the mocks can read/write it without timing issues.
const state = vi.hoisted(() => ({
  signedIn: true,
  signedInUserId: "u1",
  rows: new Map<string, { id: string; userId: string }>([
    ["h1", { id: "h1", userId: "u1" }],
    ["h2", { id: "h2", userId: "someone-else" }],
  ]),
  deleted: [] as Array<{ where: { id: string } }>,
  revalidateCalls: [] as string[],
}));

vi.mock("@/lib/auth", () => ({
  auth: () =>
    Promise.resolve(
      state.signedIn ? { user: { id: state.signedInUserId } } : null
    ),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    watchHistory: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        return state.rows.get(where.id) ?? null;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        state.deleted.push({ where });
        state.rows.delete(where.id);
        return { id: where.id };
      }),
    },
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => {
    state.revalidateCalls.push(path);
  },
}));

// Now import the action under test. The `use server` directive is a no-op
// outside of Next's RSC bundler — we just exercise the exported async
// function directly.
import { deleteHistoryEntry } from "@/app/(app)/actions";

// --- Helpers ----------------------------------------------------------------

beforeEach(() => {
  state.signedIn = true;
  state.signedInUserId = "u1";
  state.rows.clear();
  state.rows.set("h1", { id: "h1", userId: "u1" });
  state.rows.set("h2", { id: "h2", userId: "someone-else" });
  state.deleted.length = 0;
  state.revalidateCalls.length = 0;
});

// --- Tests ------------------------------------------------------------------

describe("deleteHistoryEntry (server action)", () => {
  it("deletes the row and revalidates /history on the happy path", async () => {
    await expect(deleteHistoryEntry({ id: "h1" })).resolves.toBeUndefined();

    expect(state.deleted).toEqual([{ where: { id: "h1" } }]);
    expect(state.revalidateCalls).toEqual(["/history"]);
  });

  it("throws 'not_found' when the row does not exist", async () => {
    await expect(deleteHistoryEntry({ id: "missing" })).rejects.toThrow(
      /not_found/
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("throws 'not_found' (and does NOT delete) when the row belongs to another user", async () => {
    await expect(deleteHistoryEntry({ id: "h2" })).rejects.toThrow(
      /not_found/
    );

    // Critical: the row should still be in the store, and no delete call
    // should have been issued.
    expect(state.rows.has("h2")).toBe(true);
    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });

  it("refuses to delete when no session is present", async () => {
    state.signedIn = false;
    await expect(deleteHistoryEntry({ id: "h1" })).rejects.toThrow(
      /Not signed in/i
    );

    expect(state.deleted).toHaveLength(0);
    expect(state.revalidateCalls).toHaveLength(0);
  });
});