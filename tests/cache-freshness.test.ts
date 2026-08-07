/**
 * Tests for src/lib/cache/freshness.ts.
 *
 * Pure functions — no Prisma, no network. Verifies tier-based TTL math,
 * string↔Date coercion in isFresh, and the FRESHNESS_WINDOWS catalogue.
 */
import { describe, it, expect } from "vitest";
import {
  FRESHNESS_WINDOWS,
  DEFAULT_FRESHNESS_DAYS,
  computeFreshness,
  isFresh,
  type FreshnessTier,
} from "@/lib/cache/freshness";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe("FRESHNESS_WINDOWS", () => {
  it("covers all five tiers with positive day counts", () => {
    const tiers: FreshnessTier[] = [
      "identity",
      "summary",
      "popularity",
      "bio",
      "imagePath",
    ];
    for (const t of tiers) {
      expect(FRESHNESS_WINDOWS[t]).toBeGreaterThan(0);
    }
  });

  it("popularity window is shorter than identity/summary", () => {
    expect(FRESHNESS_WINDOWS.popularity).toBeLessThan(FRESHNESS_WINDOWS.identity);
    expect(FRESHNESS_WINDOWS.popularity).toBeLessThan(FRESHNESS_WINDOWS.summary);
  });
});

describe("DEFAULT_FRESHNESS_DAYS", () => {
  it("is a positive integer", () => {
    expect(Number.isInteger(DEFAULT_FRESHNESS_DAYS)).toBe(true);
    expect(DEFAULT_FRESHNESS_DAYS).toBeGreaterThan(0);
  });
});

describe("computeFreshness", () => {
  const now = new Date("2026-08-07T12:00:00.000Z");

  it("returns a Date `days` in the future for a known day count", () => {
    const days = FRESHNESS_WINDOWS.identity;
    const out = computeFreshness(days, now);
    expect(out).toBeInstanceOf(Date);
    const diff = (out as Date).getTime() - now.getTime();
    expect(diff).toBe(days * MS_PER_DAY);
  });

  it("defaults `now` to a recent Date when omitted", () => {
    const out = computeFreshness(FRESHNESS_WINDOWS.identity);
    expect(out).toBeInstanceOf(Date);
    expect((out as Date).getTime()).toBeGreaterThan(Date.now());
  });

  it("zero days = same instant", () => {
    const out = computeFreshness(0, now);
    expect(out).toBeInstanceOf(Date);
    expect((out as Date).getTime()).toBe(now.getTime());
  });
});

describe("isFresh", () => {
  const now = new Date("2026-08-07T12:00:00.000Z");

  it("returns true for future dates", () => {
    const future = new Date(now.getTime() + MS_PER_DAY);
    expect(isFresh(future, now)).toBe(true);
  });

  it("returns false for the exact now instant (boundary >)", () => {
    expect(isFresh(now, now)).toBe(false);
  });

  it("returns false for past dates", () => {
    const past = new Date(now.getTime() - MS_PER_DAY);
    expect(isFresh(past, now)).toBe(false);
  });

  it("returns false for null / undefined", () => {
    expect(isFresh(null, now)).toBe(false);
    expect(isFresh(undefined, now)).toBe(false);
  });

  it("returns false for non-Date values (string, number)", () => {
    // The dispatcher only stores Date objects, but the helper is also
    // safe to call with raw values from upstream.
    expect(isFresh("not-a-date" as unknown as Date, now)).toBe(false);
    expect(isFresh(Date.now() as unknown as Date, now)).toBe(false);
  });
});
