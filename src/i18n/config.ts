export const locales = ["en", "zh"] as const;
export const defaultLocale = "en" as const;
export type Locale = (typeof locales)[number];

export function isLocale(value: string | undefined): value is Locale {
  return value === "en" || value === "zh";
}

export function dateLocale(locale: Locale): string {
  return locale === "zh" ? "zh-CN" : "en-US";
}
