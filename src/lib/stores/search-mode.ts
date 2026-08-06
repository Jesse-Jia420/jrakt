"use client";

/**
 * Tiny external store for the "search focus mode" used by the global
 * search bar and the bottom tabs nav.
 *
 * When the user clicks (or focuses) the floating search bar:
 *   1. `isActive` flips to true.
 *   2. `previousTabHref` records the tab the user was on so the bottom
 *      footer can keep that single button visible on the left flank.
 * When the close (X) button is tapped, both fields reset.
 *
 * Designed for `useSyncExternalStore` so both the floating bar and the
 * bottom tabs can subscribe synchronously without prop drilling or a
 * React context that would force every consumer to re-render on every
 * navigation.
 */

type Listener = () => void;

interface SearchModeState {
  isActive: boolean;
  previousTabHref: string;
}

let state: SearchModeState = {
  isActive: false,
  previousTabHref: "/home",
};

const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l();
}

export const searchModeStore = {
  getSnapshot(): SearchModeState {
    return state;
  },
  getServerSnapshot(): SearchModeState {
    return state;
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  activate(previousTabHref: string) {
    if (state.isActive && state.previousTabHref === previousTabHref) return;
    state = { isActive: true, previousTabHref };
    emit();
  },
  deactivate() {
    if (!state.isActive) return;
    state = { isActive: false, previousTabHref: state.previousTabHref };
    emit();
  },
  /**
   * Only update the remembered tab (used when the user navigates while
   * the search bar is focused so the bottom footer tracks the latest tab).
   */
  setPreviousTab(href: string) {
    if (state.previousTabHref === href) return;
    state = { ...state, previousTabHref: href };
    emit();
  },
};
