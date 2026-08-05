/** Common Watch Now countries (ISO 3166-1 alpha-2). */
export const WATCH_COUNTRIES = [
  { code: "US", label: "United States" },
  { code: "CN", label: "China" },
  { code: "HK", label: "Hong Kong" },
  { code: "TW", label: "Taiwan" },
  { code: "JP", label: "Japan" },
  { code: "KR", label: "South Korea" },
  { code: "GB", label: "United Kingdom" },
  { code: "CA", label: "Canada" },
  { code: "AU", label: "Australia" },
  { code: "DE", label: "Germany" },
  { code: "FR", label: "France" },
  { code: "ES", label: "Spain" },
  { code: "IT", label: "Italy" },
  { code: "BR", label: "Brazil" },
  { code: "MX", label: "Mexico" },
  { code: "IN", label: "India" },
  { code: "SG", label: "Singapore" },
  { code: "SE", label: "Sweden" },
  { code: "NL", label: "Netherlands" },
] as const;

export type WatchCountryCode = (typeof WATCH_COUNTRIES)[number]["code"];
