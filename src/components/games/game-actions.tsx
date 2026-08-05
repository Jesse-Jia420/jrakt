"use client";

import { useTransition } from "react";
import { Loader2, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { addGameProgress, markBacklog, markCompleted, markDropped, markPlaying, rateGame, type GameStatus } from "@/app/(app)/games/actions";
import { useTranslations } from "next-intl";

const statuses: GameStatus[] = ["want", "backlog", "playing", "completed", "dropped"];
const actions = { want: addGameProgress, backlog: markBacklog, playing: markPlaying, completed: markCompleted, dropped: markDropped };

export function GameActions({ igdbId, status, rating }: { igdbId: number; status: GameStatus | null; rating: number | null }) {
  const t = useTranslations("games");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [pending, start] = useTransition();
  const run = (label: string, task: () => Promise<unknown>) => start(async () => { try { await task(); push({ title: label, variant: "leaf" }); } catch (error) { push({ title: tt("failed"), description: String(error), variant: "danger" }); } });
  return <div className="space-y-4"><div className="flex flex-wrap gap-2">{statuses.map((next) => <Button key={next} variant={status === next ? "default" : "outline"} disabled={pending} onClick={() => run(t(`status.${next}`), () => actions[next]({ igdbId }))}>{t(`status.${next}`)}</Button>)}</div><div className="flex flex-wrap items-center gap-0.5"><span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">{t("yourRating")}</span>{Array.from({ length: 10 }, (_, index) => index + 1).map((score) => <button key={score} disabled={pending} onClick={() => run(tt("rated", { score }), () => rateGame({ igdbId, rating: score }))} className="flex h-9 w-9 items-center justify-center rounded hover:bg-muted"><Star className={`h-4 w-4 ${rating && score <= rating ? "fill-accent text-accent" : "text-muted-foreground"}`} /></button>)}{pending && <Loader2 className="ml-2 h-4 w-4 animate-spin" />}</div></div>;
}
