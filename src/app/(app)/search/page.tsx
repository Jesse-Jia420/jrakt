import { SearchPageClient } from "@/components/search/search-page-client";
import { resolveActiveType } from "@/lib/active-type";

export const dynamic = "force-dynamic";

/**
 * Dedicated search page. The RSC shell just validates the URL params and
 * hands them off to the client component — the actual fetch + debounce +
 * type-tab state lives in `<SearchPageClient />` so it can update the URL
 * without forcing a full page round-trip per keystroke.
 *
 * The search input itself is rendered inside the bottom dock (see
 * SearchPageClient) — there is intentionally no header or page-title here.
 * The dock-mode UI matches the global search bar so users get the same
 * affordance on every page.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams?: { q?: string; type?: string };
}) {
  const initialQ = (searchParams?.q ?? "").trim();
  const initialType = resolveActiveType(searchParams?.type);

  return (
    <SearchPageClient initialQ={initialQ} initialType={initialType} />
  );
}
