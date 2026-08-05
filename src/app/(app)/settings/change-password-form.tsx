"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { changePassword } from "./auth-actions";

export function ChangePasswordForm({ hasExistingPassword }: { hasExistingPassword: boolean }) {
  const t = useTranslations("auth");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      toast.push({ title: t("passwordMismatch"), variant: "danger" });
      return;
    }
    startTransition(async () => {
      const res = await changePassword({ current, next, confirm });
      if (res.ok) {
        toast.push({ title: t("changePassword") });
        setCurrent("");
        setNext("");
        setConfirm("");
      } else {
        toast.push({ title: res.error, variant: "danger" });
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 space-y-3">
      {hasExistingPassword && (
        <Field label={t("currentPassword")}>
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </Field>
      )}
      <Field label={t("newPassword")}>
        <Input
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          minLength={8}
          required
        />
      </Field>
      <Field label={t("confirmPassword")}>
        <Input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          minLength={8}
          required
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "…" : t("changePassword")}
      </Button>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
