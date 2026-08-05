import AnimeBrowseView from "@/components/library/anime-browse";

export const dynamic = "force-dynamic";

export default function AnimePage({
  searchParams,
}: {
  searchParams?: { q?: string };
}) {
  return <AnimeBrowseView searchParams={searchParams} />;
}
