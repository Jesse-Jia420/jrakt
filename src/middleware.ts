import { NextRequest, NextResponse } from "next/server";

const VALID_TYPES: ReadonlyArray<string> = [
  "all",
  "movie",
  "tv",
  "anime",
  "manga",
  "book",
  "game",
];

/**
 * Sync the `?type=` query param to the `jrakt:type` cookie so the
 * active media kind carries over between hub pages.
 *
 * Server Components can't `cookies().set()` in Next 14 — the cookie
 * can only be set from a Route Handler, Server Action, or *here*
 * (Middleware, which runs before SSR and owns the response headers).
 *
 * Behavior:
 *   - If the URL has a valid `?type=` AND no `jrakt:type` cookie is
 *     set yet (or is empty/invalid), write the cookie so subsequent
 *     navigations without `?type=` pick it up.
 *   - If `jrakt:type` is already set, we never overwrite it from the
 *     URL — explicit cookie state always wins so the user doesn't
 *     lose their last manual selection to a stale share-link.
 *   - If the URL has no `?type=`, leave the cookie alone.
 *
 * This runs on every request but only does one regex parse + cheap
 * header copy when it has to, so the cost is negligible.
 */
export function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const urlType = url.searchParams.get("type");
  const cookieType = req.cookies.get("jrakt:type")?.value;

  const urlTypeValid =
    !!urlType && (VALID_TYPES as ReadonlyArray<string>).includes(urlType);
  const cookieValid =
    !!cookieType &&
    (VALID_TYPES as ReadonlyArray<string>).includes(cookieType);

  // Nothing to do — cookie already set, or URL didn't ask for one.
  if (!urlTypeValid || cookieValid) {
    return NextResponse.next();
  }

  const res = NextResponse.next();
  res.cookies.set("jrakt:type", urlType, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365, // 1 year
    sameSite: "lax",
  });
  return res;
}

/**
 * Skip middleware on static assets / image routes / internal Next
 * paths — we only care about app routes where `?type=` is meaningful.
 * (Keeping the matcher narrow is also a perf win.)
 */
export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     *  - api routes
     *  - _next/static, _next/image, favicon, icon, manifest, sw
     *  - files with an extension (e.g. .png, .css, .js)
     */
    "/((?!api|_next/static|_next/image|favicon|icon|manifest|sw|.*\\..*).*)",
  ],
};