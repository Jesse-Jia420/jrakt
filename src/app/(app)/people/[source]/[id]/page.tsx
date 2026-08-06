import { notFound } from "next/navigation";

const VALID_SOURCES = new Set(["tmdb", "anilist", "openlibrary", "igdb"]);

/**
 * Stub for /people/[source]/[id]. The full bio + Completion view lands in
 * PR2; for now this route confirms the link in the search page is wired
 * correctly and gives a friendly "coming soon" page so the URL is
 * shareable.
 */
export default async function PersonPage({
  params,
}: {
  params: { source: string; id: string };
}) {
  if (!VALID_SOURCES.has(params.source)) notFound();
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="font-serif text-3xl">作者详情</h1>
      <p className="text-sm text-muted-foreground">
        source: <code className="rounded bg-muted px-1">{params.source}</code> · id:{" "}
        <code className="rounded bg-muted px-1">{decodeURIComponent(params.id)}</code>
      </p>
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-sm text-muted-foreground">
        Coming soon — author bio + Completion section arrives in the next PR.
      </div>
    </div>
  );
}