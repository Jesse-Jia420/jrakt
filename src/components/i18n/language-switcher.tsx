"use client";

import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { locales, type Locale } from "@/i18n/config";

export function LanguageSwitcher() {
  const locale = useLocale() as Locale;
  const t = useTranslations("language");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function changeLocale(nextLocale: Locale) {
    if (nextLocale === locale) return;
    document.cookie = `jrakt-locale=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }

  return (
    <div className="relative">
      <label className="sr-only" htmlFor="locale-switcher">{t("label")}</label>
      <select
        id="locale-switcher"
        value={locale}
        disabled={pending}
        onChange={(event) => changeLocale(event.target.value as Locale)}
        className="absolute inset-0 h-11 w-11 cursor-pointer opacity-0"
        aria-label={t("label")}
      >
        {locales.map((option) => (
          <option key={option} value={option}>
            {option === "en" ? t("english") : t("chinese")}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Languages className="h-4 w-4" />
      </button>
    </div>
  );
}
