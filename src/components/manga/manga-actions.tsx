"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { StarRating } from "@/components/media/star-rating";
import { AddToListPopover } from "@/components/media/media-actions";
import { addMangaToWatchlist, rateManga } from "@/app/(app)/manga/actions";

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
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <AddToListPopover
          tmdbId={0}
          sourceId={String(anilistId)}
          mediaType="manga"
          inWatchlist={inList}
          disabled={pending}
          onAddDefault={() =>
            run(tt("addedAnticipate.manga"), () => addMangaToWatchlist({ anilistId }))
          }
          onChangeInList={setInList}
        />
        <div className="text-xs text-muted-foreground">
          {chapters != null ? `${chapters} ch` : ""}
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
              run(tt("rated", { score }), () => rateManga({ anilistId, score }))
            }
          />
          <span className="w-full text-xs text-muted-foreground">{t("rate5Hint")}</span>
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
      )}
    </div>
  );
}
