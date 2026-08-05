"use client";
import { useState, useTransition } from "react";
import { Check, Plus, Star, Edit3, Eye } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import {
  addToWatchlist,
  markWatched,
  removeFromWatchlist,
  rateMedia,
  upsertReview,
} from "@/app/(app)/actions";

export interface MediaActionsProps {
  tmdbId: number;
  mediaType: "movie" | "tv";
  inWatchlist: boolean;
  watched: boolean;
  rating: number | null;
  review: string | null;
}

export function MediaActions(props: MediaActionsProps) {
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewText, setReviewText] = useState(props.review ?? "");

  function withToast(label: string, fn: () => Promise<void>) {
    startTransition(async () => {
      try {
        await fn();
        push({ title: label, variant: "leaf" });
      } catch (e) {
        push({ title: "Failed", description: String(e), variant: "danger" });
      }
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          variant={props.watched ? "leaf" : "outline"}
          onClick={() =>
            withToast(props.watched ? "Already watched" : "Marked as watched", () =>
              markWatched({ tmdbId: props.tmdbId, mediaType: props.mediaType })
            )
          }
          disabled={isPending}
        >
          <Eye className="h-4 w-4" />
          {props.watched ? "Watched" : "Mark watched"}
        </Button>

        <Button
          variant={props.inWatchlist ? "default" : "outline"}
          onClick={() =>
            withToast(
              props.inWatchlist ? "Removed from watchlist" : "Added to watchlist",
              props.inWatchlist
                ? () => removeFromWatchlist({ tmdbId: props.tmdbId, mediaType: props.mediaType })
                : () => addToWatchlist({ tmdbId: props.tmdbId, mediaType: props.mediaType })
            )
          }
          disabled={isPending}
        >
          <Plus className="h-4 w-4" />
          {props.inWatchlist ? "In watchlist" : "Watchlist"}
        </Button>

        <Button
          variant="outline"
          onClick={() => setReviewOpen((v) => !v)}
        >
          <Edit3 className="h-4 w-4" />
          {props.review ? "Edit review" : "Write review"}
        </Button>
      </div>

      <div className="flex items-center gap-1">
        <span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">Rate:</span>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <button
            key={n}
            disabled={isPending}
            onClick={() =>
              withToast(`Rated ${n}/10`, () =>
                rateMedia({ tmdbId: props.tmdbId, mediaType: props.mediaType, score: n })
              )
            }
            className="rounded p-1 hover:bg-muted"
            title={`${n}/10`}
          >
            <Star
              className={
                "h-4 w-4 " +
                (props.rating && n <= props.rating
                  ? "fill-accent text-accent"
                  : "text-muted-foreground")
              }
            />
          </button>
        ))}
        {props.rating != null && (
          <span className="ml-2 text-sm text-muted-foreground">{props.rating}/10</span>
        )}
      </div>

      {reviewOpen && (
        <div className="rounded-lg border border-border bg-card p-4">
          <textarea
            value={reviewText}
            onChange={(e) => setReviewText(e.target.value)}
            placeholder="What did you think? (Markdown supported)"
            className="min-h-[120px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setReviewOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={isPending}
              onClick={() =>
                withToast("Review saved", () =>
                  upsertReview({
                    tmdbId: props.tmdbId,
                    mediaType: props.mediaType,
                    body: reviewText,
                  }).then(() => setReviewOpen(false))
                )
              }
            >
              Save review
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}