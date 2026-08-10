import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

describe("watched date popover", () => {
  const root = join(__dirname, "..");

  it("ships a WatchedDatePopover component", () => {
    const path = join(root, "src/components/media/watched-date-popover.tsx");
    expect(existsSync(path)).toBe(true);
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/export function WatchedDatePopover/);
    expect(src).toMatch(/export type WatchedChoice/);
    // The trigger label is owned by the caller so the popover can serve
    // both "Mark watched" and "Watched" copy from the same component.
    expect(src).toMatch(/triggerLabel\??:\s*string/);
    expect(src).toMatch(/triggerVariant\??:/);
  });

  it("exposes four choice kinds: watching, justWatched, releaseDate, customDate", () => {
    // The shape of `WatchedChoice` is the contract between the popover
    // and MediaActions. If we add or rename a kind, both sides must move
    // together — this test pins down the four we ship.
    const path = join(root, "src/components/media/watched-date-popover.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/kind:\s*"watching"/);
    expect(src).toMatch(/kind:\s*"justWatched"/);
    expect(src).toMatch(/kind:\s*"releaseDate"/);
    expect(src).toMatch(/kind:\s*"customDate"/);
  });

  it("hides the watching option for movies", () => {
    // "Currently watching" is only meaningful for episodic shows. For
    // a movie we don't want to invite the user into a status that
    // doesn't fit the domain.
    const path = join(root, "src/components/media/watched-date-popover.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/mediaType\s*===\s*"tv"\s*&&/);
    expect(src).toMatch(/optionWatching/);
  });

  it("disables the release-date option when no date is available", () => {
    // Some TMDB entries have no release_date (stub entries, TBD releases).
    // We render the option disabled rather than omitting it so the menu
    // shape stays consistent across items.
    const path = join(root, "src/components/media/watched-date-popover.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/disabled=\{!releaseDateObj\}/);
    expect(src).toMatch(/releaseDateMissing/);
  });

  it("renders an inline date input for the custom-date option", () => {
    // Clicking "Another date" switches the popover to a small form with
    // a native date picker. We restrict the max to today so the user
    // can't accidentally pick a future date.
    const path = join(root, "src/components/media/watched-date-popover.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/type="date"/);
    expect(src).toMatch(/max=\{todayIso\(\)\}/);
    expect(src).toMatch(/function parseIsoDate/);
  });
});

describe("media actions wired through the watched-date popover", () => {
  const root = join(__dirname, "..");

  it("MediaActions no longer renders a plain markWatched Button", () => {
    // The old behavior was a direct <Button onClick={markWatched(...)} />.
    // That hard-coded `new Date()` is exactly what the user wanted to
    // escape — make sure we didn't keep it as a fallback.
    const path = join(root, "src/components/media/media-actions.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).not.toMatch(/onClick=\{\(\)\s*=>\s*withToast\([^)]*markWatched\(\{/);
  });

  it("MediaActions resolves each WatchedChoice to the correct server action", () => {
    // - watching  → setStatus (writes ShowStatus for TV)
    // - others    → markWatched with a specific watchedAt
    const path = join(root, "src/components/media/media-actions.tsx");
    const src = readFileSync(path, "utf8");
    expect(src).toMatch(/setStatus\(\{[^}]*status:\s*"watching"/);
    expect(src).toMatch(/function handleWatchedChoice/);
    expect(src).toMatch(/function resolveWatchedAt/);
  });

  it("releaseDate flows from the detail pages into MediaActions", () => {
    // Movie pages pass `detail.release_date` (TMDB's `release_date`
    // field). TV pages pass `detail.first_air_date`. Either being null
    // is fine — the popover handles that branch.
    const moviesPath = join(root, "src/app/(app)/movies/[id]/page.tsx");
    const showsPath = join(root, "src/app/(app)/shows/[id]/page.tsx");
    const moviesSrc = readFileSync(moviesPath, "utf8");
    const showsSrc = readFileSync(showsPath, "utf8");
    expect(moviesSrc).toMatch(/releaseDate=\{detail\.release_date\s*\|\|\s*null\}/);
    expect(showsSrc).toMatch(/releaseDate=\{detail\.first_air_date\s*\|\|\s*null\}/);
  });
});

describe("watched i18n namespace", () => {
  const root = join(__dirname, "..");

  it("defines matching zh + en keys for the four options + confirm/cancel", () => {
    // Both dictionaries must carry the same set of keys; otherwise one
    // locale silently falls back to the raw i18n key in the UI.
    const zh = readFileSync(join(root, "src/i18n/dictionaries/zh.ts"), "utf8");
    const en = readFileSync(join(root, "src/i18n/dictionaries/en.ts"), "utf8");
    for (const key of [
      "optionWatching",
      "optionJustWatched",
      "optionReleaseDate",
      "optionCustomDate",
      "customDateLabel",
      "markedOnDate",
      "markedWatching",
      "releaseDateMissing",
    ]) {
      expect(zh).toMatch(new RegExp(`${key}:`));
      expect(en).toMatch(new RegExp(`${key}:`));
    }
  });
});