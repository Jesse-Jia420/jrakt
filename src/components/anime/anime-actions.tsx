"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Plus, Star, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import {
  addAnimeToWatchlist,
  removeAnimeFromWatchlist,
  setAnimeStatus,
  rateAnime,
} from "@/app/(app)/anime/actions";

const STATUSES = ["planning", "watching", "completed", "paused", "dropped", "rewatching"] as const;

export function AnimeActions({
  anilistId,
  inWatchlist,
  watched,
  rating,
  status,
  episodes,
}: {
  anilistId: number;
  inWatchlist: boolean;
  watched: boolean;
  rating: number | null;
  status: string;
  episodes: number | null;
}) {
  const t = useTranslations("actions");
  const ts = useTranslations("status");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();
  const [statusOpen, setStatusOpen] = useState(false);

  function run(label: string, fn: () => Promise<unknown>) {
    startTransition(async () => {
      try {
        await fn();
        push({ title: label, variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Button
          variant="outline"
          disabled={isPending}
          onClick={() =>
            run(
              inWatchlist ? tt("removedFromWatchlist") : tt("addedToWatchlist"),
              () =>
                inWatchlist
                  ? removeAnimeFromWatchlist({ anilistId })
                  : addAnimeToWatchlist({ anilistId })
            )
          }
        >
          {inWatchlist ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {inWatchlist ? t("inWatchlist") : t("addToWatchlist")}
        </Button>
        <div className="relative">
          <Button
            variant="outline"
            className="w-full"
            disabled={isPending}
            onClick={() => setStatusOpen((v) => !v)}
          >
            {ts(status as "planning")}
          </Button>
          {statusOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 min-w-[160px] rounded-md border border-border bg-card py-1 shadow-lg">
              {STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStatusOpen(false);
                    run(ts(s), () => setAnimeStatus({ anilistId, status: s }));
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-muted"
                >
                  {ts(s)}
                  {s === status && <Check className="h-3 w-3 text-primary" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {episodes != null ? `${episodes} ep` : ""}
        </div>
      </div>

      <div className="-mx-1 flex flex-wrap items-center gap-0.5 px-1">
        <span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">
          {useTranslations("common")("rate")}:
        </span>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <button
            key={n}
            disabled={isPending}
            onClick={() => run(tt("rated", { score: n }), () => rateAnime({ anilistId, score: n }))}
            className="flex h-9 w-9 items-center justify-center rounded hover:bg-muted active:bg-muted"
            title={`${n}/10`}
          >
            <Star
              className={
                "h-4 w-4 " +
                (rating && n <= rating ? "fill-accent text-accent" : "text-muted-foreground")
              }
            />
          </button>
        ))}
        {rating != null && <span className="ml-2 text-sm text-muted-foreground">{rating}/10</span>}
        {isPending && <Loader2 className="ml-2 h-4 w-4 animate-spin text-muted-foreground" />}
      </div>
    </div>
  );
}
