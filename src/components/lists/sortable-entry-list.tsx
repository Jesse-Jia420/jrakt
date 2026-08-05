"use client";

import * as React from "react";
import Link from "next/link";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { moveListEntry, removeListEntry } from "@/app/(app)/lists/actions";

// Toast notifications are intentionally omitted here: the shared `useToast`
// hook throws when called outside a mounted <Toaster />, which is a separate
// pre-existing bug in this codebase. The state revert below is the primary
// failure signal — the row snaps back if the server action fails.

export type SortableEntry = {
  id: string;
  position: number;
  mediaItem: {
    id: string;
    tmdbId: number;
    // Prisma types this as string; narrow at the boundary.
    mediaType: string;
    title: string;
    posterPath: string | null;
    releaseDate: string | null;
  };
};

function asMediaType(value: string): "movie" | "tv" {
  return value === "tv" ? "tv" : "movie";
}

export function SortableEntryList({
  entries: initialEntries,
  listId,
}: {
  entries: SortableEntry[];
  listId: string;
}) {
  const [entries, setEntries] = React.useState<SortableEntry[]>(initialEntries);
  const draggingRef = React.useRef(false);

  // If the server re-renders with a new ordering (e.g. after revalidate),
  // sync it back into local state — unless we're in the middle of a drag.
  React.useEffect(() => {
    if (draggingRef.current) return;
    setEntries(initialEntries);
  }, [initialEntries]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = React.useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const oldIndex = entries.findIndex((e) => e.id === active.id);
      const newIndex = entries.findIndex((e) => e.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;

      const previous = entries;
      const next = arrayMove(entries, oldIndex, newIndex);
      setEntries(next);

      try {
        await moveListEntry({
          entryId: String(active.id),
          targetPosition: newIndex,
        });
      } catch (err) {
        setEntries(previous);
        // eslint-disable-next-line no-console
        console.error("Failed to reorder list entry", err);
      }
    },
    [entries]
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => {
        draggingRef.current = true;
      }}
      onDragCancel={() => {
        draggingRef.current = false;
      }}
      onDragEnd={(e) => {
        draggingRef.current = false;
        void handleDragEnd(e);
      }}
    >
      <SortableContext
        items={entries.map((e) => e.id)}
        strategy={verticalListSortingStrategy}
      >
        <ol className="divide-y divide-border">
          {entries.map((entry, idx) => (
            <SortableRow
              key={entry.id}
              entry={entry}
              index={idx}
              listId={listId}
              onRemoveError={(msg) =>
                // eslint-disable-next-line no-console
                console.error("Failed to remove list entry", msg)
              }
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({
  entry,
  index,
  listId,
  onRemoveError,
}: {
  entry: SortableEntry;
  index: number;
  listId: string;
  onRemoveError: (msg: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: entry.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={
        "flex items-center gap-3 py-3 transition-shadow " +
        (isDragging
          ? "rounded-md bg-card shadow-lg ring-1 ring-primary/30"
          : "")
      }
    >
      <span className="w-6 shrink-0 text-center text-xs text-muted-foreground">
        {index + 1}
      </span>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={
          entry.mediaItem.posterPath
            ? `https://image.tmdb.org/t/p/w92${entry.mediaItem.posterPath}`
            : ""
        }
        alt=""
        className="h-16 w-11 shrink-0 rounded object-cover ring-1 ring-white/5"
      />

      <div className="min-w-0 flex-1">
        <Link
          href={
            asMediaType(entry.mediaItem.mediaType) === "tv"
              ? `/shows/${entry.mediaItem.tmdbId}`
              : `/movies/${entry.mediaItem.tmdbId}`
          }
          className="block truncate text-sm font-medium hover:underline"
        >
          {entry.mediaItem.title}
        </Link>
        <p className="text-xs text-muted-foreground">
          {asMediaType(entry.mediaItem.mediaType).toUpperCase()} ·{" "}
          {entry.mediaItem.releaseDate?.slice(0, 4) ?? "—"}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label="Drag to reorder"
          title="Drag to reorder"
          {...attributes}
          {...listeners}
          className="inline-flex h-11 w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <GripVertical className="h-5 w-5" />
        </button>

        <form
          action={async (formData) => {
            try {
              await removeListEntry(formData);
            } catch (err) {
              onRemoveError(
                err instanceof Error ? err.message : "Try again."
              );
            }
          }}
        >
          <input type="hidden" name="listId" value={listId} />
          <input type="hidden" name="entryId" value={entry.id} />
          <Button
            type="submit"
            variant="destructive"
            size="icon"
            aria-label="Remove"
            title="Remove"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </form>
      </div>
    </li>
  );
}