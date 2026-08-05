"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { resendVerificationEmail } from "./auth-actions";

export function ResendVerificationButton() {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const toast = useToast();
  const router = useRouter();

  function onClick() {
    startTransition(async () => {
      const res = await resendVerificationEmail();
      if (res.ok) {
        setDone(true);
        toast.push({ title: t("verificationSent") });
        if (res.previewUrl) {
          // Dev shortcut: redirect to check-email page so the user can grab
          // the preview link without leaving settings.
          const qs = new URLSearchParams({ email: "" });
          qs.set("preview", res.previewUrl);
          router.push(`/check-email?${qs.toString()}`);
        }
      } else {
        toast.push({ title: res.error, variant: "danger" });
      }
    });
  }

  return (
    <Button type="button" variant="outline" size="sm" disabled={pending || done} onClick={onClick}>
      {done ? "Sent" : pending ? "…" : t("resendVerification")}
    </Button>
  );
}
