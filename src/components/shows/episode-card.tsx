"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { Check, Circle, Star, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn, tmdbImage } from "@/lib/utils";
import {
  markEpisodeWatched,
  unmarkEpisodeWatched,
  rateEpisode,
} from "@/app/(app)/shows/actions";

export interface EpisodeCardProps {
  tmdbId: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  overview: string;
  stillPath: string | null;
  airDate: string | null;
  runtime: number | null;
  watched: boolean;
  rating: number | null;
  highlight?: boolean;
}

export function EpisodeCard(props: EpisodeCardProps) {
  const { tmdbId, seasonNumber, episodeNumber } = props;
  const tActions = useTranslations("actions");
  const tToasts = useTranslations("toasts");
  const tCommon = useTranslations("common");
  const [isPending, startTransition] = useTransition();
  const [optimisticWatched, setOptimisticWatched] = useState(props.watched);
  const [optimisticRating, setOptimisticRating] = useState<number | null>(props.rating);
  const [ratingOpen, setRatingOpen] = useState(false);

  const still = tmdbImage(props.stillPath, "w300");
  const code = `S${seasonNumber}E${episodeNumber}`;

  function toggleWatched() {
    const next = !optimisticWatched;
    setOptimisticWatched(next);
    startTransition(async () => {
      try {
        if (next) {
          await markEpisodeWatched({
            tmdbId,
            mediaType: "tv",
            seasonNumber,
            episodeNumber,
          });
        } else {
          await unmarkEpisodeWatched({
            tmdbId,
            mediaType: "tv",
            seasonNumber,
            episodeNumber,
          });
        }
      } catch {
        // Revert on failure.
        setOptimisticWatched(!next);
      }
    });
  }

  function setRating(score: number) {
    const previous = optimisticRating;
    setOptimisticRating(score);
    setRatingOpen(false);
    startTransition(async () => {
      try {
        await rateEpisode({
          tmdbId,
          mediaType: "tv",
          seasonNumber,
          episodeNumber,
          score,
        });
      } catch {
        setOptimisticRating(previous);
      }
    });
  }

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-lg border bg-card transition-colors",
        props.highlight
          ? "border-primary ring-2 ring-primary/30"
          : "border-border hover:border-primary/40",
        optimisticWatched && !props.highlight && "border-leaf/40"
      )}
    >
      <div className="episode-still relative aspect-video w-full overflow-hidden bg-ink-800">
        {still ? (
          <Image
            src={still}
            alt={props.name}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 16vw"
            className={cn(
              "object-cover transition-opacity duration-200",
              optimisticWatched && "opacity-60"
            )}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 text-sm font-medium text-muted-foreground">
            {code}
          </div>
        )}
        {/* Episode code chip — top left */}
        <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-mono font-medium tracking-wide text-white">
          {code}
        </span>
        {/* Watched indicator — top right */}
        <button
          type="button"
          onClick={toggleWatched}
          disabled={isPending}
          aria-label={optimisticWatched ? tActions("watched") : tActions("markWatched")}
          className={cn(
            "absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full shadow-md transition-colors",
            optimisticWatched
              ? "bg-leaf text-white hover:bg-leaf/90"
              : "bg-black/70 text-white hover:bg-black/90",
            isPending && "opacity-50"
          )}
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : optimisticWatched ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Circle className="h-3.5 w-3.5" />
          )}
        </button>
        {/* Air date bottom-left */}
        {props.airDate && (
          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
            {props.airDate}
          </span>
        )}
        {/* Rating pill bottom-right */}
        {optimisticRating != null && (
          <button
            type="button"
            onClick={() => setRatingOpen((v) => !v)}
            aria-label={tActions("rateMovie")}
            className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-medium text-white shadow-md hover:bg-accent/90"
          >
            <Star className="h-2.5 w-2.5 fill-white text-white" />
            {optimisticRating}
          </button>
        )}
        {optimisticRating == null && (
          <button
            type="button"
            onClick={() => setRatingOpen((v) => !v)}
            aria-label={tActions("rateMovie")}
            className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white opacity-0 shadow-md transition-opacity hover:bg-black/90 group-hover:opacity-100"
          >
            <Star className="h-2.5 w-2.5" />
            {tCommon("rate")}
          </button>
        )}
      </div>

      {/* Rating popover */}
      {ratingOpen && (
        <div className="absolute right-1.5 top-9 z-10 flex flex-col gap-1 rounded-md border border-border bg-popover p-2 shadow-lg animate-fade-in">
          <div className="flex flex-wrap gap-0.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <button
                key={n}
                type="button"
                disabled={isPending}
                onClick={() => setRating(n)}
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded text-xs hover:bg-muted",
                  optimisticRating != null && n <= optimisticRating
                    ? "text-accent"
                    : "text-muted-foreground"
                )}
                aria-label={tActions("rateOutOf", { score: n })}
              >
                <Star
                  className={cn(
                    "h-3.5 w-3.5",
                    optimisticRating != null && n <= optimisticRating && "fill-accent"
                  )}
                />
              </button>
            ))}
          </div>
          {optimisticRating != null && (
            <button
              type="button"
              onClick={() => setRatingOpen(false)}
              className="text-[10px] text-muted-foreground hover:text-foreground"
            >
              {tCommon("cancel")}
            </button>
          )}
        </div>
      )}

      <div className="p-2.5">
        <h3 className="line-clamp-1 text-sm font-medium" title={props.name}>
          {props.name}
        </h3>
        <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
          {props.runtime && <span>{props.runtime}m</span>}
          {props.airDate && <span>· {props.airDate.slice(0, 4)}</span>}
        </div>
      </div>
    </div>
  );
}
