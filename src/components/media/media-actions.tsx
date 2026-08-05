"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, Plus, Star, Edit3, Eye, ListChecks, Loader2, X } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addToWatchlist,
  markWatched,
  removeFromWatchlist,
  rateMedia,
  upsertReview,
} from "@/app/(app)/actions";
import { addMediaToList, createListWithMedia } from "@/app/(app)/lists/actions";

export interface MediaActionsProps {
  tmdbId: number;
  mediaType: "movie" | "tv";
  inWatchlist: boolean;
  watched: boolean;
  rating: number | null;
  review: string | null;
}

interface UserList {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  itemCount: number;
  containsCurrent: boolean;
}

export function MediaActions(props: MediaActionsProps) {
  const { push } = useToast();
  const ta = useTranslations("actions");
  const tt = useTranslations("toasts");
  const tc = useTranslations("common");
  const [isPending, startTransition] = useTransition();
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewText, setReviewText] = useState(props.review ?? "");

  function withToast(label: string, fn: () => Promise<void>) {
    startTransition(async () => {
      try {
        await fn();
        push({ title: label, variant: "leaf" });
      } catch (e) {
        push({ title: tt("failed"), description: String(e), variant: "danger" });
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Button
          variant={props.watched ? "leaf" : "outline"}
          onClick={() =>
            withToast(props.watched ? tt("alreadyWatched") : tt("markedWatched"), () =>
              markWatched({ tmdbId: props.tmdbId, mediaType: props.mediaType })
            )
          }
          disabled={isPending}
          className="w-full"
        >
          <Eye className="h-4 w-4" />
          {props.watched ? ta("watched") : ta("markWatched")}
        </Button>

        <Button
          variant={props.inWatchlist ? "default" : "outline"}
          onClick={() =>
            withToast(
              props.inWatchlist ? tt("removedFromWatchlist") : tt("addedToWatchlist"),
              props.inWatchlist
                ? () => removeFromWatchlist({ tmdbId: props.tmdbId, mediaType: props.mediaType })
                : () => addToWatchlist({ tmdbId: props.tmdbId, mediaType: props.mediaType })
            )
          }
          disabled={isPending}
          className="w-full"
        >
          <Plus className="h-4 w-4" />
          {props.inWatchlist ? ta("inWatchlist") : ta("addToWatchlist")}
        </Button>

        <AddToListPopover tmdbId={props.tmdbId} mediaType={props.mediaType} />

        <Button
          variant="outline"
          onClick={() => setReviewOpen((v) => !v)}
          className="w-full"
        >
          <Edit3 className="h-4 w-4" />
          {props.review ? ta("editReview") : ta("writeReview")}
        </Button>
      </div>

      <div className="-mx-1 flex flex-wrap items-center gap-0.5 px-1">
        <span className="mr-1 text-xs uppercase tracking-wide text-muted-foreground">{tc("rate")}:</span>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <button
            key={n}
            disabled={isPending}
            onClick={() =>
              withToast(tt("rated", { score: n }), () =>
                rateMedia({ tmdbId: props.tmdbId, mediaType: props.mediaType, score: n })
              )
            }
            className="flex h-9 w-9 items-center justify-center rounded hover:bg-muted active:bg-muted"
            title={`${n}/10`}
            aria-label={ta("rateOutOf", { score: n })}
          >
            <Star
              className={
                "h-4 w-4 " +
                (props.rating && n <= props.rating
                  ? "fill-accent text-accent"
                  : "text-muted-foreground")
              }
            />
          </button>
        ))}
        {props.rating != null && (
          <span className="ml-2 text-sm text-muted-foreground">{props.rating}/10</span>
        )}
      </div>

      {reviewOpen && (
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

// --- Add to list popover ----------------------------------------------------

function AddToListPopover({
  tmdbId,
  mediaType,
}: {
  tmdbId: number;
  mediaType: "movie" | "tv";
}) {
  const { push } = useToast();
  const ta = useTranslations("actions");
  const tt = useTranslations("toasts");
  const tc = useTranslations("common");
  const tl = useTranslations("lists");
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<UserList[] | null>(null);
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
    fetch(`/api/lists?tmdbId=${tmdbId}&mediaType=${mediaType}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { lists: UserList[] };
      })
      .then((data) => {
        if (!cancelled) setLists(data.lists);
      })
      .catch((e) => {
        if (!cancelled) {
          setLists([]);
          push({ title: tt("couldNotLoadLists"), description: String(e), variant: "danger" });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tmdbId, mediaType, push]);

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

    addMediaToList({ listId, tmdbId, mediaType })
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
    createListWithMedia({ name, tmdbId, mediaType })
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
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="outline" className="w-full" aria-label={ta("addToList")}>
          <ListChecks className="h-4 w-4" />
          {ta("addToList")}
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
            ) : lists && lists.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                {tl("empty")}
              </div>
            ) : (
              <ul className="space-y-1">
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
