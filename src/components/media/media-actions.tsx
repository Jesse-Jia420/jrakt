"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, Plus, Edit3, Eye, ListChecks, Loader2, X } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StarRating } from "@/components/media/star-rating";
import { WatchedDatePopover, type WatchedChoice } from "@/components/media/watched-date-popover";
import {
  addMediaToDefaultList,
  markUnwatched,
  markWatched,
  rateMedia,
  upsertReview,
} from "@/app/(app)/actions";
import { setStatus } from "@/app/(app)/status/actions";
import {
  addMediaToList,
  createListWithMedia,
  removeMediaFromList,
} from "@/app/(app)/lists/actions";

export interface MediaActionsProps {
  tmdbId: number;
  mediaType: "movie" | "tv";
  inWatchlist: boolean;
  watched: boolean;
  rating: number | null;
  review: string | null;
  /**
   * TMDB release_date / first_air_date as YYYY-MM-DD. Drives the
   * "Release date" option in the watched-date popover. May be null
   * for unindexed / unreleased entries.
   */
  releaseDate: string | null;
}

interface UserList {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
  isDefault: boolean;
  containsCurrent: boolean;
}

export function MediaActions(props: MediaActionsProps) {
  const { push } = useToast();
  const ta = useTranslations("actions");
  const tt = useTranslations("toasts");
  const tc = useTranslations("common");
  const tw = useTranslations("watched");
  const [isPending, startTransition] = useTransition();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewText, setReviewText] = useState(props.review ?? "");
  const [watched, setWatched] = useState(props.watched);
  const [rating, setRating] = useState<number | null>(props.rating);
  const [inList, setInList] = useState(props.inWatchlist);

  useEffect(() => {
    setWatched(props.watched);
  }, [props.watched]);
  useEffect(() => {
    setRating(props.rating);
  }, [props.rating]);
  useEffect(() => {
    setInList(props.inWatchlist);
  }, [props.inWatchlist]);
  useEffect(() => {
    setReviewText(props.review ?? "");
  }, [props.review]);

  function withToast(label: string, fn: () => Promise<void>, after?: () => void) {
    startTransition(async () => {
      try {
        await fn();
        after?.();
        push({ title: label, variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  // Resolve a WatchedChoice to a server action + a human-readable toast.
  // `watching` goes through `setStatus` so the show-level status updates
  // cleanly (TV uses ShowStatus, not WatchHistory.status). Everything else
  // appends a WatchHistory row with a specific watchedAt.
  function handleWatchedChoice(choice: WatchedChoice) {
    if (choice.kind === "watching") {
      withToast(tw("markedWatching"), () =>
        setStatus({ tmdbId: props.tmdbId, mediaType: props.mediaType, status: "watching" }),
        () => setWatched(true)
      );
      return;
    }
    const watchedAt = resolveWatchedAt(choice, props.releaseDate);
    if (!watchedAt) {
      // Defensive: releaseDate option should be disabled in the popover,
      // so we should never hit this branch in practice.
      push({ title: tt("failed"), variant: "danger" });
      return;
    }
    const dateLabel = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(watchedAt);
    withToast(tw("markedOnDate", { date: dateLabel }), () =>
      markWatched({
        tmdbId: props.tmdbId,
        mediaType: props.mediaType,
        watchedAt,
      }),
      () => {
        setWatched(true);
        setInList(false);
      }
    );
  }

  function handleUnwatch() {
    withToast(tw("markedUnwatched"), () =>
      markUnwatched({ tmdbId: props.tmdbId, mediaType: props.mediaType }),
      () => {
        setWatched(false);
        setRating(null);
        setReviewOpen(false);
        // Unwatch restores 想看 membership.
        setInList(true);
      }
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {watched ? (
          <Button
            variant="leaf"
            disabled={isPending}
            className="w-full active:scale-95"
            title={tw("unwatchHint")}
            onClick={handleUnwatch}
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {ta("watched")}
          </Button>
        ) : (
          <WatchedDatePopover
            mediaType={props.mediaType}
            releaseDate={props.releaseDate}
            disabled={isPending}
            triggerLabel={ta("markWatched")}
            triggerVariant="outline"
            onConfirm={handleWatchedChoice}
          />
        )}

        <AddToListPopover
          tmdbId={props.tmdbId}
          mediaType={props.mediaType}
          inWatchlist={inList}
          disabled={isPending}
          onAddDefault={() =>
            withToast(tt(`addedAnticipate.${props.mediaType}`), () =>
            addMediaToDefaultList({ tmdbId: props.tmdbId, mediaType: props.mediaType })
            , () => setInList(true))
          }
          // The popover can flip the default-list membership from the
          // "In default list" toggle inside its own body (see
          // handleToggleDefault). The outer button must reflect that
          // outcome, otherwise the user sees a stale "已想看 ✓" label
          // on the big button while the popover reports "未想看".
          onChangeInList={setInList}
        />

        {watched && (
          <Button
            variant="outline"
            onClick={() => setReviewOpen((v) => !v)}
            className="w-full active:scale-95"
          >
            <Edit3 className="h-4 w-4" />
            {props.review ? ta("editReview") : ta("writeReview")}
          </Button>
        )}
      </div>

      {watched && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">{tc("rate")}:</span>
          <StarRating
            value={rating}
            disabled={isPending}
            onChange={(score) =>
              withToast(tt("rated", { score }), () =>
                rateMedia({ tmdbId: props.tmdbId, mediaType: props.mediaType, score }),
                () => setRating(score)
              )
            }
          />
          {rating != null && <span className="text-sm text-muted-foreground">{rating}/10</span>}
          <span className="w-full text-xs text-muted-foreground">{ta("rate5Hint")}</span>
        </div>
      )}

      {watched && reviewOpen && (
        <div className="rounded-lg border border-border bg-card p-4">
          <textarea
            value={reviewText}
            onChange={(e) => setReviewText(e.target.value)}
            placeholder={ta("reviewPlaceholder")}
            className="min-h-[120px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setReviewOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button
              size="sm"
              disabled={isPending}
              onClick={() =>
                withToast(tt("reviewSaved"), () =>
                  upsertReview({
                    tmdbId: props.tmdbId,
                    mediaType: props.mediaType,
                    body: reviewText,
                  }).then(() => setReviewOpen(false))
                )
              }
            >
              {ta("saveReview")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Translate a WatchedChoice into a concrete Date for WatchHistory.watchedAt.
 *
 * `justWatched` → now (server will use its own clock if we omit it, but
 * passing a value keeps the toast message honest). `releaseDate` parses
 * the TMDB-supplied YYYY-MM-DD string into a local-midnight Date. Returns
 * null for malformed input — the caller should treat that as an error.
 */
function resolveWatchedAt(choice: WatchedChoice, releaseDate: string | null): Date | null {
  if (choice.kind === "justWatched") return new Date();
  if (choice.kind === "customDate") return choice.date;
  if (choice.kind === "releaseDate") {
    if (!releaseDate) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(releaseDate);
    if (!m) return null;
    const [, y, mo, d] = m;
    const date = new Date(Number(y), Number(mo) - 1, Number(d));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

// --- Add to list popover ----------------------------------------------------

export function AddToListPopover({
  tmdbId,
  sourceId,
  mediaType,
  inWatchlist,
  disabled,
  onAddDefault,
  onChangeInList,
}: {
  tmdbId: number;
  sourceId?: string;
  mediaType: "movie" | "tv" | "anime" | "manga" | "book" | "game";
  inWatchlist: boolean;
  disabled?: boolean;
  onAddDefault: () => void;
  /**
   * Called whenever the popover's own "in default list" toggle inside
   * the popover body changes the membership — add OR remove. The parent
   * uses this to keep its outer trigger button label in sync (so that
   * closing the popover doesn't leave a stale "已想看 ✓" on the big
   * button when the user just removed the item via the popover).
   */
  onChangeInList?: (next: boolean) => void;
}) {
  const { push } = useToast();
  const ta = useTranslations("actions");
  const tt = useTranslations("toasts");
  const tc = useTranslations("common");
  const tl = useTranslations("lists");
  const [open, setOpen] = useState(false);
  const [inList, setInList] = useState(inWatchlist);
  const [lists, setLists] = useState<UserList[] | null>(null);
  const [systemDefault, setSystemDefault] = useState<UserList | null>(null);
  const [togglingDefault, setTogglingDefault] = useState(false);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [creatingMode, setCreatingMode] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const fetchedOnce = useRef(false);

  // Fetch lists each time the popover opens. We could rely on Radix's
  // onOpenChange, but useEffect on `open` is simpler and stable.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetchedOnce.current = true;
    fetch(`/api/lists?tmdbId=${encodeURIComponent(sourceId ?? String(tmdbId))}&mediaType=${mediaType}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { lists: UserList[]; defaultList: UserList | null };
      })
      .then((data) => {
        if (!cancelled) {
          setLists(data.lists);
          setSystemDefault(data.defaultList);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setLists([]);
          setSystemDefault(null);
          push({ title: tt("couldNotLoadLists"), description: String(e), variant: "danger" });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tmdbId, sourceId, mediaType, push]);

  // Toggle the system default watchlist (movie/tv only). Reuses
  // add/remove list actions — the same path the main Anticipate button
  // uses — so optimistic state stays consistent.
  function handleToggleDefault() {
    if (!systemDefault || togglingDefault) return;
    const isIn = systemDefault.containsCurrent;
    setTogglingDefault(true);
    const action = isIn
      ? removeMediaFromList({ listId: systemDefault.id, tmdbId, mediaType, sourceId })
      : addMediaToList({ listId: systemDefault.id, tmdbId, mediaType, sourceId });
    action
      .then((res) => {
        if ("error" in res) throw new Error(res.error);
        setSystemDefault((cur) => cur ? { ...cur, containsCurrent: !isIn, itemCount: cur.itemCount + (isIn ? -1 : 1) } : cur);
        // Sync the outer trigger button. The user expects: if they
        // remove the item via the popover's inline toggle, the big
        // button on the page should flip back to "想看" when the
        // popover closes — not stay stuck on "已想看 ✓".
        onChangeInList?.(!isIn);
        push({
          title: isIn
            ? tt(`removedAnticipate.${mediaType}`)
            : tt(`addedAnticipate.${mediaType}`),
          variant: "leaf",
        });
      })
      .catch((e) => push({ title: tt("failed"), description: String(e), variant: "danger" }))
      .finally(() => setTogglingDefault(false));
  }

  function handleAdd(listId: string) {
    if (addingId) return;
    setAddingId(listId);
    // Optimistic update — flip containsCurrent to true immediately so the
    // row visually swaps to a disabled checkmark.
    setLists((cur) =>
      cur?.map((l) =>
        l.id === listId
          ? { ...l, containsCurrent: true, itemCount: l.itemCount + 0 }
          : l
      ) ?? null
    );

    addMediaToList({ listId, tmdbId, sourceId, mediaType })
      .then((res) => {
        if ("error" in res) {
          // Roll back optimistic update on failure.
          setLists((cur) =>
            cur?.map((l) =>
              l.id === listId ? { ...l, containsCurrent: false } : l
            ) ?? null
          );
          push({ title: tt("couldNotAddList"), description: res.error, variant: "danger" });
        } else {
          push({ title: tt("entryAdded"), variant: "leaf" });
        }
      })
      .catch((e) => {
        setLists((cur) =>
          cur?.map((l) =>
            l.id === listId ? { ...l, containsCurrent: false } : l
          ) ?? null
        );
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      })
      .finally(() => setAddingId(null));
  }

  function handleCreate() {
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    createListWithMedia({ name, tmdbId, sourceId, mediaType })
      .then((res) => {
        if ("error" in res) {
          push({ title: "Could not create list", description: res.error, variant: "danger" });
          return;
        }
        push({ title: `Added to "${res.listId === name ? name : "list"}"`, variant: "leaf" });
        // Refresh list cache so the new list shows up (it'll be in there
        // already, but with itemCount = 1 and containsCurrent = true).
        setLists((cur) => {
          const without = (cur ?? []).filter((l) => l.id !== res.listId);
          return [
            {
              id: res.listId,
              name,
              description: null,
              isPublic: false,
              itemCount: 1,
              containsCurrent: true,
              isDefault: false,
            },
            ...without,
          ];
        });
        setNewName("");
        setCreatingMode(false);
      })
      .catch((e) => {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      })
      .finally(() => setCreating(false));
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next && !inList) {
          setInList(true);
          onAddDefault();
          return;
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <Button
          variant={inList ? "default" : "outline"}
          className="w-full active:scale-95"
          disabled={disabled}
          aria-label={inList ? ta(`inAnticipate.${mediaType}`) : ta(`anticipate.${mediaType}`)}
        >
          {inList ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {inList ? ta(`inAnticipate.${mediaType}`) : ta(`anticipate.${mediaType}`)}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-80 rounded-lg border border-border bg-card text-card-foreground shadow-lg outline-none animate-fade-in"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-primary" />
              <h3 className="font-serif text-base">{ta("addToList")}</h3>
            </div>
            <Popover.Close asChild>
              <button
                aria-label={ta("close")}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </Popover.Close>
          </div>

          <div className="max-h-72 overflow-y-auto px-2 py-2">
            {loading && lists === null ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {tc("loading")}
              </div>
            ) : lists && lists.length === 0 && !systemDefault ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                {tl("empty")}
              </div>
            ) : (
              <ul className="space-y-1">
                {systemDefault && (
                  <li
                    className="group flex items-start gap-3 rounded-md border border-dashed border-border/60 bg-muted/30 px-2 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <p
                          className="truncate text-sm font-medium"
                          title={systemDefault.name}
                        >
                          {systemDefault.name}
                        </p>
                        <span
                          className="shrink-0 rounded-full bg-background px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground ring-1 ring-border"
                          title={tl("systemBadge")}
                        >
                          {tl("systemBadge")}
                        </span>
                        <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                          {systemDefault.itemCount}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 self-center">
                      {systemDefault.containsCurrent ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={togglingDefault}
                          onClick={handleToggleDefault}
                          className="h-7 px-2 text-xs"
                          aria-label={`Remove from ${systemDefault.name}`}
                        >
                          {togglingDefault ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Check className="h-3.5 w-3.5 text-leaf" />
                              {ta(`inAnticipate.${mediaType}`)}
                            </>
                          )}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={togglingDefault}
                          onClick={handleToggleDefault}
                          className="h-7 px-2 text-xs"
                          aria-label={`Add to ${systemDefault.name}`}
                        >
                          {togglingDefault ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" />
                              {ta(`anticipate.${mediaType}`)}
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  </li>
                )}
                {systemDefault && lists && lists.length > 0 && (
                  <li aria-hidden className="my-1 ml-2 mr-2 border-t border-border" />
                )}
                {(lists ?? []).map((list) => (
                  <li
                    key={list.id}
                    className="group flex items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium" title={list.name}>
                          {list.name}
                        </p>
                        <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                          {list.itemCount}
                        </span>
                      </div>
                      {list.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {list.description}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 self-center">
                      {list.containsCurrent ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-md border border-leaf/40 bg-leaf/10 px-2 py-1 text-xs font-medium text-leaf"
                          title="Already in this list"
                        >
                          <Check className="h-3.5 w-3.5" />
                          In list
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={addingId === list.id}
                          onClick={() => handleAdd(list.id)}
                          className="h-7 px-2 text-xs"
                          aria-label={`Add to ${list.name}`}
                        >
                          {addingId === list.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" />
                              {tl("addButton")}
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-border px-3 py-3">
            {!creatingMode ? (
              <button
                onClick={() => setCreatingMode(true)}
                className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                {tl("newList")}
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCreate();
                }}
                className="space-y-2"
              >
                <Input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={tl("listName")}
                  maxLength={80}
                  disabled={creating}
                  className="h-9 text-sm"
                />
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={creating}
                    onClick={() => {
                      setCreatingMode(false);
                      setNewName("");
                    }}
                  >
                    {tc("cancel")}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={creating || !newName.trim()}
                  >
                    {creating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      tl("createButton")
                    )}
                  </Button>
                </div>
              </form>
            )}
          </div>

          <Popover.Arrow className="fill-card" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
