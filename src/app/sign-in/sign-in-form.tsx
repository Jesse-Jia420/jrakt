"use client";

import { useEffect, useMemo, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Film, Github, KeyRound, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toaster";
import { persistActiveTypeClient } from "@/lib/active-type-client";

export type SignInProviders = {
  github: boolean;
  google: boolean;
  oidc: boolean;
  oidcName: string;
  signupEnabled: boolean;
};

export function SignInForm({
  providers,
  defaultMode = "signin",
}: {
  providers: SignInProviders;
  defaultMode?: "signin" | "signup";
}) {
  const t = useTranslations("auth");
  const tCommon = useTranslations("common");
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();

  const verified = params.get("verified") === "1";
  const verifyError = params.get("verifyError");

  // Mode toggle: login vs create account.
  const [mode, setMode] = useState<"signin" | "signup">(defaultMode);
  const [tab, setTab] = useState<"email" | "oauth">("email");

  // Form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  // Inline banner — toast alone used to be a silent no-op when Toaster
  // didn't wrap the page tree.
  const [formError, setFormError] = useState<string | null>(null);

  // Detect "unverified" via preflight so we can show the resend button.
  const [needsVerification, setNeedsVerification] = useState(false);

  useEffect(() => {
    if (verified) {
      toast.push({ title: t("verificationSent"), description: t("signIn") });
      router.replace("/sign-in");
    }
    if (verifyError === "expired") {
      toast.push({ title: t("verifyEmailFailed"), variant: "danger" });
      router.replace("/sign-in");
    }
    if (verifyError === "missing") {
      toast.push({ title: t("verifyEmailFailed"), variant: "danger" });
      router.replace("/sign-in");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verified, verifyError]);

  // Debounced preflight: when the email changes, ask the server whether the
  // account exists & is verified. Only triggers for valid email shapes.
  useEffect(() => {
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setNeedsVerification(false);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const res = await fetch("/api/auth/check-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          exists: boolean;
          hasPassword: boolean;
          emailVerified: boolean;
        };
        setNeedsVerification(data.exists && data.hasPassword && !data.emailVerified);
      } catch {
        // ignore
      }
    }, 350);
    return () => clearTimeout(handle);
  }, [email]);

  const anyOauth = providers.github || providers.google || providers.oidc;
  const defaultTab = anyOauth ? tab : "email";

  function showError(message: string) {
    setFormError(message);
    toast.push({ title: message, variant: "danger" });
  }

  async function onEmailSignIn(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setLoading(true);
    let res: { ok?: boolean; error?: string | null; url?: string | null } | undefined;
    try {
      res = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });
    } catch {
      setLoading(false);
      showError(t("signInFailed"));
      return;
    }
    setLoading(false);
    // Auth.js returns HTTP 200 even on CredentialsSignin — `ok` means the
    // round-trip succeeded, not that the user is authenticated. Require no error.
    if (res?.ok && !res.error) {
      // Land on Home → All (not /movies or a remembered type tab).
      persistActiveTypeClient("all");
      router.push("/home");
      router.refresh();
      return;
    }
    // Re-run preflight to decide which message to show.
    // Auth.js collapses all credential failures to CredentialsSignin.
    try {
      const check = await fetch("/api/auth/check-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await check.json()) as {
        exists: boolean;
        hasPassword: boolean;
        emailVerified: boolean;
      };
      if (!data.exists || !data.hasPassword) {
        showError(t("invalidCredentials"));
        return;
      }
      if (!data.emailVerified) {
        showError(t("emailNotVerified"));
        setNeedsVerification(true);
        return;
      }
      showError(t("invalidCredentials"));
    } catch {
      showError(t("invalidCredentials"));
    }
  }

  async function onEmailSignUp(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (password !== confirmPassword) {
      showError(t("passwordMismatch"));
      return;
    }
    if (password.length < 8) {
      showError(t("passwordTooShort"));
      return;
    }
    setLoading(true);
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      error?: string;
      previewUrl?: string;
    };
    setLoading(false);
    if (!data.ok) {
      if (data.error === "email_taken") {
        showError(t("emailTaken"));
        return;
      }
      if (data.error === "signup_disabled") {
        showError(t("signupDisabled"));
        return;
      }
      showError(t("signUpFailed"));
      return;
    }
    const qs = new URLSearchParams({ email });
    if (data.previewUrl) qs.set("preview", data.previewUrl);
    router.push(`/check-email?${qs.toString()}`);
  }

  async function onResend() {
    if (!email) return;
    setResendLoading(true);
    setFormError(null);
    const res = await fetch("/api/auth/resend-verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    setResendLoading(false);
    const data = (await res.json()) as { ok: boolean; previewUrl?: string };
    if (data.ok) {
      const qs = new URLSearchParams({ email });
      if (data.previewUrl) qs.set("preview", data.previewUrl);
      router.push(`/check-email?${qs.toString()}`);
    } else {
      showError(t("signInFailed"));
    }
  }

  function startOauth(provider: "github" | "google" | "oidc") {
    persistActiveTypeClient("all");
    void signIn(provider, { callbackUrl: "/home" });
  }

  const hasAnyInput = useMemo(() => Boolean(email && password), [email, password]);

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-8">
        <div className="mb-6 flex items-center gap-2">
          <Film className="h-5 w-5 text-primary" />
          <h1 className="font-serif text-2xl">
            {tCommon("signIn")} jrakt
          </h1>
        </div>

        <Tabs value={defaultTab} onValueChange={(v) => setTab(v as "email" | "oauth")}>
          {anyOauth && (
            <TabsList className="mb-4 grid w-full grid-cols-2">
              <TabsTrigger value="email">{t("email")}</TabsTrigger>
              <TabsTrigger value="oauth">{t("orContinueWith")}</TabsTrigger>
            </TabsList>
          )}

          <TabsContent value="email" forceMount={!anyOauth ? true : undefined} hidden={anyOauth && tab !== "email"}>
            <div className="mb-3 flex rounded-md bg-muted p-1 text-sm">
              <button
                type="button"
                onClick={() => setMode("signin")}
                className={`flex-1 rounded-sm px-3 py-1.5 ${mode === "signin" ? "bg-background shadow-sm" : "text-muted-foreground"}`}
              >
                {t("signIn")}
              </button>
              {providers.signupEnabled && (
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className={`flex-1 rounded-sm px-3 py-1.5 ${mode === "signup" ? "bg-background shadow-sm" : "text-muted-foreground"}`}
                >
                  {t("signUp")}
                </button>
              )}
            </div>

            {mode === "signin" ? (
              <form onSubmit={onEmailSignIn} className="space-y-4">
                <Field label={t("email")}>
                  <Input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </Field>
                <Field label={t("password")}>
                  <Input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    minLength={1}
                  />
                </Field>
                {formError && (
                  <p
                    role="alert"
                    className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
                  >
                    {formError}
                  </p>
                )}
                {needsVerification && (
                  <button
                    type="button"
                    onClick={onResend}
                    disabled={resendLoading}
                    className="text-xs text-primary underline disabled:opacity-50"
                  >
                    {resendLoading ? "…" : t("resendVerification")}
                  </button>
                )}
                <Button type="submit" className="w-full" disabled={loading || !hasAnyInput}>
                  {loading ? "…" : t("signIn")}
                </Button>
              </form>
            ) : (
              <form onSubmit={onEmailSignUp} className="space-y-4">
                <Field label={t("name")}>
                  <Input
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                  />
                </Field>
                <Field label={t("email")}>
                  <Input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </Field>
                <Field label={t("password")}>
                  <Input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    minLength={8}
                  />
                </Field>
                <Field label={t("confirmPassword")}>
                  <Input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    minLength={8}
                  />
                </Field>
                {formError && (
                  <p
                    role="alert"
                    className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
                  >
                    {formError}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "…" : t("signUp")}
                </Button>
              </form>
            )}
          </TabsContent>

          {anyOauth && (
            <TabsContent value="oauth">
              <div className="space-y-2">
                {providers.github && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => startOauth("github")}
                  >
                    <Github className="h-4 w-4" /> GitHub
                  </Button>
                )}
                {providers.google && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => startOauth("google")}
                  >
                    <Mail className="h-4 w-4" /> Google
                  </Button>
                )}
                {providers.oidc && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => startOauth("oidc")}
                  >
                    <KeyRound className="h-4 w-4" /> {providers.oidcName}
                  </Button>
                )}
              </div>
            </TabsContent>
          )}
        </Tabs>
      </div>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
