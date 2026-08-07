"use client";

import * as React from "react";
import { Activity, CheckCircle2, AlertCircle, Loader2, Pause } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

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

const POLL_INTERVAL_MS = 30_000;
const STALE_AFTER_MS = 30 * 60 * 1000; // 30 min — pill shows but loses the "fresh" ring

type Tone = "ok" | "auth_failed" | "not_found" | "unreachable" | "partial" | "no_sessions" | "no_user" | "idle" | "stale";

/**
 * Maps a connection's last-known sync state to a UI tone. The pill is
 * always shown when an enabled connection exists (the user wants to see
 * "I have a connection and this is its current health"); the `stale`
 * tone is only used when a sync result is on file but is older than
 * STALE_AFTER_MS — it dims the ring but does NOT hide the pill.
 */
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

// Translates a tone to its `jellyfinStatus*` key under settings.jellyfin.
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

// IntlMessages is declared in src/i18n/global.d.ts; we type as `string` here
// to keep the component self-contained.

/**
 * Header pill that surfaces the most recent Jellyfin sync result for the
 * signed-in user. Polls /api/jellyfin/status every 30s. Renders nothing
 * if the user has no enabled Jellyfin connections. Stale sync results
 * (older than STALE_AFTER_MS) keep the pill visible but dim it, so the
 * user can always tell "I have a connection and this is its current
 * health" without it disappearing mid-session.
 */
export function JellyfinStatusPill() {
  const tSettings = useTranslations("settings.jellyfin");
  const tCommon = useTranslations("common");
  const [conn, setConn] = React.useState<JellyfinConnection | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function poll() {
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
          .sort((a, b) => +new Date(b.lastSyncedAt!) - +new Date(a.lastSyncedAt!))[0];
        setConn(freshest ?? list[0] ?? null);
        setLoading(false);
      } catch {
        if (!cancelled) setLoading(false);
      }
    }

    poll();
    timer = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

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
  if (!conn) return null;
  const tone = toneFor(conn.lastSyncStatus, conn.lastSyncedAt);
  const styles = TONE_STYLES[tone];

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
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={tSettings("jellyfin")}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-card/70 px-2.5 py-1 text-xs ring-1 ring-inset transition hover:bg-card",
          styles.ring,
          // Stale (last sync > 30 min ago) pills get a dimmer treatment so
          // users can tell at a glance whether the status is current.
          tone === "stale" && "opacity-60"
        )}
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", styles.dot)} />
        <Icon tone={tone} />
        <span className="font-medium">{tSettings("jellyfin")}</span>
        {conn.lastSyncSessions > 0 && tone === "ok" ? (
          <span className="ml-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-emerald-500/15 px-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
            +{conn.lastSyncSessions}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={tSettings("jellyfin")}
          className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-border bg-card p-3 text-foreground shadow-xl ring-1 ring-black/5"
        >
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
              <p className="font-mono text-base text-foreground">{conn.lastSyncSessions}</p>
            </div>
            <div>
              <p>{tSettings("jellyfinPillResumes")}</p>
              <p className="font-mono text-base text-foreground">{conn.lastSyncResumes}</p>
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