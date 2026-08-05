"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function ImportForm() {
  const t = useTranslations("settingsData");
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:text-foreground"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          setFileName(file?.name ?? null);
          setResult(null);
          setError(null);
        }}
      />
      <Button
        type="button"
        disabled={isPending || !fileName}
        onClick={() => {
          const file = inputRef.current?.files?.[0];
          if (!file) return;
          startTransition(async () => {
            setError(null);
            setResult(null);
            try {
              const text = await file.text();
              const json = JSON.parse(text);
              const res = await fetch("/api/me/import.json", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(json),
              });
              const data = await res.json();
              if (!res.ok) {
                setError(data.details ?? data.error ?? t("importFailed"));
                return;
              }
              const s = data.summary;
              setResult(
                t("importResult", {
                  history: s.history,
                  ratings: s.ratings,
                  watchlist: s.watchlist,
                  episodes: s.episodeProgress,
                  lists: s.lists,
                  skipped: s.skipped,
                })
              );
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          });
        }}
      >
        {isPending ? t("importing") : t("importButton")}
      </Button>
      {fileName && <p className="text-xs text-muted-foreground">{fileName}</p>}
      {result && <p className="text-sm text-leaf">{result}</p>}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
