"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { StarRating } from "@/components/media/star-rating";
import { AddToListPopover } from "@/components/media/media-actions";
import { addBookToWatchlist, setBookStatus, rateBook } from "@/app/(app)/books/actions";

const BOOK_STATUSES = ["reading", "finished", "dnf", "want"] as const;
type BookStatus = (typeof BOOK_STATUSES)[number];

export function BookActions({
  sourceId,
  inWatchlist,
  watched,
  status,
  currentPage,
  rating,
}: {
  sourceId: string;
  inWatchlist: boolean;
  watched: boolean;
  status: string;
  currentPage: number | null;
  rating: number | null;
}) {
  const t = useTranslations("books");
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
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <AddToListPopover
            tmdbId={0}
            sourceId={sourceId}
            mediaType="book"
            inWatchlist={inList}
            disabled={pending}
            onAddDefault={() =>
              run(tt("addedAnticipate.book"), () => addBookToWatchlist({ sourceId }))
            }
            onChangeInList={setInList}
          />
          {currentPage != null && (
            <div className="text-xs text-muted-foreground self-center">
              p. {currentPage}
            </div>
          )}
        </div>
        {/* Status: inline horizontal button group. Avoids any popover/dropdown
            getting clipped by ancestor overflow:hidden containers. */}
        <div className="flex flex-wrap gap-1.5">
          {BOOK_STATUSES.map((s) => (
            <Button
              key={s}
              size="sm"
              variant={status === s ? "default" : "outline"}
              className="active:scale-95"
              disabled={pending}
              onClick={() =>
                run(t(`bookStatus.${s}`), () =>
                  setBookStatus({ sourceId, status: s, currentPage })
                )
              }
            >
              {t(`bookStatus.${s}`)}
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
              run(tt("rated", { score }), () => rateBook({ sourceId, score }))
            }
          />
          <span className="w-full text-xs text-muted-foreground">{t("rate5Hint")}</span>
          {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      )}
    </div>
  );
}
