"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { updateHoursPlayed, type GameStatus } from "@/app/(app)/games/actions";
import { useTranslations } from "next-intl";

export function GameProgressPanel({ igdbId, status, hoursPlayed, startedAt, finishedAt }: { igdbId: number; status: GameStatus | null; hoursPlayed: number | null; startedAt: Date | null; finishedAt: Date | null }) {
  const t = useTranslations("games");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [hours, setHours] = useState(hoursPlayed ?? 0);
  const [pending, start] = useTransition();
  return <section className="space-y-3"><h2 className="font-serif text-xl">{t("yourProgress")}</h2><p className="text-sm text-muted-foreground">{t("progressLine", { status: t(`status.${status ?? "want"}`), hours: hoursPlayed ?? 0, started: startedAt ? new Date(startedAt).toLocaleDateString() : "—", finished: finishedAt ? new Date(finishedAt).toLocaleDateString() : "—" })}</p><div className="flex items-center gap-2"><Input type="number" min={0} step={1} value={hours} onChange={(event) => setHours(Math.max(0, Math.trunc(Number(event.target.value) || 0)))} className="w-28" /><Button disabled={pending} onClick={() => start(async () => { try { await updateHoursPlayed({ igdbId, hoursPlayed: hours }); push({ title: t("hoursSaved"), variant: "leaf" }); } catch (error) { push({ title: tt("failed"), description: String(error), variant: "danger" }); } })}>{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("saveHours")}</Button></div></section>;
}
