/**
 * Tiny Apprise REST client.
 *
 * Apprise is a unified notification gateway (https://github.com/caronc/apprise)
 * exposing 100+ services via a single REST API. jrakt POSTs to:
 *   POST ${APPRISE_URL}/notify/${APPRISE_KEY}
 * with JSON body `{ title, body, urls: string[] }`.
 *
 * We treat every send as best-effort — failures are logged, never thrown,
 * because notifications must not block the caller.
 */

export interface AppriseNotifyInput {
  url: string;            // single Apprise target URL (discord://..., mailto:..., etc.)
  title: string;
  body: string;
  kind?: string;          // for logging only
}

const DEFAULT_KEY = "jrakt";

export function appriseBaseUrl(): string | null {
  return process.env.APPRISE_URL ?? null;
}

export function appriseKey(): string {
  return process.env.APPRISE_KEY ?? DEFAULT_KEY;
}

export async function notify(input: AppriseNotifyInput): Promise<{ ok: boolean; error?: string }> {
  const base = appriseBaseUrl();
  if (!base) {
    console.warn("[apprise] APPRISE_URL not configured; skipping");
    return { ok: false, error: "apprise_not_configured" };
  }
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/notify/${appriseKey()}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: input.title,
        body: input.body,
        urls: [input.url],
        format: "text",
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`[apprise] non-2xx ${res.status} for ${input.kind ?? "?"}: ${text}`);
      return { ok: false, error: `http_${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[apprise] failed for ${input.kind ?? "?"}: ${msg}`);
    return { ok: false, error: msg };
  }
}