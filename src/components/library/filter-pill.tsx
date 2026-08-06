import Link from "next/link";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";

/**
 * "Filtering by \"foo\"" pill — shown above the grid in a browse view when
 * `q` (or `isbn`) is present in the URL. The X clears the filter by
 * navigating back to the bare tab (drops `q` / `isbn` from the URL).
 */
export function FilterPill({ q, clearHref }: { q: string; clearHref: string }) {
  const t = useTranslations("search.global");
  if (!q) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-xs">
        <span className="text-muted-foreground">{t("filteringBy", { q })}</span>
        <Link
          href={clearHref}
          aria-label={t("clearFilter")}
          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </Link>
      </span>
    </div>
  );
}
