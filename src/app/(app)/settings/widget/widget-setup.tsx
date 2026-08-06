"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Check, Copy, Download } from "lucide-react";
import { useTranslations } from "next-intl";

type TokenOption = { id: string; name: string; prefix: string };

type PreviewLatest = {
  title: string | null;
  kind: string | null;
  year: number | null;
  posterUrl: string | null;
  score: number | null;
  watchedAt: string | null;
  link: string | null;
};

export function WidgetSetup({
  baseUrl,
  tokens,
  scriptableJsUrl,
  initialPreview,
}: {
  baseUrl: string;
  tokens: TokenOption[];
  scriptableJsUrl: string;
  initialPreview: PreviewLatest | null;
}) {
  const t = useTranslations("settingsWidget");
  const tCommon = useTranslations("common");
  const tWidgetKind = useTranslations("widget.kind");

  const [tokenId, setTokenId] = useState<string>(tokens[0]?.id ?? "");
  const [copyKey, setCopyKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewLatest | null>(initialPreview);

  // Live preview: fetch the widget endpoint for the signed-in user via a
  // dedicated page route, falling back to the SSR-rendered initial payload
  // when /widget-preview fails (e.g. offline / first load).
  useEffect(() => {
    let cancelled = false;
    fetch("/widget-preview", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setPreview(data as PreviewLatest);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedToken = useMemo(
    () => tokens.find((tk) => tk.id === tokenId) ?? tokens[0],
    [tokens, tokenId]
  );

  const widgetUrl = useMemo(() => {
    if (!selectedToken) return `${baseUrl}/api/widget/latest?token=YOUR_TOKEN`;
    // We don't have the raw token — only its prefix. The user pastes
    // their own raw token in Scriptable. We still render a runnable URL
    // shape so the UI is clear.
    return `${baseUrl}/api/widget/latest?token=jkt_${selectedToken.prefix}…`;
  }, [baseUrl, selectedToken]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyKey(key);
      setTimeout(() => setCopyKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  async function copyScript() {
    try {
      const res = await fetch(scriptableJsUrl, { cache: "no-store" });
      let body = await res.text();
      // Prefill the site origin so the user only has to paste their raw
      // SyncToken. Never invent a token — we only store the hash server-side.
      const origin = baseUrl.replace(/\/$/, "");
      body = body.replace(
        /const JRAKT_URL = "https:\/\/your-jrakt\.example\.com";/,
        `const JRAKT_URL = ${JSON.stringify(origin)};`
      );
      await navigator.clipboard.writeText(body);
      setCopyKey("script");
      setTimeout(() => setCopyKey((cur) => (cur === "script" ? null : cur)), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <div className="space-y-6">
      {/* Token picker */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="font-serif text-xl">{t("tokenPickerLabel")}</h2>
        {tokens.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("noTokens")}{" "}
            <Link href="/settings" className="text-primary underline">
              {tCommon("create")}
            </Link>
            .
          </p>
        ) : (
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
        )}
        <p className="text-xs text-muted-foreground">{t("tokenPickerHelp")}</p>
      </section>

      {/* Install instructions */}
      <section className="rounded-lg border border-border bg-card p-5 text-sm">
        <h2 className="font-serif text-xl">{t("installTitle")}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground">
          <li>{t("installStep1")}</li>
          <li>{t("installStep2")}</li>
          <li>{t("installStep3")}</li>
          <li>{t("installStep4")}</li>
        </ol>
      </section>

      {/* URL + script copy */}
      <section className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div className="space-y-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t("widgetUrlLabel")}
          </p>
          <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2">
            <code className="flex-1 truncate font-mono text-xs" title={widgetUrl}>
              {widgetUrl}
            </code>
            <CopyButton
              onClick={() => copy(widgetUrl, "url")}
              copied={copyKey === "url"}
              label={t("copyUrl")}
              copiedLabel={t("copied")}
            />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{t("widgetUrlHelp")}</p>
        </div>

        <div className="space-y-1">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t("copyScriptLabel")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyScript}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
            >
              {copyKey === "script" ? (
                <Check className="h-3.5 w-3.5 text-leaf" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copyKey === "script" ? t("copied") : t("copyScript")}
            </button>
            <a
              href={scriptableJsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
            >
              <Download className="h-3.5 w-3.5" />
              {t("openRaw")}
            </a>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{t("copyScriptHelp")}</p>
        </div>
      </section>

      {/* Live preview */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="font-serif text-xl">{t("previewTitle")}</h2>
        <p className="text-xs text-muted-foreground">{t("previewBody")}</p>
        <div className="mx-auto w-fit rounded-2xl border border-white/10 bg-gradient-to-br from-[#0b0b0f] to-[#1a1a23] p-3 shadow-xl">
          <div className="flex w-[310px] items-stretch gap-3 rounded-xl bg-black/40 p-2">
            <div className="relative h-[100px] w-[68px] flex-none overflow-hidden rounded-md bg-ink-800">
              {preview?.posterUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview.posterUrl}
                  alt={preview.title ?? ""}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[10px] text-muted-foreground">
                  —
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 py-1">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {preview?.kind ? tWidgetKind(preview.kind) : t("widget.kind.empty")}
              </p>
              <p className="truncate text-sm font-semibold text-white">
                {preview?.title ?? t("widget.empty")}
              </p>
              <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
                {preview?.year ? <span>{preview.year}</span> : null}
                {preview?.score ? (
                  <span className="text-amber-400">★ {preview.score}/10</span>
                ) : null}
              </div>
            </div>
          </div>
        </div>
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
