"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { StarRating } from "@/components/media/star-rating";
import { AddToListPopover } from "@/components/media/media-actions";
import {
  addGameProgress,
  addGameToWatchlist,
  markBacklog,
  markCompleted,
  markDropped,
  markPlaying,
  rateGame,
  type GameStatus,
} from "@/app/(app)/games/actions";

const statuses: GameStatus[] = ["want", "backlog", "playing", "completed", "dropped"];
const actions = {
  want: addGameProgress,
  backlog: markBacklog,
  playing: markPlaying,
  completed: markCompleted,
  dropped: markDropped,
};

export function GameActions({
  igdbId,
  inWatchlist,
  watched,
  status,
  rating,
}: {
  igdbId: number;
  inWatchlist: boolean;
  watched: boolean;
  status: GameStatus | null;
  rating: number | null;
}) {
  const t = useTranslations("games");
  const ta = useTranslations("actions");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [pending, start] = useTransition();
  // Mirror of `inWatchlist` so the outer trigger button updates
  // immediately when the popover's inline toggle fires (instead of
  // staying stuck on the SSR value until the next revalidation).
  const [inList, setInList] = useState(inWatchlist);
  const run = (label: string, task: () => Promise<unknown>) =>
    start(async () => {
      try {
        await task();
        push({ title: label, variant: "leaf" });
      } catch (error) {
        push({ title: tt("failed"), description: String(error), variant: "danger" });
      }
    });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <AddToListPopover
          tmdbId={igdbId}
          sourceId={String(igdbId)}
          mediaType="game"
          inWatchlist={inList}
          disabled={pending}
          onAddDefault={() =>
            run(tt("addedAnticipate.game"), () => addGameToWatchlist({ igdbId }))
          }
          onChangeInList={setInList}
        />
        {statuses.map((next) => (
          <Button
            key={next}
            variant={status === next ? "default" : "outline"}
            className="active:scale-95"
            disabled={pending}
            onClick={() => run(t(`status.${next}`), () => actions[next]({ igdbId }))}
          >
            {t(`status.${next}`)}
          </Button>
        ))}
      </div>
      {watched && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            {t("yourRating")}
          </span>
          <StarRating
            value={rating}
            disabled={pending}
            onChange={(score) =>
              run(tt("rated", { score }), () => rateGame({ igdbId, rating: score }))
            }
          />
          <span className="w-full text-xs text-muted-foreground">{ta("rate5Hint")}</span>
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
      )}
    </div>
  );
}
