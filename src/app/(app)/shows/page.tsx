import ShowsBrowseView from "@/components/library/shows-browse";

export const dynamic = "force-dynamic";

export default function ShowsPage({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  return <ShowsBrowseView searchParams={searchParams} />;
}
