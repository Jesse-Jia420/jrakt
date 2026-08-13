"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, ChevronDown, KeyRound, AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useToast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";

// Keys used to persist the user's raw sync token(s) in localStorage so the
// "Copy Radarr URL" button can compose a working ?token= URL client-side.
// The server only ever sees hashes — the raw value lives only on this device.
const STORAGE_KEY_TOKENS = "jrakt:radarr-tokens";
type StoredToken = { id: string; label: string; raw: string };

function readStoredTokens(): StoredToken[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_TOKENS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (t): t is StoredToken =>
          t &&
          typeof t.id === "string" &&
          typeof t.label === "string" &&
          typeof t.raw === "string",
      )
      .map((t) => ({ id: t.id, label: t.label, raw: t.raw }));
  } catch {
    return [];
  }
}

export type SyncTokenOption = {
  /** Token row id from the DB (SyncToken.id) */
  id: string;
  /** User-supplied label, e.g. "Home automation" */
  name: string;
  /** First 8 chars of the raw token, for display */
  prefix: string;
};

/**
 * Renders a "Copy Radarr URL" button next to a list's Edit/Delete actions.
 *
 * The Radarr-compatible URL is `{baseUrl}/api/lists/{listId}/radarr?token={raw}`.
 * Because the server only stores a hash of the raw token, the user must have
 * stored their raw token(s) in localStorage (via the helper on /settings).
 *
 * - 0 stored tokens matching the user's tokens → button is disabled with a
 *   "save your token in Settings → Sync Tokens" banner.
 * - 1 stored token → click copies immediately.
 * - Multiple → click opens a small picker so the user can choose which raw
 *   token to use, then copies.
 */
export function CopyRadarrUrlButton({
  listId,
  baseUrl,
  tokens,
}: {
  listId: string;
  baseUrl: string;
  tokens: SyncTokenOption[];
}) {
  const t = useTranslations("lists");
  const tSync = useTranslations("settings.syncTokens");
  const { push } = useToast();
  const [stored, setStored] = useState<StoredToken[] | null>(null);
  const [open, setOpen] = useState(false);
  const [justCopied, setJustCopied] = useState(false);

  // Read stored tokens on mount. Server-rendered HTML always starts with
  // `null` to avoid mismatch — the real state lands after hydration.
  useEffect(() => {
    setStored(readStoredTokens());
  }, []);

  // Intersect what the user owns with what they've stored locally, keyed on
  // the SyncToken.id. Tokens are matched by id because prefixes may collide.
  const usable = useMemo(() => {
    if (stored === null) return [] as { token: SyncTokenOption; raw: string }[];
    const byId = new Map(stored.map((s) => [s.id, s.raw]));
    return tokens
      .map((tok) => {
        const raw = byId.get(tok.id);
        return raw ? { token: tok, raw } : null;
      })
      .filter((v): v is { token: SyncTokenOption; raw: string } => v !== null);
  }, [stored, tokens]);

  const hydrated = stored !== null;
  const hasZeroTokens = tokens.length === 0;
  const hasStoredButNoneForThisList =
    hydrated && !hasZeroTokens && usable.length === 0;

  function copyFor(raw: string) {
    const url = `${baseUrl.replace(/\/$/, "")}/api/lists/${listId}/radarr?token=${raw}`;
    void navigator.clipboard
      .writeText(url)
      .then(() => {
        setJustCopied(true);
        push({
          title: t("copyRadarrUrlCopied"),
          variant: "leaf",
        });
        window.setTimeout(() => setJustCopied(false), 2000);
      })
      .catch(() => {
        push({
          title: t("copyRadarrUrlFailed"),
          variant: "danger",
        });
      });
  }

  // Pre-hydration / pre-localStorage render: show a neutral disabled button.
  // We can't know whether the user has stored a token yet, so we render
  // the same "create one first" shell and let hydration swap it out.
  if (!hydrated) {
    return (
      <CopyRadarrUrlButtonChrome disabled copied={false}>
        {t("copyRadarrUrl")}
      </CopyRadarrUrlButtonChrome>
    );
  }

  if (hasZeroTokens) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <CopyRadarrUrlButtonChrome disabled copied={false}>
          {t("copyRadarrUrl")}
        </CopyRadarrUrlButtonChrome>
        <span className="text-xs text-muted-foreground">
          <Link href="/settings/tokens" className="text-primary underline">
            {tSync("helpStoreForRadarr")}
          </Link>
        </span>
      </span>
    );
  }

  if (hasStoredButNoneForThisList) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <CopyRadarrUrlButtonChrome disabled copied={false}>
          {t("copyRadarrUrl")}
        </CopyRadarrUrlButtonChrome>
        <span className="text-xs text-muted-foreground">
          <AlertCircle className="-mt-0.5 mr-1 inline h-3 w-3 align-middle" />
          <Link href="/settings/radarr" className="text-primary underline">
            {t("copyRadarrUrlMissing")}
          </Link>
        </span>
      </span>
    );
  }

  // usable.length === 1: copy directly on click
  if (usable.length === 1) {
    return (
      <button
        type="button"
        onClick={() => copyFor(usable[0].raw)}
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-transparent px-3 text-xs font-medium transition-colors hover:bg-muted"
      >
        {justCopied ? (
          <Check className="h-3.5 w-3.5 text-leaf" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        {justCopied ? t("copyRadarrUrlCopied") : t("copyRadarrUrl")}
      </button>
    );
  }

  // usable.length > 1: open a small picker
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-transparent px-3 text-xs font-medium transition-colors hover:bg-muted",
          open && "bg-muted",
        )}
      >
        {justCopied ? (
          <Check className="h-3.5 w-3.5 text-leaf" />
        ) : (
          <KeyRound className="h-3.5 w-3.5" />
        )}
        {justCopied ? t("copyRadarrUrlCopied") : t("copyRadarrUrl")}
        <ChevronDown
          className={cn(
            "h-3 w-3 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <>
          {/* Dismiss the popover on outside click */}
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <ul className="absolute right-0 z-40 mt-1 w-72 overflow-hidden rounded-md border border-border bg-card shadow-lg">
            {usable.map(({ token, raw }) => (
              <li key={token.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-muted"
                  onClick={() => {
                    copyFor(raw);
                    setOpen(false);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{token.name}</span>
                  <code className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {token.prefix}…
                  </code>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function CopyRadarrUrlButtonChrome({
  children,
  disabled,
  copied,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  copied?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-transparent px-3 text-xs font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-leaf" /> : <Copy className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}
