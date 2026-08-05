import { imageUrl } from "@/lib/sources/igdb";

export function GameCover({ url, alt, className = "h-full w-full object-cover" }: { url?: string | null; alt: string; className?: string }) {
  const src = imageUrl(url);
  if (!src) return <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink-900 p-4 text-center text-xs text-muted-foreground">{alt}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} />;
}
