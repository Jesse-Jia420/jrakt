"use client";

import * as React from "react";
import { useSyncExternalStore } from "react";
import { searchModeStore } from "@/lib/stores/search-mode";
import { cn } from "@/lib/utils";

/**
 * <main> wrapper that dynamically pads the bottom of page content to clear
 * the bottom tab bar + the floating search bar.
 *
 * Sizing math (mobile, idle search bar):
 *   - BottomTabs (h-12 + safe-area) ≈ 48 + 34 = 82px on iPhone
 *   - SearchBar floats at bottom-[safe-area+72px] with h-11 content ≈ 44px,
 *     so its top edge sits ≈ 116 + safe-area = ~150px from bottom on iPhone
 *   - Total reserved area when idle ≈ 150px → we want pb-[150px] on mobile
 *
 * When the search bar is in docked (active) mode, the bottom tabs fade out
 * and the search bar fills the strip. Reserved area shrinks to ≈ 78px
 * (44 content + safe-area). We taper down to pb-20 (80px) in that case so
 * page content has more breathing room above the dock.
 *
 * On md+ the bottom tabs and search-bar dock mode both shrink — we just
 * need a small pb-6 (24px) buffer.
 */
export function MainShell({ children }: { children: React.ReactNode }) {
  const isSearchActive = useSyncExternalStore(
    searchModeStore.subscribe,
    () => searchModeStore.getSnapshot().isActive,
    () => searchModeStore.getServerSnapshot().isActive
  );

  return (
    <main
      className={cn(
        // min-w-0 + overflow-x-clip: keep wide children from expanding the
        // page past the viewport without creating a scroll container
        // (overflow-x-hidden → overflow-y:auto breaks sticky header/tabs).
        // pt-6: breathing room under sticky chrome (header, and TypeTabs
        // when portaled) so titles like 「我的 jrakt」 / 「继续」 aren't flush.
        "container min-w-0 max-w-full overflow-x-clip pt-6",
        // Mobile: clear the bottom tab bar (≈82px) + the floating search
        // bar (≈44px stacked). pb-[150px] covers iPhone with safe-area.
        "pb-[150px]",
        // When the search bar docks (active), bottom tabs fade and the
        // search bar sits flush against the safe area. Reduce pb to
        // 80px so content can scroll closer to the dock.
        isSearchActive && "pb-20",
        // Desktop: small bottom buffer. Bottom tabs are hidden at md+,
        // search bar floats bottom-right.
        "md:pb-6"
      )}
    >
      {children}
    </main>
  );
}