"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { StarRating } from "@/components/media/star-rating";
import { AddToListPopover } from "@/components/media/media-actions";
import { addAnimeToWatchlist, setAnimeStatus, rateAnime } from "@/app/(app)/anime/actions";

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
  const [pending, start] = useTransition();
  // Mirror of `inWatchlist` so the outer trigger button can update
  // immediately when the popover's inline toggle fires (without waiting
  // for the next page revalidation). Pattern matches MediaActions.
  const [inList, setInList] = useState(inWatchlist);
  const run = (label: string, task: () => Promise<unknown>) =>
    start(async () => {
      try {
        await task();
        push({ title: label, variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <AddToListPopover
            tmdbId={0}
            sourceId={String(anilistId)}
            mediaType="anime"
            inWatchlist={inList}
            disabled={pending}
            onAddDefault={() =>
              run(tt("addedAnticipate.anime"), () =>
                addAnimeToWatchlist({ anilistId })
              )
            }
            onChangeInList={setInList}
          />
          <div className="text-xs text-muted-foreground self-center">
            {episodes != null ? `${episodes} ep` : ""}
          </div>
        </div>
        {/* Status: inline horizontal button group. Avoids any popover/dropdown
            getting clipped by ancestor overflow:hidden containers. */}
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <Button
              key={s}
              size="sm"
              variant={status === s ? "default" : "outline"}
              className="active:scale-95"
              disabled={pending}
              onClick={() => run(ts(s), () => setAnimeStatus({ anilistId, status: s }))}
            >
              {ts(s)}
            </Button>
          ))}
        </div>
      </div>
      {watched && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            {t("rateMovie")}:
          </span>
          <StarRating
            value={rating}
            disabled={pending}
            onChange={(score) =>
              run(tt("rated", { score }), () => rateAnime({ anilistId, score }))
            }
          />
          <span className="w-full text-xs text-muted-foreground">{t("rate5Hint")}</span>
          {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      )}
    </div>
  );
}
