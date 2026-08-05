"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Plus, Star, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import {
  addMangaToWatchlist,
  removeMangaFromWatchlist,
  rateManga,
} from "@/app/(app)/manga/actions";

export function MangaActions({
  anilistId,
  inWatchlist,
  watched,
  rating,
  chapters,
}: {
  anilistId: number;
  inWatchlist: boolean;
  watched: boolean;
  rating: number | null;
  chapters: number | null;
}) {
  const t = useTranslations("actions");
  const tc = useTranslations("common");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();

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
                  ? removeMangaFromWatchlist({ anilistId })
                  : addMangaToWatchlist({ anilistId })
            )
          }
        >
          {inWatchlist ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {inWatchlist ? t("inWatchlist") : t("addToWatchlist")}
        </Button>
        <div className="text-xs text-muted-foreground">
          {chapters != null ? `${chapters} ch` : ""}
        </div>
      </div>

      <div className="-mx-1 flex flex-wrap items-center gap-0.5 px-1">
        <span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">
          {tc("rate")}:
        </span>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <button
            key={n}
            disabled={isPending}
            onClick={() => run(tt("rated", { score: n }), () => rateManga({ anilistId, score: n }))}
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
