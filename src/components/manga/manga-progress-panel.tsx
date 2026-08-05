"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import {
  markMangaChapterRead,
  unmarkMangaChapterRead,
} from "@/app/(app)/manga/actions";

interface ProgressRow {
  id: string;
  chapter: number;
  readAt: Date | string;
}

export function MangaProgressPanel({
  anilistId,
  chapters,
  progress,
}: {
  anilistId: number;
  chapters: number | null;
  progress: ProgressRow[];
}) {
  const t = useTranslations("manga");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();
  const latest = progress[0]?.chapter ?? 0;
  const [next, setNext] = useState<number>(
    Math.max(1, Math.min(chapters ?? 99999, latest + 1))
  );

  function read() {
    startTransition(async () => {
      try {
        await markMangaChapterRead({ anilistId, chapter: next });
        push({ title: t("markedRead") || "Marked as read", variant: "leaf" });
        setNext(Math.max(1, Math.min(chapters ?? 99999, next + 1)));
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  function unmark(id: string) {
    startTransition(async () => {
      try {
        await unmarkMangaChapterRead({ anilistId, progressId: id });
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
          read: progress.length,
          latest: latest,
          total: chapters ?? "—",
        })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="number"
          min={1}
          max={chapters ?? undefined}
          value={next}
          onChange={(e) => setNext(Math.max(1, Number(e.target.value) || 1))}
          className="w-24"
        />
        <Button onClick={read} disabled={isPending}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {t("markRead")}
        </Button>
      </div>
      {progress.length > 0 && (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {progress.slice(0, 8).map((p) => (
            <li key={p.id} className="flex items-center justify-between rounded border border-border bg-card px-3 py-1.5">
              <span>
                #{p.chapter} · {new Date(p.readAt).toLocaleDateString()}
              </span>
              <button
                type="button"
                disabled={isPending}
                onClick={() => unmark(p.id)}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Unmark"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
