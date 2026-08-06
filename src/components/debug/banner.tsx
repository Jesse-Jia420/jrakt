/**
 * Debug page banner — used to clearly mark a page as "this is a dev tool, not
 * part of the public UI". Kept yellow/amber so it stands out from normal
 * informational banners.
 */
export function DebugBanner({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/5 px-4 py-2 text-xs font-medium uppercase tracking-wide text-yellow-300">
      {message}
    </div>
  );
}