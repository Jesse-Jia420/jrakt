import type { Metadata, Viewport } from "next";
import { Inter, Fraunces } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/toaster";
import { RegisterServiceWorker } from "@/components/pwa/register-sw";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  // Per-locale metadata: brand name + tagline both shift based on the
  // active locale so EN visitors see "jrakt — For all you love" while
  // ZH visitors see "jrakt 追 — 追你全部所爱".
  const t = await getTranslations("common");
  const siteName = t("siteName");
  const tagline = t("tagline");
  return {
    title: `${siteName} — ${tagline}`,
    description:
      "A modern Letterboxd-flavored tracker for movies and TV. Watchlists, ratings, reviews, stats, and a poster wall.",
    applicationName: siteName,
    manifest: "/manifest.json",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: siteName,
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#0f0f0e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  return (
    <html lang={locale} className="dark" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/icon-192.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/icon-192.svg" />
      </head>
      <body className={cn(inter.variable, fraunces.variable, "font-sans")}>
        <Toaster>
          <NextIntlClientProvider locale={locale} messages={messages}>
            {children}
          </NextIntlClientProvider>
          <RegisterServiceWorker />
        </Toaster>
      </body>
    </html>
  );
}