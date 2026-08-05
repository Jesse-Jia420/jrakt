import GamesBrowseView from "@/components/library/games-browse";

export const dynamic = "force-dynamic";

export default function GamesPage({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  return <GamesBrowseView searchParams={searchParams} />;
}
