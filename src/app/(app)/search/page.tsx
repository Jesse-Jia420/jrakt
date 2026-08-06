import { auth } from "@/lib/auth";
import { SearchPageClient } from "@/components/search/search-page-client";
import type { MediaKind } from "@/lib/media";
import { getTranslations } from "next-intl/server";
import Link from "next/link";

export const dynamic = "force-dynamic";

const ALLOWED: ReadonlyArray<MediaKind> = [
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

function parseType(value: string | undefined): MediaKind | "all" {
  return (ALLOWED as ReadonlyArray<string>).includes(value ?? "all")
    ? (value as MediaKind)
    : "all";
}

/**
 * Dedicated search page. The RSC shell just validates the URL params and
 * hands them off to the client component — the actual fetch + debounce +
 * type-tab state lives in `<SearchPageClient />` so it can update the URL
 * without forcing a full page round-trip per keystroke.
 *
 * Auth gating: anonymous users get the same component shape but with a
 * sign-in prompt. They can still browse "top search" / type tabs visually;
 * the actual data fetch is gated inside the client component (which 401s
 * gracefully if the session is missing).
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams?: { q?: string; type?: string };
}) {
  const session = await auth();
  const tCommon = await getTranslations("common");
  const tSearch = await getTranslations("search");

  const initialQ = (searchParams?.q ?? "").trim();
  const initialType = parseType(searchParams?.type);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-3xl">{tSearch("pageTitle")}</h1>
        {!session?.user?.id && (
          <Link
            href="/sign-in"
            className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
          >
            {tCommon("signIn")}
          </Link>
        )}
      </header>

      <SearchPageClient initialQ={initialQ} initialType={initialType} />
    </div>
  );
}
