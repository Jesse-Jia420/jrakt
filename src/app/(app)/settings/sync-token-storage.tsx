"use client";

import { useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Matches the constant in `lists/[id]/copy-radarr-url-button.tsx` — kept
// duplicated to avoid a cross-feature import dependency.
const STORAGE_KEY_TOKENS = "jrakt:radarr-tokens";

export type StoredToken = {
  /** SyncToken.id (server-side row id) this raw value belongs to */
  id: string;
  /** User label — typically the SyncToken.name from /settings */
  label: string;
  /** The raw token, format "jkt_…" — kept client-side only */
  raw: string;
};

function readTokens(): StoredToken[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_TOKENS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is StoredToken =>
        t &&
        typeof t.id === "string" &&
        typeof t.label === "string" &&
        typeof t.raw === "string",
    );
  } catch {
    return [];
  }
}

function writeTokens(tokens: StoredToken[]) {
  window.localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(tokens));
}

/**
 * Lets the user paste + label their raw sync tokens so the "Copy Radarr URL"
 * button on /lists/[id] can compose a working URL client-side. jrakt only
 * stores token hashes; the raw value is shown once at creation and must be
 * captured by the user if they want to use it in URL-based integrations.
 */
export function SyncTokenStorage({
  knownTokens,
}: {
  /** Tokens the user owns server-side; used for label suggestions + id matching. */
  knownTokens: Array<{ id: string; name: string; prefix: string }>;
}) {
  const t = useTranslations("settings.syncTokens");
  const [tokens, setTokens] = useState<StoredToken[] | null>(null);
  const [raw, setRaw] = useState("");
  const [label, setLabel] = useState("");

  useEffect(() => {
    setTokens(readTokens());
  }, []);

  function persist(next: StoredToken[]) {
    setTokens(next);
    writeTokens(next);
  }

  function add() {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith("jkt_")) {
      // Surface an inline hint rather than silently swallowing it.
      window.alert("Token must start with jkt_");
      return;
    }
    // Match against known tokens by prefix for the id+label.
    const match = knownTokens.find((k) => trimmed.startsWith(k.prefix));
    const next: StoredToken = {
      id: match?.id ?? `manual-${Date.now()}`,
      label: (label.trim() || match?.name || "Manual entry").slice(0, 60),
      raw: trimmed,
    };
    // De-dupe by id+raw so re-saving the same token doesn't pile up.
    const deduped = [
      ...(tokens ?? []).filter(
        (existing) => !(existing.id === next.id && existing.raw === next.raw),
      ),
      next,
    ];
    persist(deduped);
    setRaw("");
    setLabel("");
  }

  function remove(id: string) {
    persist((tokens ?? []).filter((t) => t.id !== id));
  }

  // While we haven't read localStorage yet, render an empty state to avoid
  // hydration mismatch flicker.
  const list = tokens ?? [];

  return (
    <div className="mt-6 space-y-4 border-t border-border pt-6">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-muted-foreground" />
        <h3 className="font-serif text-xl">{t("title")}</h3>
      </div>
      <p className="text-sm text-muted-foreground">{t("body")}</p>

      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
            {t("inputLabel")}
          </span>
          <Input
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={t("inputPlaceholder")}
            className="max-w-sm font-mono"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
            Label
          </span>
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Radarr"
            className="max-w-[160px]"
          />
        </label>
        <Button type="button" onClick={add} disabled={!raw.trim()}>
          {t("add")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("encryptHelp")}</p>

      {list.length === 0 ? (
        <p className="rounded-md border border-dashed border-border bg-background p-3 text-xs text-muted-foreground">
          {t("none")}
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((tok, idx) => (
            <li
              key={`${tok.id}-${idx}`}
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-background p-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{tok.label}</p>
                <p className="truncate font-mono text-[10px] text-muted-foreground">
                  {tok.raw.slice(0, 8)}…{tok.raw.slice(-4)}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => remove(tok.id)}
                aria-label={t("remove")}
              >
                <Trash2 className="h-3.5 w-3.5" /> {t("remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
