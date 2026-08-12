import { TypeTabs } from "@/components/nav/type-tabs";
import LibraryOverview from "@/components/library";
import LibraryAllView from "@/components/library/all-browse";
import MoviesBrowseView from "@/components/library/movies-browse";
import ShowsBrowseView from "@/components/library/shows-browse";
import AnimeBrowseView from "@/components/library/anime-browse";
import MangaBrowseView from "@/components/library/manga-browse";
import BooksBrowseView from "@/components/library/books-browse";
import GamesBrowseView from "@/components/library/games-browse";
import { resolveActiveType } from "@/lib/active-type";
import type { MediaKind } from "@/lib/media";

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
  if (!value) return "all";
  return (ALLOWED as ReadonlyArray<string>).includes(value)
    ? (value as MediaKind)
    : "all";
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams?: { type?: string; q?: string; isbn?: string };
}) {
  const active = resolveActiveType(searchParams?.type);

  let body: React.ReactNode;
  if (active === "all") {
    body = <LibraryAllView />;
  } else if (active === "movie") {
    body = <MoviesBrowseView searchParams={searchParams} />;
  } else if (active === "tv") {
    body = <ShowsBrowseView searchParams={searchParams} />;
  } else if (active === "anime") {
    body = <AnimeBrowseView searchParams={searchParams} />;
  } else if (active === "manga") {
    body = <MangaBrowseView searchParams={searchParams} />;
  } else if (active === "book") {
    body = <BooksBrowseView searchParams={searchParams} />;
  } else if (active === "game") {
    body = <GamesBrowseView searchParams={searchParams} />;
  } else {
    body = <LibraryOverview />;
  }

  return (
    <div className="min-w-0 space-y-6 overflow-x-clip">
      <div className="sticky top-14 z-30 -mx-4 border-b border-border/60 bg-background/95 px-4 py-1.5 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <TypeTabs basePath="/library" active={active} />
      </div>
      {body}
    </div>
  );
}
