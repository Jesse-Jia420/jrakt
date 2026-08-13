"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Copy, Check } from "lucide-react";
import { useTranslations } from "next-intl";

type ListOption = {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
};

type TokenOption = {
  id: string;
  name: string;
  prefix: string;
};

type AuthMode = "query" | "bearer";

export function RadarrSetup({
  baseUrl,
  lists,
  tokens,
}: {
  baseUrl: string;
  lists: ListOption[];
  tokens: TokenOption[];
}) {
  const t = useTranslations("settingsRadarr");

  // Pick the first list by default; the page guarantees lists.length > 0
  // before mounting this component.
  const [listId, setListId] = useState<string>(lists[0]?.id ?? "");
  const [tokenId, setTokenId] = useState<string>(tokens[0]?.id ?? "");
  const [authMode, setAuthMode] = useState<AuthMode>("query");
  const [copyKey, setCopyKey] = useState<string | null>(null);

  const selectedList = useMemo(
    () => lists.find((l) => l.id === listId) ?? lists[0],
    [lists, listId],
  );
  const selectedToken = useMemo(
    () => tokens.find((tk) => tk.id === tokenId) ?? tokens[0],
    [tokens, tokenId],
  );

  const radarrUrl = useMemo(() => {
    if (!selectedList) return "";
    return `${baseUrl}/api/lists/${selectedList.id}/radarr`;
  }, [baseUrl, selectedList]);

  const radarrUrlWithToken = useMemo(() => {
    if (!radarrUrl || !selectedToken) return radarrUrl;
    // The token itself is stored hashed; the user pastes their *raw* token
    // when configuring Radarr. We can't show it (only shown once at
    // creation), so we link them to /settings where they can copy it.
    return `${radarrUrl}?token=jkt_REPLACE_WITH_YOUR_TOKEN`;
  }, [radarrUrl, selectedToken]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyKey(key);
      setTimeout(() => setCopyKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      /* clipboard blocked — silently fail */
    }
  }

  if (lists.length === 0) return null;

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div>
          <label className="block text-sm">
            <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
              {t("pickList")}
            </span>
            <select
              value={listId}
              onChange={(e) => setListId(e.target.value)}
              className="h-10 w-full max-w-md rounded-md border border-border bg-background px-3 text-sm"
            >
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.itemCount} {t("itemsShort")})
                </option>
              ))}
            </select>
          </label>
          {selectedList?.description && (
            <p className="mt-2 text-xs text-muted-foreground">
              {selectedList.description}
            </p>
          )}
        </div>

        {tokens.length === 0 ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <p className="text-foreground">{t("noTokens")}</p>
            <Link
              href="/settings/tokens"
              className="mt-1 inline-block text-xs text-primary underline"
            >
              {t("createToken")}
            </Link>
          </div>
        ) : (
          <label className="block text-sm">
            <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
              {t("pickToken")}
            </span>
            <select
              value={tokenId}
              onChange={(e) => setTokenId(e.target.value)}
              className="h-10 w-full max-w-md rounded-md border border-border bg-background px-3 text-sm"
            >
              {tokens.map((tk) => (
                <option key={tk.id} value={tk.id}>
                  {tk.name} · {tk.prefix}…
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAuthMode("query")}
            className={
              "rounded-md border px-3 py-1.5 text-xs " +
              (authMode === "query"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:text-foreground")
            }
          >
            {t("authModeQuery")}
          </button>
          <button
            type="button"
            onClick={() => setAuthMode("bearer")}
            className={
              "rounded-md border px-3 py-1.5 text-xs " +
              (authMode === "bearer"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-muted-foreground hover:text-foreground")
            }
          >
            {t("authModeBearer")}
          </button>
        </div>

        {authMode === "query" ? (
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {t("radarrUrlLabel")}
            </p>
            <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2">
              <code className="flex-1 truncate font-mono text-xs" title={radarrUrlWithToken}>
                {radarrUrlWithToken}
              </code>
              <CopyButton
                onClick={() => copy(radarrUrlWithToken, "url-q")}
                copied={copyKey === "url-q"}
                label={t("copy")}
                copiedLabel={t("copied")}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t("authModeQueryHelp")}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("radarrUrlLabel")}
              </p>
              <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2">
                <code className="flex-1 truncate font-mono text-xs" title={radarrUrl}>
                  {radarrUrl}
                </code>
                <CopyButton
                  onClick={() => copy(radarrUrl, "url-b")}
                  copied={copyKey === "url-b"}
                  label={t("copy")}
                  copiedLabel={t("copied")}
                />
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("bearerHeaderLabel")}
              </p>
              <div className="rounded-md border border-border bg-background p-2 font-mono text-xs">
                Authorization: Bearer jkt_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("bearerHelp")}{" "}
                <Link href="/settings/tokens" className="text-primary underline">
                  {t("createToken")}
                </Link>
                .
              </p>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-border bg-card p-6 text-sm">
        <h2 className="font-serif text-xl">{t("setupTitle")}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground">
          <li>{t("setupStep1")}</li>
          <li>{t("setupStep2")}</li>
          <li>{t("setupStep3")}</li>
          <li>{t("setupStep4")}</li>
        </ol>
        <p className="mt-4 text-xs text-muted-foreground">
          {t("noteMoviesOnly")}
        </p>
      </section>
    </div>
  );
}

function CopyButton({
  onClick,
  copied,
  label,
  copiedLabel,
}: {
  onClick: () => void;
  copied: boolean;
  label: string;
  copiedLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      title={label}
      aria-label={label}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-leaf" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      <span className="sr-only">{copied ? copiedLabel : label}</span>
    </button>
  );
}