/**
 * Compact Jellyfin mark for media posters (Anticipated shelf, etc.).
 * Brand cyan (#00A4DC) with a short "JF" label — readable on a 48×64 poster.
 */
export function JellyfinPosterBadge({
  className = "",
  title = "In Jellyfin library",
}: {
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      aria-label={title}
      className={
        "pointer-events-none absolute left-0.5 top-0.5 z-10 inline-flex h-4 min-w-4 items-center justify-center rounded-[3px] bg-[#00A4DC] px-0.5 text-[8px] font-bold leading-none tracking-tight text-white shadow-sm " +
        className
      }
    >
      JF
    </span>
  );
}
