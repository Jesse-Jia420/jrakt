"use client";

import * as React from "react";
import { createPortal } from "react-dom";

/**
 * Empty host for hub TypeTabs. Lives inside the sticky header stack in
 * `(app)/layout.tsx` so the media-type bar shares one sticky layer with
 * the header (avoids dual-sticky 1px jitter) and inherits the same
 * glass chrome.
 */
export function StickySubnavHost() {
  return <div id="app-sticky-subnav" className="empty:hidden" />;
}

/**
 * Portal children into `#app-sticky-subnav`. Until the host exists
 * (SSR / first client paint), skip painting the bar in-flow — a duplicate
 * under the header would flash. One frame without tabs is fine.
 *
 * Always leave a zero-height in-flow sentinel so parent `space-y-*` still
 * applies between the sticky type tabs and the first page section (Home
 * 「继续」, Library, Lists, etc.). Without it the portal removes the bar
 * from flow and content sits flush under the sticky chrome.
 */
export function StickySubnavPortal({ children }: { children: React.ReactNode }) {
  const [host, setHost] = React.useState<HTMLElement | null>(null);

  React.useLayoutEffect(() => {
    setHost(document.getElementById("app-sticky-subnav"));
  }, []);

  return (
    <>
      {host ? createPortal(children, host) : null}
      <div aria-hidden className="pointer-events-none h-0 w-full" />
    </>
  );
}
