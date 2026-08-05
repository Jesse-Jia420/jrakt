"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Plus, Star, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import {
  addBookToWatchlist,
  removeBookFromWatchlist,
  setBookStatus,
  rateBook,
} from "@/app/(app)/books/actions";

const BOOK_STATUSES = ["reading", "finished", "dnf", "want"] as const;
type BookStatus = (typeof BOOK_STATUSES)[number];

export function BookActions({
  sourceId,
  inWatchlist,
  status,
  currentPage,
  rating,
}: {
  sourceId: string;
  inWatchlist: boolean;
  status: string;
  currentPage: number | null;
  rating: number | null;
}) {
  const t = useTranslations("actions");
  const tc = useTranslations("common");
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
                  ? removeBookFromWatchlist({ sourceId })
                  : addBookToWatchlist({ sourceId })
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
            {t(`bookStatus.${status as BookStatus}`)}
          </Button>
          {statusOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 min-w-[160px] rounded-md border border-border bg-card py-1 shadow-lg">
              {BOOK_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStatusOpen(false);
                    run(t(`bookStatus.${s}`), () =>
                      setBookStatus({ sourceId, status: s, currentPage })
                    );
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-muted"
                >
                  {t(`bookStatus.${s}`)}
                  {s === status && <Check className="h-3 w-3 text-primary" />}
                </button>
              ))}
            </div>
          )}
        </div>
        {currentPage != null && (
          <div className="text-xs text-muted-foreground">
            p. {currentPage}
          </div>
        )}
      </div>

      <div className="-mx-1 flex flex-wrap items-center gap-0.5 px-1">
        <span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">
          {tc("rate")}:
        </span>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <button
            key={n}
            disabled={isPending}
            onClick={() => run(tt("rated", { score: n }), () => rateBook({ sourceId, score: n }))}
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
