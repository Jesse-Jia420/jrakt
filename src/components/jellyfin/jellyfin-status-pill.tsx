"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { ticksToHMS } from "@/components/jellyfin/format-ticks";

interface JellyfinConnection {
  id: string;
  serverUrl: string;
  username: string | null;
  enabled: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  lastSyncMessage: string | null;
  lastSyncSessions: number;
  lastSyncResumes: number;
}

interface ActiveSession {
  id: string;
  connectionId: string;
  serverUrl: string;
  username: string | null;
  client: string | null;
  deviceName: string | null;
  mediaTitle: string;
  mediaType: string;
  seriesName: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  positionTicks: number;
  runtimeTicks: number;
  isPaused: boolean;
  lastActivityDate: string | null;
}

const STATUS_POLL_MS = 30_000;
const SESSION_POLL_ACTIVE_MS = 8_000;
const SESSION_POLL_IDLE_MS = 30_000;
const STALE_AFTER_MS = 30 * 60 * 1000;
const MAX_SESSIONS_IN_POPUP = 3;

type Tone =
  | "ok"
  | "auth_failed"
  | "not_found"
  | "unreachable"
  | "partial"
  | "no_sessions"
  | "no_user"
  | "idle"
  | "stale";

function toneFor(status: string | null, lastSyncedAt: string | null): Tone {
  if (!lastSyncedAt) return "idle";
  const ageMs = Date.now() - new Date(lastSyncedAt).getTime();
  if (ageMs > STALE_AFTER_MS) return "stale";
  switch (status) {
    case "ok":
      return "ok";
    case "auth_failed":
      return "auth_failed";
    case "not_found":
      return "not_found";
    case "unreachable":
      return "unreachable";
    case "partial":
      return "partial";
    case "no_sessions":
      return "no_sessions";
    case "no_user":
      return "no_user";
    default:
      return "idle";
  }
}

const TONE_STYLES: Record<Tone, { dot: string; ring: string }> = {
  ok: { dot: "bg-emerald-500", ring: "ring-emerald-500/30" },
  auth_failed: { dot: "bg-red-500", ring: "ring-red-500/30" },
  not_found: { dot: "bg-amber-500", ring: "ring-amber-500/30" },
  unreachable: { dot: "bg-red-500", ring: "ring-red-500/30" },
  partial: { dot: "bg-amber-500", ring: "ring-amber-500/30" },
  no_sessions: { dot: "bg-sky-500", ring: "ring-sky-500/30" },
  no_user: { dot: "bg-zinc-500", ring: "ring-zinc-500/30" },
  idle: { dot: "bg-zinc-400", ring: "ring-zinc-400/30" },
  stale: { dot: "bg-zinc-400", ring: "ring-zinc-400/30" },
};

const TONE_I18N: Record<Tone, string> = {
  ok: "jellyfinStatusOk",
  auth_failed: "jellyfinStatusAuthFailed",
  not_found: "jellyfinStatusNotFound",
  unreachable: "jellyfinStatusUnreachable",
  partial: "jellyfinStatusPartial",
  no_sessions: "jellyfinStatusNoSessions",
  no_user: "jellyfinStatusNoUser",
  idle: "jellyfinStatusNoConnection",
  stale: "jellyfinStatusNoConnection",
};

function Icon({ tone }: { tone: Tone }) {
  if (tone === "ok") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />;
  if (tone === "no_sessions") return <Pause className="h-3.5 w-3.5 text-sky-500" />;
  if (
    tone === "auth_failed" ||
    tone === "not_found" ||
    tone === "unreachable" ||
    tone === "partial" ||
    tone === "no_user"
  ) {
    return <AlertCircle className="h-3.5 w-3.5 text-amber-500" />;
  }
  return <Activity className="h-3.5 w-3.5 text-muted-foreground" />;
}

function pickFeaturedSession(
  sessions: ActiveSession[]
): ActiveSession | null {
  if (sessions.length === 0) return null;
  const playing = sessions.filter((s) => !s.isPaused);
  const pool = playing.length > 0 ? playing : sessions;
  const sorted = [...pool].sort((a, b) => {
    const at = a.lastActivityDate ? +new Date(a.lastActivityDate) : 0;
    const bt = b.lastActivityDate ? +new Date(b.lastActivityDate) : 0;
    return bt - at;
  });
  return sorted[0];
}

function SessionText({
  session,
  tSettings,
}: {
  session: ActiveSession;
  tSettings: (
    key: string,
    values?: Record<string, string | number>
  ) => string;
}) {
  const pos = ticksToHMS(session.positionTicks);
  const total = ticksToHMS(session.runtimeTicks);
  const isEpisode = session.mediaType === "Episode";
  const episodeLabel =
    isEpisode &&
    session.seasonNumber != null &&
    session.episodeNumber != null
      ? ` · ${tSettings("jellyfinPillEpisode", {
          season: session.seasonNumber,
          episode: session.episodeNumber,
        })}`
      : "";
  return (
    <>
      <span className="truncate font-medium">
        {session.seriesName ?? session.mediaTitle}
        {episodeLabel}
      </span>
      <span className="ml-1 inline-flex items-center gap-1 text-muted-foreground">
        <span className="opacity-50">·</span>
        <span className="font-mono">
          {pos} / {total}
        </span>
      </span>
    </>
  );
}

/**
 * Header pill that surfaces real-time Jellyfin playback activity.
 *
 * Two polling loops run independently:
 *   - /api/jellyfin/status every 30s — the "last sync result" tone & dot.
 *   - /api/jellyfin/sessions every 8s while a session is active, every
 *     30s when nothing is happening — the live "▶ Title · 0:45 / 2:28:00"
 *     row plus the slim progress bar.
 *
 * When ≥1 session is active, the pill prefers showing the featured session
 * over the last-sync status. When nothing is playing, it falls back 100%
 * to the previous (commit f2dca8a) behavior so this change is fully
 * backward-compatible for users with no live sessions.
 */
export function JellyfinStatusPill() {
// Pill copy lives as flat keys under `settings` (jellyfinPillInactive,
  // jellyfin, …). The `jellyfin` key is the brand string, not a nested
  // message namespace — scoping translations under settings→jellyfin makes
  // next-intl look up a missing nested path and render the raw key.
  const router = useRouter();
  const tSettings = useTranslations("settings");
  const tCommon = useTranslations("common");
  const brandLabel = tSettings("jellyfin");
  const [conn, setConn] = React.useState<JellyfinConnection | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState(false);
  const [sessions, setSessions] = React.useState<ActiveSession[]>([]);
  // Wraps both the pill button and the floating popup so an outside-click
  // test can treat the whole composition as one dismissable surface.
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  // /api/jellyfin/status poller (unchanged behavior).
  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function pollStatus() {
      try {
        const res = await fetch("/api/jellyfin/status", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) setLoading(false);
          return;
        }
        const data = (await res.json()) as { connections: JellyfinConnection[] };
        if (cancelled) return;
        const list = data.connections;
        const freshest = list
          .filter((c) => !!c.lastSyncedAt)
          .sort(
            (a, b) =>
              +new Date(b.lastSyncedAt!) - +new Date(a.lastSyncedAt!)
          )[0];
        setConn(freshest ?? list[0] ?? null);
        setLoading(false);
      } catch {
        if (!cancelled) setLoading(false);
      }
    }

    pollStatus();
    timer = setInterval(pollStatus, STATUS_POLL_MS);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

  // /api/jellyfin/sessions poller (adaptive 8s vs 30s).
  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;

    async function pollSessions() {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch("/api/jellyfin/sessions", { cache: "no-store" });
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as { sessions: ActiveSession[] };
        if (cancelled) return;
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      } catch {
        // network blips are fine — keep the previous list
      } finally {
        inFlight = false;
      }
    }

    function schedule() {
      const interval =
        sessions.length > 0 ? SESSION_POLL_ACTIVE_MS : SESSION_POLL_IDLE_MS;
      timer = setTimeout(async () => {
        await pollSessions();
        if (!cancelled) schedule();
      }, interval);
    }

    pollSessions();
    schedule();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [sessions.length]);

  // Dismiss the popup on outside-click / Escape / scroll. Only attached while
  // open so we don't pay the listener cost on every page when nothing is
  // showing. The popup is `position: absolute` under the header — without the
  // scroll listener, scrolling the page would leave a floating popup pinned
  // to coordinates its trigger button has already scrolled away from.
  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const root = rootRef.current;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onScroll() {
      setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  if (loading) {
    return (
      <span
        aria-label={tCommon("loading")}
        className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground"
      >
        <Loader2 className="h-3 w-3 animate-spin" />
      </span>
    );
  }
  if (!conn) {
    // No Jellyfin connection configured. The pill itself is a direct link
    // to the setup page — clicking it shouldn't open a popup, it should
    // take the user where they need to go.
    return (
      <a
        href="/settings/jellyfin"
        onClick={(e) => {
          e.preventDefault();
          router.push("/settings/jellyfin");
        }}
        aria-label={tSettings("jellyfinPillInactive")}
        className="inline-flex items-center gap-1.5 rounded-full bg-card/70 px-2.5 py-1 text-xs ring-1 ring-inset ring-zinc-400/30 transition hover:bg-card"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
        <Activity className="h-3 w-3 text-muted-foreground" />
        <span className="font-medium">{brandLabel}</span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">
          {tSettings("jellyfinPillInactive")}
        </span>
      </a>
    );
  }

  const tone = toneFor(conn.lastSyncStatus, conn.lastSyncedAt);
  const styles = TONE_STYLES[tone];
  const featured = pickFeaturedSession(sessions);

  const summary =
    tone === "ok" && conn.lastSyncSessions > 0
      ? tSettings("jellyfinSyncResult", {
          status: tSettings("jellyfinStatusOk"),
          sessions: conn.lastSyncSessions,
          resumes: conn.lastSyncResumes,
        })
      : tone === "ok"
      ? tSettings("jellyfinStatusNoSessions")
      : conn.lastSyncMessage || tSettings(TONE_I18N[tone]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={brandLabel}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-card/70 px-2.5 py-1 text-xs ring-1 ring-inset transition hover:bg-card",
          styles.ring,
          tone === "stale" && "opacity-60"
        )}
      >
        {featured ? (
          <FeaturedSessionRow session={featured} tSettings={tSettings} />
        ) : (
          <>
            <span className={cn("h-1.5 w-1.5 rounded-full", styles.dot)} />
            <Icon tone={tone} />
            <span className="font-medium">{brandLabel}</span>
            {conn.lastSyncSessions > 0 && tone === "ok" ? (
              <span className="ml-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-emerald-500/15 px-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                +{conn.lastSyncSessions}
              </span>
            ) : null}
          </>
        )}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={brandLabel}
          className="absolute right-0 top-full z-50 mt-2 w-80 rounded-lg border border-border bg-card p-3 text-foreground shadow-xl ring-1 ring-black/5"
        >
          {sessions.length > 0 ? (
            <div className="mb-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  {tSettings("jellyfinPillNowPlaying")}
                </p>
                <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  {sessions.length}
                </span>
              </div>
              <ul className="mt-2 space-y-1.5">
                {sessions.slice(0, MAX_SESSIONS_IN_POPUP).map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-md bg-muted/30 px-2 py-1 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {s.seriesName ?? s.mediaTitle}
                      </div>
                      <div className="truncate font-mono text-[10px] text-muted-foreground">
                        {ticksToHMS(s.positionTicks)} / {ticksToHMS(s.runtimeTicks)}
                        {s.username ? ` · ${s.username}` : ""}
                      </div>
                    </div>
                    {s.isPaused ? (
                      <Pause className="h-3 w-3 fill-current text-muted-foreground" />
                    ) : (
                      <Play className="h-3 w-3 fill-current text-emerald-500" />
                    )}
                  </li>
                ))}
              </ul>
              {sessions.length > MAX_SESSIONS_IN_POPUP ? (
                <p className="mt-1 text-[10px] text-muted-foreground">
                  +{sessions.length - MAX_SESSIONS_IN_POPUP} more
                </p>
              ) : null}
            </div>
          ) : (
            <p className="mb-3 text-[11px] text-muted-foreground">
              {tSettings("jellyfinPillNoActiveSessions")}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-widest text-muted-foreground">
                {tSettings("jellyfinPillTitle")}
              </p>
              <p className="truncate font-mono text-[11px] text-muted-foreground">
                {conn.serverUrl}
              </p>
            </div>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                tone === "ok" || tone === "no_sessions"
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", styles.dot)} />
              {tSettings(TONE_I18N[tone])}
            </span>
          </div>
          <p className="mt-2 text-xs text-foreground/90">{summary}</p>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] uppercase tracking-widest text-muted-foreground">
            <div>
              <p>{tSettings("jellyfinPillSessions")}</p>
              <p className="font-mono text-base text-foreground">
                {conn.lastSyncSessions}
              </p>
            </div>
            <div>
              <p>{tSettings("jellyfinPillResumes")}</p>
              <p className="font-mono text-base text-foreground">
                {conn.lastSyncResumes}
              </p>
            </div>
          </div>
          {conn.lastSyncedAt ? (
            <p className="mt-2 text-[10px] text-muted-foreground">
              {tSettings("jellyfinLastSync", {
                time: new Date(conn.lastSyncedAt).toLocaleString(),
              })}
            </p>
          ) : null}
          <a
            href="/settings/jellyfin"
            className="mt-2 inline-block text-xs text-primary underline-offset-2 hover:underline"
          >
            {tSettings("jellyfinPillManage")}
          </a>
        </div>
      ) : null}
    </div>
  );
}

const TICKS_PER_SECOND = 10_000_000;

function FeaturedSessionRow({
  session,
  tSettings,
}: {
  session: ActiveSession;
  tSettings: (
    key: string,
    values?: Record<string, string | number>
  ) => string;
}) {
  // Anchor on the last position reported by the server. While playing, we
  // advance locally once a second by re-rendering with `Date.now() - syncedAt`.
  // When the session prop changes (server poll, new session id), we re-anchor.
  const [syncedAt, setSyncedAt] = React.useState<number>(() => Date.now());
  const [basePositionTicks, setBasePositionTicks] = React.useState<number>(
    () => session.positionTicks
  );
  // Tick once per second so the bar advances smoothly. We use this value
  // purely as a render trigger — the actual ticks are derived below.
  const [, setTick] = React.useState(0);

  React.useEffect(() => {
    setSyncedAt(Date.now());
    setBasePositionTicks(session.positionTicks);
  }, [session.id, session.positionTicks]);

  React.useEffect(() => {
    if (session.isPaused) return; // no animation when paused
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [session.isPaused, session.id]);

  const elapsedSec = (Date.now() - syncedAt) / 1000;
  const displayedTicks =
    basePositionTicks + Math.max(0, elapsedSec) * TICKS_PER_SECOND;

  const ratio =
    session.runtimeTicks > 0
      ? Math.min(1, Math.max(0, displayedTicks / session.runtimeTicks))
      : 0;
  const barColor = session.isPaused
    ? "bg-zinc-400 dark:bg-zinc-500"
    : "bg-emerald-500";

  // Inject the locally-advanced position into a session-like view so the
  // SessionText below shows the smooth ticks instead of the stale baseline.
  const advanced: ActiveSession = React.useMemo(
    () => ({
      ...session,
      positionTicks: Math.floor(displayedTicks),
    }),
    // re-derive whenever displayedTicks or session changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, Math.floor(displayedTicks / TICKS_PER_SECOND)]
  );

  return (
    <span className="flex min-w-0 max-w-[9rem] flex-col gap-1 sm:max-w-[18rem]">
      <span className="flex min-w-0 items-center gap-1">
        {session.isPaused ? (
          <Pause className="h-3 w-3 fill-current text-muted-foreground" />
        ) : (
          <Play className="h-3 w-3 fill-current text-emerald-500" />
        )}
        <SessionText session={advanced} tSettings={tSettings} />
      </span>
      <span
        className="relative block h-1 w-full overflow-hidden rounded-full bg-muted/60 ring-1 ring-inset ring-border/60"
        aria-hidden
      >
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full", barColor)}
          style={{ width: `${ratio * 100}%` }}
        />
      </span>
    </span>
  );
}
