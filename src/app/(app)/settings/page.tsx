import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { revokeSyncToken } from "./actions";
import { TokenForm } from "./token-form";

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user?.id) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
        <h1 className="font-serif text-2xl">Sign in to manage your settings</h1>
      </div>
    );
  }

  const tokens = await prisma.syncToken.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-4xl">Settings</h1>
        <p className="mt-1 text-muted-foreground">Manage your account and API tokens.</p>
      </header>

      <section className="rounded-lg border border-border bg-card p-6">
        <h2 className="font-serif text-2xl">Sync API tokens</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Use these to call the jrakt REST API from scripts, Plex/Kodi plugins, or scrobblers.
          Tokens are shown <em>only once</em> at creation time — copy and store safely.
        </p>

        <TokenForm />

        {tokens.length > 0 && (
          <ul className="mt-6 space-y-2">
            {tokens.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between rounded-md border border-border bg-background p-3"
              >
                <div>
                  <p className="font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.prefix}… · scopes: {t.scopes}
                    {t.lastUsedAt && ` · last used ${t.lastUsedAt.toLocaleString()}`}
                    {" · "}created {t.createdAt.toLocaleDateString()}
                  </p>
                </div>
                <form action={revokeSyncToken}>
                  <input type="hidden" name="id" value={t.id} />
                  <Button type="submit" variant="destructive" size="sm">
                    Revoke
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        <h2 className="font-serif text-2xl text-foreground">Quick start</h2>
        <pre className="mt-3 overflow-auto rounded bg-background p-3 text-xs">
{`# Mark a movie as watched
curl -X POST https://your-host/api/sync/history \\
  -H "Authorization: Bearer jkt_..." \\
  -H "Content-Type: application/json" \\
  -d '{"items":[{"tmdbId":550,"mediaType":"movie","watchedAt":"2026-08-05T10:00:00Z"}]}'

# Rate it 9/10
curl -X POST https://your-host/api/sync/ratings \\
  -H "Authorization: Bearer jkt_..." \\
  -H "Content-Type: application/json" \\
  -d '{"items":[{"tmdbId":550,"mediaType":"movie","rating":9}]}'`}
        </pre>
        <p className="mt-3">
          Full reference: <a className="text-primary underline" href="/docs/api">/docs/api</a>
        </p>
      </section>
    </div>
  );
}