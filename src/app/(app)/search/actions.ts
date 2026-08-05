"use server";
import { tmdb } from "@/lib/tmdb";

export interface SearchResult {
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  rating: number;
  overview: string | null;
}

export async function searchAction(query: string): Promise<SearchResult[]> {
  if (!query.trim()) return [];
  try {
    const res = await tmdb.search(query, 1);
    return res.results.slice(0, 24).map((m) => ({
      tmdbId: m.id,
      mediaType: (m.media_type ?? (m.title ? "movie" : "tv")) as "movie" | "tv",
      title: m.title ?? m.name ?? "Untitled",
      posterPath: m.poster_path,
      releaseDate: m.release_date ?? m.first_air_date ?? null,
      rating: m.vote_average,
      overview: m.overview,
    }));
  } catch {
    return [];
  }
}