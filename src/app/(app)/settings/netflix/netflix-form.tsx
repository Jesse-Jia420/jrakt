"use client";

import { useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { connectNetflix, disconnectNetflix, triggerNetflixSync } from "./actions";

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
  );
}

export function ConnectNetflixForm() {
  const t = useTranslations("settings");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [, start] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          setError(null);
          setSuccess(false);
          const r = await connectNetflix(fd);
          if (r.ok) {
            setSuccess(true);
            (e.target as HTMLFormElement).reset();
          } else {
            setError(r.error);
          }
        });
      }}
    >
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">{t("netflixEmail")}</span>
        <Input name="email" type="email" autoComplete="email" required />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">{t("netflixPassword")}</span>
        <Input name="password" type="password" autoComplete="current-password" required />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-muted-foreground">{t("netflixProfileName")}</span>
        <Input name="profileName" required />
      </label>
      <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
        {t("netflixWarning")}
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit">{t("netflixConnect")}</Button>
        {error && <span className="text-sm text-danger">{error}</span>}
        {success && <span className="text-sm text-leaf">{t("netflixStatusOk")}</span>}
      </div>
    </form>
  );
}

export function ConnectedActions() {
  const t = useTranslations("settings");
  const [pending, start] = useTransition();

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await triggerNetflixSync();
          })
        }
      >
        {pending ? t("loading") : t("netflixSyncNow")}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (!confirm("Disconnect Netflix? This deletes your stored credentials and imported viewings.")) return;
          start(async () => {
            await disconnectNetflix();
          });
        }}
      >
        {t("netflixDisconnect")}
      </Button>
    </div>
  );
}

// Tiny re-export so the page can mount useFormStatus button if it wants to.
export { SubmitButton };
