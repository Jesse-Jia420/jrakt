import MoviesBrowseView from "@/components/library/movies-browse";

export const dynamic = "force-dynamic";

export default function MoviesPage({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  return <MoviesBrowseView searchParams={searchParams} />;
}
