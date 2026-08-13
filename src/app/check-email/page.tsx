import { Suspense } from "react";
import { Mail } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { CheckEmailClient } from "./check-email-client";

export default async function CheckEmailPage() {
  const t = await getTranslations("auth");
  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-8 text-center">
        <Mail className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-4 font-serif text-2xl">{t("verifyEmailTitle")}</h1>
        <Suspense
          fallback={
            <p className="mt-3 text-sm text-muted-foreground">
              {t("checkYourEmail", { email: "…" })}
            </p>
          }
        >
          <CheckEmailClient
            tCheck={t("checkYourEmail", { email: "{email}" })}
            tFailed={t("verifyEmailFailed")}
          />
        </Suspense>
        <p className="mt-6 text-xs text-muted-foreground">
          <a className="underline" href="/sign-in">
            {t("signIn")}
          </a>
        </p>
      </div>
    </main>
  );
}
