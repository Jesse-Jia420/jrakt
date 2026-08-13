import { getTranslations } from "next-intl/server";

export default async function ApiDocsPage() {
  const t = await getTranslations("api");
  return (
    <article className="prose prose-invert max-w-none">
      <header className="mb-8">
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">
          {t("subtitle")}
        </p>
      </header>

      <Section title={t("authentication")}>
        <p>{t("authBody")}</p>
        <Code lang="bash">{`Authorization: Bearer jkt_<your-token>`}</Code>
        <p>
          {t("generate")} <a className="text-primary underline" href="/settings/tokens">Settings → Sync API tokens</a>.
        </p>
      </Section>

      <Section title="POST /api/sync/history">
        <p>{t("historyBody")}</p>
        <Code lang="json">{`{
  "items": [
    {
      "tmdbId": 550,
      "mediaType": "movie",
      "watchedAt": "2026-08-05T10:00:00.000Z"
    },
    {
      "tmdbId": 1396,
      "mediaType": "tv",
      "seasonNumber": 1,
      "episodeNumber": 1,
      "watchedAt": "2026-08-05T20:00:00.000Z"
    }
  ]
}`}</Code>
        <p className="text-xs text-muted-foreground">
          When <code>mediaType</code> is <code>"tv"</code> and both{" "}
          <code>seasonNumber</code> and <code>episodeNumber</code> are present,
          the item is recorded as episode progress (and the parent show is
          also recorded in WatchHistory). Without episode coordinates, TV
          shows fall back to a single WatchHistory entry for the parent show.
        </p>
        <Code lang="json">{`{
  "added": { "movies": 1, "episodes": 1 },
  "not_found": []
}`}</Code>
      </Section>

      <Section title="POST /api/sync/ratings">
        <p>{t("ratingsBody")}</p>
        <Code lang="json">{`{
  "items": [
    { "tmdbId": 550, "mediaType": "movie", "rating": 9 }
  ]
}`}</Code>
      </Section>

      <Section title="POST /api/sync/watchlist">
        <p>{t("watchlistAddBody")}</p>
        <Code lang="json">{`{ "items": [ { "tmdbId": 27205, "mediaType": "movie" } ] }`}</Code>
      </Section>

      <Section title="DELETE /api/sync/watchlist">
        <p>{t("watchlistDeleteBody")}</p>
      </Section>

      <Section title="GET /api/users/me">
        <p>{t("userBody")}</p>
        <Code lang="json">{`{
  "user": { "id": "…", "username": "…", "name": "…", "email": "…" },
  "counts": { "watched": 142, "watchlist": 23, "ratings": 118, "reviews": 12 }
}`}</Code>
      </Section>

      <Section title="POST /api/scrobble/start">
        <p>{t("scrobbleStart")}</p>
        <Code lang="json">{`{
  "tmdbId": 1396,
  "mediaType": "tv",
  "seasonNumber": 2,
  "episodeNumber": 5,
  "progress": 0
}`}</Code>
        <Code lang="json">{`{
  "id": "cuid_session_id",
  "tmdbId": 1396,
  "mediaType": "tv",
  "seasonNumber": 2,
  "episodeNumber": 5,
  "progress": 0,
  "startedAt": "2026-08-05T12:34:56.000Z"
}`}</Code>
      </Section>

      <Section title="POST /api/scrobble/pause">
        <p>{t("scrobblePause")}</p>
        <Code lang="json">{`{ "id": "cuid_session_id", "progress": 47 }`}</Code>
      </Section>

      <Section title="POST /api/scrobble/stop">
        <p>{t("scrobbleStop")}</p>
        <Code lang="json">{`{ "id": "cuid_session_id", "progress": 82 }`}</Code>
        <Code lang="json">{`{
  "id": "cuid_session_id",
  "progress": 82,
  "markedWatched": true,
  "watchedAt": "2026-08-05T13:01:23.000Z"
}`}</Code>
      </Section>

      <Section title="GET /api/calendar/*">
        <p>
          Session-auth calendar helpers used by the <a className="text-primary underline" href="/calendar">/calendar</a> UI:
          <code>/api/calendar/my/shows</code>, <code>/api/calendar/all/shows</code>,{" "}
          <code>/api/calendar/movies</code>. Refresh cache via{" "}
          <code>POST /api/cron/refresh-airing</code> with <code>CRON_SECRET</code>.
        </p>
      </Section>

      <Section title="GET /api/me/export.json">
        <p>
          Full personal data dump (session cookie or Bearer token). Also available in{" "}
          <a className="text-primary underline" href="/settings/data">Settings → Data</a>.
        </p>
      </Section>

      <Section title="POST /api/me/import.json">
        <p>
          Merge a jrakt export or Trakt-shaped JSON into the current account. Idempotent upserts
          where possible.
        </p>
      </Section>

      <Section title="DELETE /api/me">
        <p>Permanently delete the account. Body:</p>
        <Code lang="json">{`{ "confirm": "DELETE", "email": "you@example.com" }`}</Code>
      </Section>

      <Section title={t("limits")}>
        <ul>
          <li><code>401</code> — missing or invalid token.</li>
          <li><code>400</code> — invalid_body, with Zod error details.</li>
          <li><code>429</code> — rate_limited. Sync: 60 req/min/user. Scrobble: 600 req/hour/user.</li>
        </ul>
      </Section>

      <Section title={t("example")}>
        <Code lang="bash">{`while read line; do
  tmdbId=$(echo "$line" | jq .id)
  curl -s -X POST https://your-host/api/sync/history \\
    -H "Authorization: Bearer $JRKT_TOKEN" \\
    -H "Content-Type: application/json" \\
    -d "{\\"items\\":[{\\"tmdbId\\":$tmdbId,\\"mediaType\\":\\"movie\\"}]}"
done < new-watches.jsonl`}</Code>
      </Section>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8 rounded-lg border border-border bg-card p-6">
      <h2 className="font-serif text-2xl">{title}</h2>
      <div className="mt-3 space-y-3 text-sm text-muted-foreground [&_code]:rounded [&_code]:bg-background [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs">
        {children}
      </div>
    </section>
  );
}

function Code({ lang, children }: { lang: string; children: string }) {
  return (
    <pre className="overflow-auto rounded-md bg-background p-3 text-xs">
      <code>{children}</code>
    </pre>
  );
}