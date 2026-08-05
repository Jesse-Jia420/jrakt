"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { StarRating } from "@/components/media/star-rating";
import { AddToListPopover } from "@/components/media/media-actions";
import { addBookToWatchlist, setBookStatus, rateBook } from "@/app/(app)/books/actions";

const BOOK_STATUSES = ["reading", "finished", "dnf", "want"] as const;
type BookStatus = (typeof BOOK_STATUSES)[number];

export function BookActions({ sourceId, inWatchlist, watched, status, currentPage, rating }: { sourceId: string; inWatchlist: boolean; watched: boolean; status: string; currentPage: number | null; rating: number | null }) {
  const t = useTranslations("actions"); const tt = useTranslations("toasts"); const { push } = useToast(); const [pending, start] = useTransition(); const [statusOpen, setStatusOpen] = useState(false);
  const run = (label: string, task: () => Promise<unknown>) => start(async () => { try { await task(); push({ title: label, variant: "leaf" }); } catch (e) { push({ title: tt("failed"), description: String(e), variant: "danger" }); } });
  return <div className="space-y-4"><div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><AddToListPopover tmdbId={0} sourceId={sourceId} mediaType="book" inWatchlist={inWatchlist} disabled={pending} onAddDefault={() => run(tt("addedToWatchlist"), () => addBookToWatchlist({ sourceId }))} /><div className="relative"><Button variant="outline" className="w-full active:scale-95" disabled={pending} onClick={() => setStatusOpen((v) => !v)}>{t(`bookStatus.${status as BookStatus}`)}</Button>{statusOpen && <div className="absolute left-0 top-full z-30 mt-1 min-w-[160px] rounded-md border border-border bg-card py-1 shadow-lg">{BOOK_STATUSES.map((s) => <button key={s} type="button" onClick={() => { setStatusOpen(false); run(t(`bookStatus.${s}`), () => setBookStatus({ sourceId, status: s, currentPage })); }} className="flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-muted">{t(`bookStatus.${s}`)}{s === status && <Check className="h-3 w-3 text-primary" />}</button>)}</div>}</div>{currentPage != null && <div className="text-xs text-muted-foreground">p. {currentPage}</div>}</div>{watched && <div className="flex flex-wrap items-center gap-2"><span className="text-xs uppercase tracking-wide text-muted-foreground">{t("rateMovie")}:</span><StarRating value={rating} disabled={pending} onChange={(score) => run(tt("rated", { score }), () => rateBook({ sourceId, score }))} /><span className="w-full text-xs text-muted-foreground">{t("rate5Hint")}</span>{pending && <Loader2 className="h-4 w-4 animate-spin" />}</div>}</div>;
}
