import BooksBrowseView from "@/components/library/books-browse";

export const dynamic = "force-dynamic";

export default function BooksPage({
  searchParams,
}: {
  searchParams?: { q?: string; isbn?: string };
}) {
  return <BooksBrowseView searchParams={searchParams} />;
}
