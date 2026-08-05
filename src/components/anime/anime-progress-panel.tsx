"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import {
  markAnimeWatched,
  unmarkAnimeWatched,
} from "@/app/(app)/anime/actions";

export function AnimeProgressPanel({
  anilistId,
  episodes,
  watchedEpisodes,
}: {
  anilistId: number;
  episodes: number | null;
  watchedEpisodes: number;
}) {
  const t = useTranslations("anime");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();
  const [next, setNext] = useState<number>(
    Math.max(1, Math.min(episodes ?? 999, watchedEpisodes + 1))
  );

  function markOne(n: number) {
    startTransition(async () => {
      try {
        await markAnimeWatched({ anilistId, episodeNumber: n });
        push({ title: tt("markedWatched") || "Marked as watched", variant: "leaf" });
        setNext(Math.max(1, Math.min(episodes ?? 999, n + 1)));
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  function unmark(n: number) {
    startTransition(async () => {
      try {
        await unmarkAnimeWatched({ anilistId, episodeNumber: n });
        push({ title: "Unmarked", variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  return (
    <section className="space-y-3">
      <h2 className="font-serif text-xl">{t("yourProgress")}</h2>
      <p className="text-sm text-muted-foreground">
        {t("progressBody", {
          watched: watchedEpisodes,
          total: episodes ?? "—",
        })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="number"
          min={1}
          max={episodes ?? undefined}
          value={next}
          onChange={(e) => setNext(Math.max(1, Number(e.target.value) || 1))}
          className="w-24"
        />
        <Button onClick={() => markOne(next)} disabled={isPending}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {t("markWatched")}
        </Button>
        {watchedEpisodes > 0 && (
          <Button
            variant="outline"
            onClick={() => unmark(next - 1)}
            disabled={isPending || next - 1 < 1}
          >
            <X className="h-4 w-4" />
            {t("unmarkPrev")}
          </Button>
        )}
      </div>
    </section>
  );
}
