import Link from "next/link";
import { GameCover } from "./game-cover";
import type { GameCard } from "./game-poster-grid";

export function GamePosterCard({
  item,
  status,
}: {
  item: GameCard;
  status?: string;
}) {
  return (
    <Link
      href={`/games/${item.igdbId}`}
      className="group block rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="poster-aspect relative overflow-hidden rounded-md bg-ink-800 ring-1 ring-white/5 poster-shadow">
        <GameCover
          url={item.coverUrl}
          alt={item.title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        {status && (
          <span className="absolute left-1.5 top-1.5 rounded-full bg-card/90 px-2 py-0.5 text-[10px] font-medium ring-1 ring-border">
            {status}
          </span>
        )}
        {item.rating != null && (
          <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
            ★ {item.rating.toFixed(1)}
          </span>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-medium" title={item.title}>
          {item.title}
        </h3>
        <p className="text-xs text-muted-foreground">
          {item.releaseDate?.slice(0, 4) ?? "—"}
        </p>
      </div>
    </Link>
  );
}