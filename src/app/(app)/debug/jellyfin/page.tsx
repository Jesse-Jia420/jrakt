/**
 * Temporary debug page — renders raw data from the configured Jellyfin
 * server. Hits `/System/Info/Public`, `/System/Info`, `/Users`,
 * `/Users/{id}/Items/Resume`, `/Sessions`, and `/Items/Latest`.
 *
 * If `JELLYFIN_URL` or `JELLYFIN_API_KEY` is missing, render a friendly
 * "not configured" notice instead of crashing. Per-endpoint failures are
 * surfaced inline so a single 401/timeout doesn't blank the whole page.
 */
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { auth } from "@/lib/auth";
import { getTranslations } from "next-intl/server";
import { DebugBanner } from "@/components/debug/banner";
import {
  getActiveSessions,
  getLatestItems,
  getPublicSystemInfo,
  getResumeItems,
  getSystemInfo,
  getUsersDetailed,
  JellyfinError,
  ticksToHms,
  type JellyfinAdminUser,
  type JellyfinBaseItem,
  type JellyfinResumeItem,
  type JellyfinSession,
  type JellyfinSystemInfo,
} from "@/lib/jellyfin/client";

export const dynamic = "force-dynamic";

interface FetchOk<T> {
  ok: true;
  data: T;
}
interface FetchErr {
  ok: false;
  error: string;
}
type FetchResult<T> = FetchOk<T> | FetchErr;

async function safe<T>(
  label: string,
  fn: () => Promise<T>
): Promise<FetchResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof JellyfinError) {
      return { ok: false, error: `${label}: ${err.message}` };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `${label}: ${msg}` };
  }
}

/** Defensive array coercion. `safe()` types `data` as `T`, but if the upstream
 *  API returns null, undefined, or a wrapped object instead of an array, we
 *  used to crash when calling `.map(...)`. This returns [] for anything that
 *  isn't actually an array, so the page stays renderable. The explicit type
 *  parameter at the call site preserves element typing. */
function asArray<T>(value: T | unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function posterUrl(item: JellyfinBaseItem): string | null {
  const tag = item.ImageTags?.Primary;
  if (!tag) return null;
  // We don't have the server URL at this point (this is just a helper) — the
  // caller composes the full URL with the page's known JELLYFIN_URL.
  return `/Items/${encodeURIComponent(item.Id)}/Images/Primary?maxHeight=300&tag=${encodeURIComponent(tag)}`;
}

function fullPosterUrl(serverUrl: string, item: JellyfinBaseItem): string | null {
  const path = posterUrl(item);
  if (!path) return null;
  // Normalize serverUrl (strip trailing slash) — same approach as the client.
  const base = serverUrl.replace(/\/+$/, "");
  return `${base}${path}`;
}

function stateLabel(t: Awaited<ReturnType<typeof getTranslations>>, s: JellyfinSession): string {
  if (s.PlayState?.IsPaused) return t("statePaused");
  if (s.NowPlayingItem) return t("statePlaying");
  return t("stateIdle");
}

function stateClass(s: JellyfinSession): string {
  if (s.PlayState?.IsPaused) return "text-amber-300";
  if (s.NowPlayingItem) return "text-leaf";
  return "text-muted-foreground";
}

function tableHeader(label: string) {
  return (
    <th className="border-b border-border px-2 py-1.5 text-left font-medium text-muted-foreground">
      {label}
    </th>
  );
}

export default async function JellyfinDebugPage() {
  const session = await auth();
  const t = await getTranslations("debug.jellyfin");

  if (!session?.user?.id) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <DebugBanner message={t("banner")} />
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-12 text-center">
          <h1 className="font-serif text-2xl">{t("signIn")}</h1>
        </div>
      </div>
    );
  }

  const baseUrl = process.env.JELLYFIN_URL;
  const apiKey = process.env.JELLYFIN_API_KEY;

  if (!baseUrl || !apiKey) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/settings/jellyfin"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("backToJellyfin")}
        </Link>
        <DebugBanner message={t("banner")} />
        <header>
          <h1 className="font-serif text-3xl">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("subtitle", { url: baseUrl ?? "(unset)" })}
          </p>
        </header>
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {t("notConfigured")}
        </div>
      </div>
    );
  }

  // Fire all calls in parallel — per-call failures are isolated.
  const [publicInfo, authedInfo, users, sessions, latest] = await Promise.all([
    safe<JellyfinSystemInfo>(t("publicInfo"), () => getPublicSystemInfo(baseUrl)),
    safe<JellyfinSystemInfo>(t("authedInfo"), () => getSystemInfo(baseUrl, apiKey)),
    safe<JellyfinAdminUser[]>(t("users"), () => getUsersDetailed(baseUrl, apiKey)),
    safe<JellyfinSession[]>(t("sessions"), () => getActiveSessions(baseUrl, apiKey)),
    safe<JellyfinBaseItem[]>(t("latest"), () => getLatestItems(baseUrl, apiKey, 20)),
  ]);

  // Resume requires a user id — fetch in parallel for each user if /Users succeeded.
  let resumeByUser: Record<string, FetchResult<JellyfinResumeItem[]>> = {};
  if (users.ok) {
    const entries = await Promise.all(
      users.data.map(async (u) => {
        const r = await safe<JellyfinResumeItem[]>(
          `${t("resumeUser")}: ${u.Name}`,
          () => getResumeItems(baseUrl, apiKey, u.Id, 50)
        );
        return [u.Id, r] as const;
      })
    );
    resumeByUser = Object.fromEntries(entries);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/settings/jellyfin"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t("backToJellyfin")}
      </Link>

      <DebugBanner message={t("banner")} />

      <header>
        <h1 className="font-serif text-3xl">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("subtitle", { url: baseUrl })}
        </p>
      </header>

      {/* Server info — public + authed */}
      <Section title={t("serverInfo")}>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-border bg-card p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("publicInfo")}
            </h3>
            {publicInfo.ok ? (
              <pre className="overflow-x-auto rounded bg-card-foreground/5 p-3 text-xs">
                {JSON.stringify(publicInfo.data, null, 2)}
              </pre>
            ) : (
              <p className="text-xs text-danger">{publicInfo.error}</p>
            )}
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("authedInfo")}
            </h3>
            {authedInfo.ok ? (
              <pre className="overflow-x-auto rounded bg-card-foreground/5 p-3 text-xs">
                {JSON.stringify(authedInfo.data, null, 2)}
              </pre>
            ) : (
              <p className="text-xs text-danger">{authedInfo.error}</p>
            )}
          </div>
        </div>
      </Section>

      {/* Users */}
      <Section title={t("users")}>
        {users.ok ? (
          asArray<JellyfinAdminUser>(users.data).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noUsers")}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-card/60">
                  <tr>
                    {tableHeader(t("userName"))}
                    {tableHeader(t("userAdmin"))}
                    {tableHeader(t("userLastActivity"))}
                    {tableHeader(t("userId"))}
                  </tr>
                </thead>
                <tbody>
                  {asArray<JellyfinAdminUser>(users.data).map((u) => (
                    <tr key={u.Id} className="border-t border-border align-top">
                      <td className="px-2 py-1.5">{u.Name}</td>
                      <td className="px-2 py-1.5">
                        {u.IsAdministrator ? (
                          <span className="rounded-full bg-primary/20 px-2 py-0.5 text-xs text-primary">
                            ✓
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-xs text-muted-foreground">
                        {u.LastActivityDate ?? "—"}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-xs text-muted-foreground">
                        {u.Id}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <p className="text-xs text-danger">{users.error}</p>
        )}
      </Section>

      {/* Sessions */}
      <Section title={t("sessions")}>
        {sessions.ok ? (
          asArray<JellyfinSession>(sessions.data).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noSessions")}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-card/60">
                  <tr>
                    {tableHeader(t("sessionUser"))}
                    {tableHeader(t("sessionNowPlaying"))}
                    {tableHeader(t("sessionType"))}
                    {tableHeader(t("sessionPos"))}
                    {tableHeader(t("sessionTotal"))}
                    {tableHeader(t("sessionState"))}
                    {tableHeader(t("sessionClient"))}
                    {tableHeader(t("sessionLastActivity"))}
                  </tr>
                </thead>
                <tbody>
                  {asArray<JellyfinSession>(sessions.data).map((s) => {
                    const item = s.NowPlayingItem;
                    const pos = ticksToHms(s.PlayState?.PositionTicks);
                    const total = ticksToHms(item?.RunTimeTicks ?? null);
                    const poster = item ? fullPosterUrl(baseUrl, item) : null;
                    const title = item
                      ? item.Type === "Episode" && item.SeriesName
                        ? `${item.SeriesName} — S${item.ParentIndexNumber ?? "?"}E${item.IndexNumber ?? "?"} · ${item.Name}`
                        : item.Name
                      : "—";
                    return (
                      <tr key={s.Id} className="border-t border-border align-top">
                        <td className="px-2 py-1.5">{s.UserName ?? s.UserId}</td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-start gap-2">
                            {poster && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={poster}
                                alt=""
                                width={36}
                                height={54}
                                className="flex-none rounded border border-border"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium" title={title}>
                                {title}
                              </div>
                              {item?.ProductionYear != null && (
                                <div className="text-xs text-muted-foreground">
                                  {item.ProductionYear}
                                </div>
                              )}
                              {poster && (
                                <div
                                  className="truncate font-mono text-[10px] text-muted-foreground"
                                  title={poster}
                                >
                                  {poster}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-xs">{item?.Type ?? "—"}</td>
                        <td className="px-2 py-1.5 font-mono text-xs">{pos ?? "—"}</td>
                        <td className="px-2 py-1.5 font-mono text-xs">{total ?? "—"}</td>
                        <td className={`px-2 py-1.5 text-xs ${stateClass(s)}`}>
                          {stateLabel(t, s)}
                        </td>
                        <td className="px-2 py-1.5 text-xs text-muted-foreground">
                          <div>{s.Client ?? "—"}</div>
                          <div>{s.DeviceName ?? "—"}</div>
                        </td>
                        <td className="px-2 py-1.5 text-xs text-muted-foreground">
                          {s.LastActivityDate ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <p className="text-xs text-danger">{sessions.error}</p>
        )}
      </Section>

      {/* Resume — per user */}
      <Section title={t("resume")}>
        {!users.ok ? (
          <p className="text-xs text-danger">{t("resumeUser")}: {users.error}</p>
        ) : (
          asArray<JellyfinAdminUser>(users.data).map((u) => {
            const r = resumeByUser[u.Id];
            const count = r?.ok ? asArray<JellyfinResumeItem>(r.data).length : 0;
            return (
              <div key={u.Id} className="space-y-2">
                <h3 className="font-serif text-lg">
                  {u.Name}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({count === 1 ? t("resumeCount", { count }) : t("resumeCountPlural", { count })})
                  </span>
                </h3>
                {!r ? null : !r.ok ? (
                  <p className="text-xs text-danger">{r.error}</p>
                ) : count === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("noResume")}</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-sm">
                      <thead className="bg-card/60">
                        <tr>
                          {tableHeader(t("resumeTitle"))}
                          {tableHeader(t("resumeType"))}
                          {tableHeader(t("resumeYear"))}
                          {tableHeader(t("resumePos"))}
                          {tableHeader(t("resumeTotal"))}
                          {tableHeader(t("resumePct"))}
                        </tr>
                      </thead>
<tbody>
                      {asArray<JellyfinResumeItem>(r.data).map((item) => {
                          const title =
                            item.Type === "Episode" && item.SeriesName
                              ? `${item.SeriesName} — S${item.ParentIndexNumber ?? "?"}E${item.IndexNumber ?? "?"} · ${item.Name}`
                              : item.Name;
                          const pos = ticksToHms(item.UserData?.PlaybackPositionTicks ?? null);
                          const total = ticksToHms(item.RunTimeTicks);
                          const pct = item.UserData?.PlayedPercentage;
                          return (
                            <tr key={item.Id} className="border-t border-border align-top">
                              <td className="px-2 py-1.5">{title}</td>
                              <td className="px-2 py-1.5 text-xs">{item.Type ?? "—"}</td>
                              <td className="px-2 py-1.5 text-xs">{item.ProductionYear ?? "—"}</td>
                              <td className="px-2 py-1.5 font-mono text-xs">{pos ?? "—"}</td>
                              <td className="px-2 py-1.5 font-mono text-xs">{total ?? "—"}</td>
                              <td className="px-2 py-1.5 text-xs">
                                {typeof pct === "number" ? `${Math.round(pct)}%` : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
      </Section>

      {/* Latest items */}
      <Section title={t("latest")}>
        {latest.ok ? (
          asArray<JellyfinBaseItem>(latest.data).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noLatest")}</p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {asArray<JellyfinBaseItem>(latest.data).length === 1
                  ? t("latestCount", { count: asArray<JellyfinBaseItem>(latest.data).length })
                  : t("latestCountPlural", { count: asArray<JellyfinBaseItem>(latest.data).length })}
              </p>
              <ul className="space-y-1 text-sm">
                {asArray<JellyfinBaseItem>(latest.data).map((item) => (
                  <li key={item.Id} className="flex items-baseline gap-3 border-b border-border/40 py-1">
                    <span className="font-mono text-xs text-muted-foreground">
                      {item.Type ?? "—"}
                    </span>
                    <span className="flex-1 truncate">
                      {item.Type === "Episode" && item.SeriesName
                        ? `${item.SeriesName} — S${item.ParentIndexNumber ?? "?"}E${item.IndexNumber ?? "?"} · ${item.Name}`
                        : item.Name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.ProductionYear ?? ""}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )
        ) : (
          <p className="text-xs text-danger">{latest.error}</p>
        )}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-5">
      <h2 className="font-serif text-xl">{title}</h2>
      {children}
    </section>
  );
}