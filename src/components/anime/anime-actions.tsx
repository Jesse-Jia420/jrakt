"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { StarRating } from "@/components/media/star-rating";
import { AddToListPopover } from "@/components/media/media-actions";
import { addAnimeToWatchlist, setAnimeStatus, rateAnime } from "@/app/(app)/anime/actions";

const STATUSES = ["planning", "watching", "completed", "paused", "dropped", "rewatching"] as const;

export function AnimeActions({ anilistId, inWatchlist, watched, rating, status, episodes }: { anilistId: number; inWatchlist: boolean; watched: boolean; rating: number | null; status: string; episodes: number | null }) {
  const t = useTranslations("actions"); const ts = useTranslations("status"); const tt = useTranslations("toasts");
  const { push } = useToast(); const [pending, start] = useTransition(); const [open, setOpen] = useState(false); const [statusOpen, setStatusOpen] = useState(false);
  const run = (label: string, task: () => Promise<unknown>) => start(async () => { try { await task(); push({ title: label, variant: "leaf" }); } catch (e) { push({ title: tt("failed"), description: String(e), variant: "danger" }); } });
  return <div className="space-y-4"><div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><AddToListPopover tmdbId={0} sourceId={String(anilistId)} mediaType="anime" inWatchlist={inWatchlist} disabled={pending} onAddDefault={() => run(tt("addedToWatchlist"), () => addAnimeToWatchlist({ anilistId }))} /><div className="relative"><Button variant="outline" className="w-full active:scale-95" disabled={pending} onClick={() => setStatusOpen((v) => !v)}>{ts(status as "planning")}</Button>{statusOpen && <div className="absolute left-0 top-full z-30 mt-1 min-w-[160px] rounded-md border border-border bg-card py-1 shadow-lg">{STATUSES.map((s) => <button key={s} type="button" onClick={() => { setStatusOpen(false); run(ts(s), () => setAnimeStatus({ anilistId, status: s })); }} className="flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-muted">{ts(s)}{s === status && <Check className="h-3 w-3 text-primary" />}</button>)}</div>}</div><div className="text-xs text-muted-foreground">{episodes != null ? `${episodes} ep` : ""}</div></div>{watched && <div className="flex flex-wrap items-center gap-2"><span className="text-xs uppercase tracking-wide text-muted-foreground">{t("rateMovie")}:</span><StarRating value={rating} disabled={pending} onChange={(score) => run(tt("rated", { score }), () => rateAnime({ anilistId, score }))} /><span className="w-full text-xs text-muted-foreground">{t("rate5Hint")}</span>{pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}</div>}</div>;
}
