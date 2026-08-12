/**
 * Unit tests for the Jellyfin pull-sync e55ba51 playback triage.
 *
 *   actively playing:
 *     < 5%  → discarded
 *     ≥ 5%  → watching (including ≥90% — do not complete until stop)
 *   after stop / resume / recent-played:
 *     Played=true OR ≥90% → completed
 *     < 5%                → discarded
 *     5–90%               → watching
 */
import { describe, it, expect } from "vitest";
import { triageJellyfinPlayback } from "@/lib/jellyfin/playback-triage";

describe("triageJellyfinPlayback — actively playing", () => {
  it("ignores progress under 5%", () => {
    expect(
      triageJellyfinPlayback({ progressPct: null, activelyPlaying: true })
    ).toBe("discarded");
    expect(
      triageJellyfinPlayback({ progressPct: 0, activelyPlaying: true })
    ).toBe("discarded");
    expect(
      triageJellyfinPlayback({ progressPct: 4, activelyPlaying: true })
    ).toBe("discarded");
  });

  it("records watching from 5% upward, even past 90%", () => {
    expect(
      triageJellyfinPlayback({ progressPct: 5, activelyPlaying: true })
    ).toBe("watching");
    expect(
      triageJellyfinPlayback({ progressPct: 50, activelyPlaying: true })
    ).toBe("watching");
    expect(
      triageJellyfinPlayback({ progressPct: 95, activelyPlaying: true })
    ).toBe("watching");
  });
});

describe("triageJellyfinPlayback — stopped / resume / DatePlayed", () => {
  it("clears watching when stop progress is under 5%", () => {
    expect(triageJellyfinPlayback({ progressPct: null })).toBe("discarded");
    expect(triageJellyfinPlayback({ progressPct: 3 })).toBe("discarded");
  });

  it("keeps watching for mid-progress stops", () => {
    expect(triageJellyfinPlayback({ progressPct: 5 })).toBe("watching");
    expect(triageJellyfinPlayback({ progressPct: 21 })).toBe("watching");
    expect(triageJellyfinPlayback({ progressPct: 89 })).toBe("watching");
  });

  it("marks completed at ≥90% after stop", () => {
    expect(triageJellyfinPlayback({ progressPct: 90 })).toBe("completed");
    expect(triageJellyfinPlayback({ progressPct: 100 })).toBe("completed");
  });

  it("marks completed when Emby/Jellyfin sets Played=true (even at 0% pos)", () => {
    // 《寂静的朋友》 case: finished title leaves Resume with Played=true,
    // PlaybackPositionTicks=0, PlayedPercentage=null.
    expect(
      triageJellyfinPlayback({ progressPct: null, played: true })
    ).toBe("completed");
    expect(triageJellyfinPlayback({ progressPct: 0, played: true })).toBe(
      "completed"
    );
  });
});
