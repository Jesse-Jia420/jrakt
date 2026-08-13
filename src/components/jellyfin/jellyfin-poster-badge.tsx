/**
 * Official Jellyfin mark (simple-icons path, brand cyan).
 * Used as poster corner badge (home Anticipated) and inline list mark
 * (/anticipated) — never the "JF" text abbreviation.
 */
export function JellyfinIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        fill="#00A4DC"
        d="M12 .002C8.826.002-1.398 18.537.16 21.666c1.56 3.129 22.14 3.094 23.682 0C25.384 18.573 15.177 0 12 0zm7.76 18.949c-1.008 2.028-14.493 2.05-15.514 0C3.224 16.9 9.92 4.755 12.003 4.755c2.081 0 8.77 12.166 7.759 14.196zM12 9.198c-1.054 0-4.446 6.15-3.93 7.189.518 1.04 7.348 1.027 7.86 0 .511-1.027-2.874-7.19-3.93-7.19z"
      />
    </svg>
  );
}

/** Corner badge for larger posters (home Anticipated shelf). */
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
        "pointer-events-none absolute left-1 top-1 z-10 inline-flex items-center justify-center rounded-md bg-black/60 p-1 shadow-sm ring-1 ring-white/15 backdrop-blur-[1px] " +
        className
      }
    >
      <JellyfinIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
    </span>
  );
}

/** Inline mark for compact list rows (/anticipated). */
export function JellyfinInlineMark({
  className = "",
  title = "In Jellyfin library",
  showLabel = false,
}: {
  className?: string;
  title?: string;
  showLabel?: boolean;
}) {
  return (
    <span
      title={title}
      aria-label={title}
      className={
        "inline-flex shrink-0 items-center gap-1 rounded-md bg-[#00A4DC]/15 px-1.5 py-0.5 ring-1 ring-inset ring-[#00A4DC]/35 " +
        className
      }
    >
      <JellyfinIcon className="h-3.5 w-3.5" />
      {showLabel ? (
        <span className="text-[10px] font-medium text-[#0084b0] dark:text-[#5ec8ef]">
          Jellyfin
        </span>
      ) : null}
    </span>
  );
}
