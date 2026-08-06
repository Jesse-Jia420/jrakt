import Link from "next/link";

export interface BookCard {
  sourceId: string;
  title: string;
  authors: string[];
  year: number | null;
  coverUrl: string | null;
}

export function BookPosterGrid({
  items,
  status,
  title,
  subtitle,
  emptyHint,
}: {
  items: BookCard[];
  status: Map<string, { inWatchlist: boolean; finished: boolean }>;
  title?: string;
  subtitle?: string;
  emptyHint: string;
}) {
  return (
    <section className="space-y-3">
      {title && (
        <header>
          <h2 className="font-serif text-2xl">{title}</h2>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </header>
      )}
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">
          {emptyHint}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {items.map((c) => (
            <BookPosterCard key={c.sourceId} item={c} status={status.get(c.sourceId)} />
          ))}
        </div>
      )}
    </section>
  );
}

export function BookPosterCard({
  item,
  status,
}: {
  item: BookCard;
  status?: { inWatchlist: boolean; finished: boolean };
}) {
  return (
    <Link
      href={`/books/${item.sourceId}`}
      className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        {item.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.coverUrl}
            alt={item.title}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-3 text-center text-xs text-muted-foreground">
            {item.title}
          </div>
        )}
        {(status?.finished || status?.inWatchlist) && (
          <div className="absolute right-1.5 top-1.5 flex gap-1">
            {status.finished && (
              <span className="rounded-full bg-leaf px-1.5 py-0.5 text-[10px] font-medium text-white">
                ✓
              </span>
            )}
            {status.inWatchlist && (
              <span className="rounded-full bg-card px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-border">
                +
              </span>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={item.title}>
          {item.title}
        </h3>
        <p className="truncate text-xs text-muted-foreground">
          {item.authors[0] ?? "—"}
          {item.year ? ` · ${item.year}` : ""}
        </p>
      </div>
    </Link>
  );
}
