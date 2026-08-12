import { describe, expect, it } from "vitest";
import { tmdbImage } from "@/lib/utils";

describe("tmdbImage", () => {
  it("prefixes relative TMDB paths", () => {
    expect(tmdbImage("/abc.jpg", "w342")).toBe(
      "https://image.tmdb.org/t/p/w342/abc.jpg"
    );
  });

  it("passes through absolute OpenLibrary / AniList URLs", () => {
    const ol =
      "https://covers.openlibrary.org/b/id/14692767-L.jpg";
    expect(tmdbImage(ol, "w342")).toBe(ol);
  });

  it("passes through local image-store routes", () => {
    expect(tmdbImage("/api/image/movie/tmdb/1_poster.webp", "w342")).toBe(
      "/api/image/movie/tmdb/1_poster.webp"
    );
  });

  it("returns null for empty paths", () => {
    expect(tmdbImage(null)).toBeNull();
    expect(tmdbImage(undefined)).toBeNull();
    expect(tmdbImage("")).toBeNull();
  });
});
