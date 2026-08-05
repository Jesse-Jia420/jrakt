"use client";

import { useTransition } from "react";
import { Check, X, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  bulkMarkSeasonWatched,
  markSeasonUnwatched,
} from "@/app/(app)/shows/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";

export interface SeasonActionsProps {
  tmdbId: number;
  seasonNumber: number;
  totalEpisodes: number;
  watchedCount: number;
}

export function SeasonActions(props: SeasonActionsProps) {
  const ta = useTranslations("actions");
  const tt = useTranslations("toasts");
  const ts = useTranslations("shows");
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();

  const allWatched = props.watchedCount === props.totalEpisodes && props.totalEpisodes > 0;

  function markAll() {
    startTransition(async () => {
      try {
        const res = await bulkMarkSeasonWatched({
          tmdbId: props.tmdbId,
          mediaType: "tv",
          seasonNumber: props.seasonNumber,
        });
        push({
          title: ts("episodeCount", { watched: res.count, total: props.totalEpisodes }),
          variant: "leaf",
        });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  function unmarkAll() {
    startTransition(async () => {
      try {
        await markSeasonUnwatched({
          tmdbId: props.tmdbId,
          mediaType: "tv",
          seasonNumber: props.seasonNumber,
        });
        push({ title: ts("markSeasonUnwatched"), variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  if (allWatched) {
    return (
      <Button variant="outline" onClick={unmarkAll} disabled={isPending}>
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <X className="h-4 w-4" />
        )}
        {ts("markSeasonUnwatched")}
      </Button>
    );
  }

  return (
    <Button variant="default" onClick={markAll} disabled={isPending}>
      {isPending ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Check className="h-4 w-4" />
      )}
      {ts("markSeasonWatched")}
    </Button>
  );
}
