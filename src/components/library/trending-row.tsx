/**
 * Shared "Trending now" preview row used at the top of every section browse
 * view (Movies/TV/Anime/Manga/Books/Games).
 *
 * Each section passes already-shaped card data plus a render function for
 * one item, so this component stays type-agnostic — it never imports the
 * per-section poster-card components itself. The actual TMDB/AniList/IGDB/
 * OpenLibrary fetch logic lives in each `*-browse.tsx` so the row is just a
 * thin layout wrapper.
 */
export interface TrendingRowProps<T> {
  /** Header text, e.g. translated "Trending now". */
  title: string;
  /** Optional subtitle rendered below the header. */
  subtitle?: string;
  /** Items to render — typically capped at ~10. */
  items: T[];
  /** Render a single item card. */
  renderItem: (item: T, index: number) => React.ReactNode;
  /** Optional element rendered on the right of the header (e.g. "Browse all" link). */
  action?: React.ReactNode;
  /** Shown when `items` is empty. */
  emptyHint?: string;
  /** Optional className applied to the outer section. */
  className?: string;
}

export function TrendingRow<T>({
  title,
  subtitle,
  items,
  renderItem,
  action,
  emptyHint,
  className,
}: TrendingRowProps<T>) {
  return (
    <section className={className}>
      <header className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl">{title}</h2>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </header>
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-6 text-center text-sm text-muted-foreground">
          {emptyHint ?? ""}
        </div>
      ) : (
        <div className="flex min-w-0 snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-thin">
          {items.map((it, idx) => (
            <div
              key={idx}
              className="w-[140px] flex-none snap-start sm:w-[160px] md:w-[180px]"
            >
              {renderItem(it, idx)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}