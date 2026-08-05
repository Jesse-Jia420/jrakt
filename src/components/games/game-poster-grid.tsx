import Link from "next/link";
import { GameCover } from "./game-cover";

export interface GameCard { igdbId: number; title: string; coverUrl: string | null; releaseDate: string | null; rating: number | null; }

export function GamePosterGrid({ items, status, title, subtitle, emptyHint }: { items: GameCard[]; status: Map<number, string>; title?: string; subtitle?: string; emptyHint: string }) {
  return <section className="space-y-3">
    {title && <header><h2 className="font-serif text-2xl">{title}</h2>{subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}</header>}
    {items.length === 0 ? <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center text-sm text-muted-foreground">{emptyHint}</div> : <div className="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{items.map((item) => <Link key={item.igdbId} href={`/games/${item.igdbId}`} className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"><div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow"><GameCover url={item.coverUrl} alt={item.title} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />{status.get(item.igdbId) && <span className="absolute left-1.5 top-1.5 rounded-full bg-card/90 px-2 py-0.5 text-[10px] font-medium ring-1 ring-border">{status.get(item.igdbId)}</span>}{item.rating != null && <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white">★ {item.rating.toFixed(1)}</span>}</div><div className="mt-2 px-0.5"><h3 className="truncate text-sm font-medium" title={item.title}>{item.title}</h3><p className="text-xs text-muted-foreground">{item.releaseDate?.slice(0, 4) ?? "—"}</p></div></Link>)}</div>}
  </section>;
}
