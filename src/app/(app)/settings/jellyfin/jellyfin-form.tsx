"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Unplug, RefreshCw, Plug } from "lucide-react";
import {
  connectJellyfin,
  disconnectJellyfin,
  syncJellyfinNow,
  testJellyfin,
  type TestJellyfinResult,
} from "./actions";

export function ConnectJellyfinForm() {
  const t = useTranslations("settings");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestJellyfinResult | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setError(null);
        setSuccess(null);
        setTestResult(null);
        start(async () => {
          const r = await connectJellyfin(fd);
          if (r.ok) {
            setSuccess(t("jellyfinConnected"));
            (e.target as HTMLFormElement).reset();
          } else {
            setError(r.error ?? t("jellyfinFailed"));
          }
        });
      }}
    >
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">{t("jellyfinServerUrl")}</span>
        <Input
          name="serverUrl"
          type="text"
          placeholder="http://jellyfin.lan:8096"
          autoComplete="off"
          required
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">{t("jellyfinApiKey")}</span>
        <Input
          name="apiKey"
          type="password"
          autoComplete="off"
          required
        />
        <span className="mt-1 block text-xs text-muted-foreground">
          {t("jellyfinApiKeyHelp")}
        </span>
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">{t("jellyfinUsername")}</span>
        <Input name="username" type="text" autoComplete="off" />
        <span className="mt-1 block text-xs text-muted-foreground">
          {t("jellyfinUsernameHelp")}
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          <Plug className="h-4 w-4" />
          {t("jellyfinConnect")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={(e) => {
            const form = e.currentTarget.closest("form");
            if (!form) return;
            const fd = new FormData(form);
            setError(null);
            setSuccess(null);
            setTestResult(null);
            start(async () => {
              const r = await testJellyfin(
                String(fd.get("serverUrl") ?? ""),
                String(fd.get("apiKey") ?? "")
              );
              setTestResult(r);
              if (!r.ok) setError(r.error ?? t("jellyfinTestFailed"));
            });
          }}
        >
          {t("jellyfinTest")}
        </Button>
        {pending && <span className="text-sm text-muted-foreground">{t("loading")}</span>}
      </div>
      {testResult && testResult.ok && (
        <p className="text-xs text-leaf">{t("jellyfinTestOk", { count: testResult.sessions ?? 0 })}</p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      {success && <p className="text-sm text-leaf">{success}</p>}
    </form>
  );
}

export function JellyfinConnectedActions({ connectionId }: { connectionId: string }) {
  const t = useTranslations("settings");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{
    ok: boolean;
    status?: string;
    sessions?: number;
    resumes?: number;
    error?: string;
  } | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setResult(null);
              const r = await syncJellyfinNow(connectionId);
              setResult(r);
            })
          }
        >
          <RefreshCw className="h-4 w-4" />
          {pending ? t("loading") : t("jellyfinSyncNow")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          className="text-danger"
          onClick={() => {
            if (!confirm(t("jellyfinDisconnectConfirm"))) return;
            start(async () => {
              const r = await disconnectJellyfin(connectionId);
              if (!r.ok) setResult({ ok: false, error: r.error });
            });
          }}
        >
          <Unplug className="h-4 w-4" />
          {t("jellyfinDisconnect")}
        </Button>
      </div>
      {result && (
        <p
          className={
            "text-xs " +
            (result.ok ? "text-leaf" : "text-danger")
          }
        >
          {result.ok
            ? t("jellyfinSyncResult", {
                sessions: result.sessions ?? 0,
                resumes: result.resumes ?? 0,
                status: result.status ?? "ok",
              })
            : result.error}
        </p>
      )}
    </div>
  );
}
