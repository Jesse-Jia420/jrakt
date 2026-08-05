"use client";

import { useState, useTransition } from "react";
import { signOut } from "next-auth/react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function DeleteAccountForm({ email }: { email: string | null }) {
  const t = useTranslations("settingsAccount");
  const [confirmText, setConfirmText] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const ready =
    confirmText === "DELETE" && (!email || emailInput.toLowerCase() === email.toLowerCase());

  return (
    <div className="space-y-4">
      {email && (
        <label className="block space-y-1.5 text-sm">
          <span className="text-muted-foreground">{t("emailLabel", { email })}</span>
          <Input
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            autoComplete="email"
            placeholder={email}
          />
        </label>
      )}
      <label className="block space-y-1.5 text-sm">
        <span className="text-muted-foreground">{t("typeDelete")}</span>
        <Input
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          placeholder="DELETE"
          autoComplete="off"
        />
      </label>
      <Button
        type="button"
        variant="destructive"
        disabled={!ready || isPending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            try {
              const res = await fetch("/api/me", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  confirm: "DELETE",
                  ...(email ? { email: emailInput } : {}),
                }),
              });
              const data = await res.json();
              if (!res.ok) {
                setError(data.details ?? data.error ?? t("failed"));
                return;
              }
              await signOut({ callbackUrl: "/" });
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            }
          })
        }
      >
        {isPending ? t("deleting") : t("deleteButton")}
      </Button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
