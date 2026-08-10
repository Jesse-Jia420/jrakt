import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

describe("jellyfin status pill", () => {
  const root = join(__dirname, "..");

  it("ships a /api/jellyfin/status route", () => {
    const path = join(root, "src/app/api/jellyfin/status/route.ts");
    expect(existsSync(path)).toBe(true);
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/export async function GET/);
    expect(src).toMatch(/JellyfinConnection/);
    expect(src).toMatch(/lastSyncStatus/);
    expect(src).toMatch(/lastSyncSessions/);
    expect(src).toMatch(/lastSyncResumes/);
  });

  it("ships a JellyfinStatusPill client component", () => {
    const path = join(root, "src/components/jellyfin/jellyfin-status-pill.tsx");
    expect(existsSync(path)).toBe(true);
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/useTranslations/);
    // Copy keys live flat under `settings` (settings.jellyfinPill*), not under
    // a nested `settings.jellyfin` namespace (that key is the brand string).
    expect(src).toMatch(/useTranslations\("settings"\)/);
    expect(src).not.toMatch(/useTranslations\(\s*["']settings\.jellyfin["']\s*\)/);
    // The status poller interval is now named STATUS_POLL_MS (alongside the
    // new SESSION_POLL_* for live Jellyfin sessions).
    expect(src).toMatch(/STATUS_POLL_MS\s*=\s*30_000/);
    expect(src).toMatch(/fetch\("\/api\/jellyfin\/status"/);
    // 30-min stale window (was 2 min — the pill no longer hides on
    // staleness, only dims so users can always see their connection
    // health).
    expect(src).toMatch(/STALE_AFTER_MS\s*=\s*30\s*\*\s*60\s*\*\s*1000/);
    expect(src).toMatch(/stale/);
    // The pill must NOT early-return on stale: it stays visible.
    expect(src).not.toMatch(/if \(tone === "stale"\)\s+return null/);
  });

  it("mounts the pill in (app)/layout.tsx", () => {
    const path = join(root, "src/app/(app)/layout.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/JellyfinStatusPill/);
    expect(src).toMatch(/@\/components\/jellyfin\/jellyfin-status-pill/);
  });

  it("has i18n keys in both dictionaries", () => {
    const zh = readFileSync(join(root, "src/i18n/dictionaries/zh.ts"), "utf8");
    const en = readFileSync(join(root, "src/i18n/dictionaries/en.ts"), "utf8");
    for (const key of [
      "jellyfinPillTitle",
      "jellyfinPillManage",
      "jellyfinPillSessions",
      "jellyfinPillResumes",
      "jellyfinPillInactive",
      "jellyfinPillInactiveHint",
    ]) {
      expect(zh).toMatch(new RegExp(key + ":"));
      expect(en).toMatch(new RegExp(key + ":"));
    }
  });
});