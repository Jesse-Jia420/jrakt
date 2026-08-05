import MangaBrowseView from "@/components/library/manga-browse";

export const dynamic = "force-dynamic";

export default function MangaPage({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  return <MangaBrowseView searchParams={searchParams} />;
}
