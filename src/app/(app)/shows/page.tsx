import ShowsBrowseView from "@/components/library/shows-browse";

export const revalidate = 3600;

export default function ShowsPage() {
  return <ShowsBrowseView />;
}
