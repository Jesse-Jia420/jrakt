"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { setBookStatus } from "@/app/(app)/books/actions";

export function BookProgressPanel({
  sourceId,
  status,
  currentPage,
  pageCount,
  startedAt,
  finishedAt,
}: {
  sourceId: string;
  status: string;
  currentPage: number | null;
  pageCount: number | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}) {
  const t = useTranslations("books");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [isPending, startTransition] = useTransition();
  const [page, setPage] = useState<number>(currentPage ?? 0);

  function setStatus(next: "reading" | "finished" | "dnf" | "want", withPage = true) {
    startTransition(async () => {
      try {
        await setBookStatus({
          sourceId,
          status: next,
          currentPage: withPage ? page : null,
        });
        push({ title: t(`bookStatus.${next}`), variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  return (
    <section className="space-y-3">
      <h2 className="font-serif text-xl">{t("yourProgress")}</h2>
      <p className="text-sm text-muted-foreground">
        {t("statusLine", {
          status: t(`bookStatus.${status}`),
          page: currentPage ?? 0,
          total: pageCount ?? "—",
          started: startedAt ? new Date(startedAt).toLocaleDateString() : "—",
          finished: finishedAt ? new Date(finishedAt).toLocaleDateString() : "—",
        })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="number"
          min={0}
          max={pageCount ?? undefined}
          value={page}
          onChange={(e) => setPage(Math.max(0, Number(e.target.value) || 0))}
          className="w-24"
        />
        <Button onClick={() => setStatus("reading")} disabled={isPending}>
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {t("markReading")}
        </Button>
        <Button variant="outline" onClick={() => setStatus("finished")} disabled={isPending}>
          {t("markFinished")}
        </Button>
        <Button variant="outline" onClick={() => setStatus("dnf", false)} disabled={isPending}>
          {t("markDnf")}
        </Button>
      </div>
    </section>
  );
}
