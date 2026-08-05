"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";

export function CheckEmailClient({ tCheck, tFailed }: { tCheck: string; tFailed: string }) {
  const params = useSearchParams();
  const email = params.get("email") ?? "";
  const previewPath = params.get("preview"); // dev-only short-circuit
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  useEffect(() => {
    if (!previewPath) return;
    // Pull the actual URL from the dev API so the visible link always matches
    // the latest token (handles re-sends, etc.).
    fetch(previewPath)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { url?: string } | null) => {
        if (d?.url) setPreviewUrl(d.url);
      })
      .catch(() => {});
  }, [previewPath]);

  async function onResend() {
    if (!email) return;
    setResendState("sending");
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { ok: boolean; previewUrl?: string };
      if (data.ok) {
        setResendState("sent");
        if (data.previewUrl) {
          const r = await fetch(data.previewUrl).then((x) => (x.ok ? x.json() : null));
          if (r && typeof r === "object" && "url" in r && typeof (r as { url: string }).url === "string") {
            setPreviewUrl((r as { url: string }).url);
          }
        }
      } else {
        setResendState("error");
      }
    } catch {
      setResendState("error");
    }
  }

  return (
    <>
      <p className="mt-3 text-sm text-muted-foreground">
        {tCheck.replace("{email}", email || "your email")}
      </p>
      {previewUrl && (
        <div className="mt-4 rounded-md border border-dashed border-border bg-background p-3 text-left text-xs">
          <p className="font-medium text-foreground">Dev preview link</p>
          <p className="mt-1 break-all text-muted-foreground">
            SMTP isn&apos;t configured; click to verify:
          </p>
          <a
            className="mt-2 block break-all text-primary underline"
            href={previewUrl}
          >
            {previewUrl}
          </a>
        </div>
      )}
      {email && (
        <div className="mt-6">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onResend}
            disabled={resendState === "sending" || resendState === "sent"}
          >
            {resendState === "sent"
              ? "Sent"
              : resendState === "sending"
              ? "…"
              : resendState === "error"
              ? tFailed
              : "Resend"}
          </Button>
        </div>
      )}
    </>
  );
}
