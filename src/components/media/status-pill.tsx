"use client";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { STATUSES, type Status } from "@/lib/status";
import { setStatus } from "@/app/(app)/status/actions";

const VARIANT_CLASSES: Record<Status, string> = {
  planning: "bg-muted text-muted-foreground",
  watching: "bg-primary/20 text-primary",
  completed: "bg-leaf/20 text-leaf",
  paused: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
  dropped: "bg-danger/20 text-danger",
  rewatching: "bg-accent/20 text-accent",
};

export interface StatusPillProps {
  tmdbId: number;
  mediaType: "movie" | "tv";
  current: Status;
  scope?: "show" | "movie";
  /** Compact mode for poster cards; larger size for detail pages. */
  size?: "sm" | "md";
}

export function StatusPill({ tmdbId, mediaType, current, scope, size = "md" }: StatusPillProps) {
  const ts = useTranslations("status");
  const ta = useTranslations("actions");
  const [status, setCurrentStatus] = useState<Status>(current);
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [loadingStatus, setLoadingStatus] = useState<Status | null>(null);

  function pick(next: Status) {
    if (next === status) {
      setOpen(false);
      return;
    }
    setLoadingStatus(next);
    startTransition(async () => {
      try {
        await setStatus({ tmdbId, mediaType, status: next, scope });
        setCurrentStatus(next);
      } catch {
        // silent — UI keeps the previous state
      } finally {
        setLoadingStatus(null);
        setOpen(false);
      }
    });
  }

  const sizeClasses = size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-3 py-1 text-xs";

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={isPending}
        className={
          "inline-flex items-center gap-1 rounded-full font-medium ring-1 ring-inset ring-black/5 transition hover:opacity-90 " +
          VARIANT_CLASSES[status] +
          " " +
          sizeClasses
        }
        aria-label={ta("changeStatus")}
      >
        {isPending && loadingStatus === null ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <span className="font-medium">{ts(status)}</span>
        )}
        <ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      {open && (
        <div className="absolute left-0 bottom-full z-30 mb-1 max-h-[60vh] overflow-y-auto min-w-[140px] rounded-md border border-border bg-card py-1 shadow-lg">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => pick(s)}
              disabled={isPending && loadingStatus !== s}
              className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-xs hover:bg-muted"
            >
              <span className="flex items-center gap-2">
                <span className={"inline-block h-2 w-2 rounded-full " + VARIANT_CLASSES[s].split(" ")[0]} />
                {ts(s)}
              </span>
              {s === status && <Check className="h-3 w-3 text-primary" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}