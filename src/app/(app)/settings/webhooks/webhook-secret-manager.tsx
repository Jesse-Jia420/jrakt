"use client";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Eye, EyeOff, Loader2, RefreshCw, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  generateWebhookSecretForService,
  deleteWebhookSecret,
} from "./actions";
import type { WebhookService } from "@/lib/webhooks";

export function WebhookSecretManager({
  service,
  prefix,
}: {
  service: WebhookService;
  prefix: string | null;
}) {
  const t = useTranslations("webhooks");
  const [revealed, setRevealed] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "ok" | "failed">("idle");

  function onGenerate() {
    const fd = new FormData();
    fd.set("service", service);
    startTransition(async () => {
      try {
        const { raw } = await generateWebhookSecretForService(fd);
        setRevealed(raw);
      } catch (err) {
        console.error(err);
      }
    });
  }

  function onDelete() {
    if (!confirm("Delete this webhook secret?")) return;
    const fd = new FormData();
    fd.set("service", service);
    startTransition(async () => {
      try {
        await deleteWebhookSecret(fd);
        setRevealed(null);
      } catch (err) {
        console.error(err);
      }
    });
  }

  async function sendTest() {
    setTestStatus("sending");
    try {
      const url = `${window.location.origin}/api/webhooks/${service}?userId=__self__&tmdbId=0&mediaType=movie`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event: "media.play", tmdbId: 0 }),
      });
      setTestStatus(res.ok ? "ok" : "failed");
    } catch {
      setTestStatus("failed");
    } finally {
      setTimeout(() => setTestStatus("idle"), 2500);
    }
  }

  const showRaw = revealed ?? null;

  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        {t("secretLabel")}
      </p>

      {showRaw ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2">
          <code className="flex-1 truncate font-mono text-xs">
            {showRaw.slice(0, 14)}…
          </code>
          <button
            type="button"
            onClick={() => setRevealed(showRaw)}
            className="rounded p-1 text-muted-foreground hover:bg-muted"
            title="Reveal"
          >
            <Eye className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(showRaw).catch(() => undefined);
            }}
            className="rounded p-1 text-muted-foreground hover:bg-muted"
            title="Copy"
          >
            <span className="font-mono text-[10px]">copy</span>
          </button>
        </div>
      ) : prefix ? (
        <p className="rounded-md border border-border bg-background p-2 font-mono text-xs text-muted-foreground">
          {prefix}… <span className="text-muted-foreground">({t("noSecret").slice(0, 0) || "stored"})</span>
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">{t("noSecret")}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onGenerate}
          disabled={isPending}
        >
          {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          {prefix ? t("regenerate") : t("generateSecret")}
        </Button>

        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={sendTest}
          disabled={testStatus === "sending"}
        >
          {testStatus === "sending" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          {testStatus === "ok"
            ? t("testOk")
            : testStatus === "failed"
            ? t("testFailed")
            : t("testButton")}
        </Button>

        {prefix && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onDelete}
            disabled={isPending}
            className="text-danger"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}