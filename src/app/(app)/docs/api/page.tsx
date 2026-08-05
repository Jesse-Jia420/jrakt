export default function ApiDocsPage() {
  return (
    <article className="prose prose-invert max-w-none">
      <header className="mb-8">
        <h1 className="font-serif text-4xl">Sync API</h1>
        <p className="mt-1 text-muted-foreground">
          REST endpoints for hooking jrakt into Plex, Kodi, scrobblers, or any script.
        </p>
      </header>

      <Section title="Authentication">
        <p>Every request must include a personal access token:</p>
        <Code lang="bash">{`Authorization: Bearer jkt_<your-token>`}</Code>
        <p>
          Generate tokens in <a className="text-primary underline" href="/settings">Settings</a>.
        </p>
      </Section>

      <Section title="POST /api/sync/history">
        <p>Append entries to your watch history. Up to 500 items per call.</p>
        <Code lang="json">{`{
  "items": [
    {
      "tmdbId": 550,
      "mediaType": "movie",
      "watchedAt": "2026-08-05T10:00:00.000Z"
    }
  ]
}`}</Code>
        <Code lang="json">{`{
  "added": { "movies": 1, "episodes": 0 },
  "not_found": []
}`}</Code>
      </Section>

      <Section title="POST /api/sync/ratings">
        <p>Upsert ratings (1–10).</p>
        <Code lang="json">{`{
  "items": [
    { "tmdbId": 550, "mediaType": "movie", "rating": 9 }
  ]
}`}</Code>
      </Section>

      <Section title="POST /api/sync/watchlist">
        <p>Add items to your watchlist.</p>
        <Code lang="json">{`{ "items": [ { "tmdbId": 27205, "mediaType": "movie" } ] }`}</Code>
      </Section>

      <Section title="DELETE /api/sync/watchlist">
        <p>Remove items from your watchlist. Same body shape as POST.</p>
      </Section>

      <Section title="GET /api/users/me">
        <p>Returns the current user and aggregate counts.</p>
        <Code lang="json">{`{
  "user": { "id": "…", "username": "…", "name": "…", "email": "…" },
  "counts": { "watched": 142, "watchlist": 23, "ratings": 118, "reviews": 12 }
}`}</Code>
      </Section>

      <Section title="Limits & errors">
        <ul>
          <li><code>401</code> — missing or invalid token.</li>
          <li><code>400</code> — invalid_body, with Zod error details.</li>
          <li><code>429</code> — rate_limited. Default: 60 req/min/user.</li>
        </ul>
      </Section>

      <Section title="Example: scrobble from a shell loop">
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