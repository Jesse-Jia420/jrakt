import MoviesBrowseView from "@/components/library/movies-browse";

export const revalidate = 3600;

export default function MoviesPage() {
  return <MoviesBrowseView />;
}
