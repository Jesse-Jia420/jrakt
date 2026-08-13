"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { signIn } from "next-auth/react";
import { Github, KeyRound, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { unlinkProvider } from "./auth-actions";

export type LinkedAccount = {
  provider: string;
  providerAccountId: string;
};

export type Providers = {
  github: boolean;
  google: boolean;
  oidc: boolean;
  oidcName: string;
};

export function LinkedAccountsForm({
  accounts,
  hasPassword,
  providers,
}: {
  accounts: LinkedAccount[];
  hasPassword: boolean;
  providers: Providers;
}) {
  const t = useTranslations("auth");
  const [items, setItems] = useState(accounts);
  const [pending, startTransition] = useTransition();
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const toast = useToast();

  function linkedFor(provider: string) {
    return items.some((a) => a.provider === provider);
  }

  function onUnlink(provider: string) {
    if (!confirm(t("unlinkProvider") + "?")) return;
    setBusyProvider(provider);
    startTransition(async () => {
      const res = await unlinkProvider(provider);
      setBusyProvider(null);
      if (res.ok) {
        setItems((cur) => cur.filter((a) => a.provider !== provider));
        toast.push({ title: t("unlinkProvider") });
      } else {
        toast.push({ title: res.error, variant: "danger" });
      }
    });
  }

  function onLink(provider: "github" | "google" | "oidc") {
    void signIn(provider, { callbackUrl: "/settings/account" });
  }

  const rows: Array<{ id: "github" | "google" | "oidc"; label: string; icon: React.ReactNode }> = [
    { id: "github", label: "GitHub", icon: <Github className="h-4 w-4" /> },
    { id: "google", label: "Google", icon: <Mail className="h-4 w-4" /> },
    { id: "oidc", label: providers.oidcName, icon: <KeyRound className="h-4 w-4" /> },
  ];

  return (
    <ul className="mt-4 space-y-2">
      {rows
        .filter((r) => {
          if (r.id === "github") return providers.github;
          if (r.id === "google") return providers.google;
          return providers.oidc;
        })
        .map((r) => {
          const linked = linkedFor(r.id);
          return (
            <li
              key={r.id}
              className="flex items-center justify-between rounded-md border border-border bg-background p-3"
            >
              <div className="flex items-center gap-2 text-sm">
                {r.icon}
                <span className="font-medium">{r.label}</span>
                <span className="text-xs text-muted-foreground">
                  {linked ? t("signedInAs", { name: r.label }) : "—"}
                </span>
              </div>
              {linked ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => onUnlink(r.id)}
                >
                  {busyProvider === r.id ? "…" : t("unlinkProvider")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onLink(r.id)}
                >
                  {t("signIn")}
                </Button>
              )}
            </li>
          );
        })}
      {hasPassword && (
        <li className="flex items-center justify-between rounded-md border border-border bg-background p-3 text-sm">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4" />
            <span className="font-medium">Email + password</span>
            <span className="text-xs text-muted-foreground">—</span>
          </div>
          <span className="text-xs text-muted-foreground">—</span>
        </li>
      )}
    </ul>
  );
}
