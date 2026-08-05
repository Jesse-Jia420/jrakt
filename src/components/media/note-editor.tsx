"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { upsertMediaNote } from "@/app/(app)/notes/actions";

export function NoteEditor({
  tmdbId,
  mediaType,
  initialNote,
}: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  initialNote: string | null;
}) {
  const t = useTranslations("notes");
  const [body, setBody] = useState(initialNote ?? "");
  const [saved, setSaved] = useState(initialNote ?? "");
  const [isPending, startTransition] = useTransition();
  const dirty = body !== saved;

  return (
    <section className="space-y-3">
      <h2 className="font-serif text-xl">{t("title")}</h2>
      <p className="text-xs text-muted-foreground">{t("private")}</p>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder={t("placeholder")}
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-primary"
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isPending || !dirty}
          onClick={() =>
            startTransition(async () => {
              await upsertMediaNote({ tmdbId, mediaType, body });
              setSaved(body.trim());
              setBody(body.trim());
            })
          }
        >
          {isPending ? t("saving") : t("save")}
        </Button>
        {dirty && <span className="text-xs text-muted-foreground">{t("unsaved")}</span>}
      </div>
    </section>
  );
}
