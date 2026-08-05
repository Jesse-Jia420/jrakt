import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import en from "./dictionaries/en";
import zh from "./dictionaries/zh";
import { defaultLocale, isLocale } from "./config";

export default getRequestConfig(async () => {
  const value = cookies().get("jrakt-locale")?.value;
  const locale = isLocale(value) ? value : defaultLocale;
  return { locale, messages: locale === "zh" ? zh : en };
});
