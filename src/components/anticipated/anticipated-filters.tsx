"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export type AvailFilter = "all" | "jellyfin" | "streaming";
export type ReleaseFilter = "all" | "released" | "soon" | "later";

export function AnticipatedFilters({
  labels,
}: {
  labels: {
    availAll: string;
    availJellyfin: string;
    availStreaming: string;
    releaseAll: string;
    releaseReleased: string;
    releaseSoon: string;
    releaseLater: string;
  };
}) {
  const sp = useSearchParams();
  const type = sp.get("type") ?? "all";
  const avail = (sp.get("avail") as AvailFilter | null) ?? "all";
  const release = (sp.get("release") as ReleaseFilter | null) ?? "all";

  function href(next: { avail?: AvailFilter; release?: ReleaseFilter }) {
    const q = new URLSearchParams();
    if (type && type !== "all") q.set("type", type);
    const a = next.avail ?? avail;
    const r = next.release ?? release;
    if (a !== "all") q.set("avail", a);
    if (r !== "all") q.set("release", r);
    const s = q.toString();
    return s ? `/anticipated?${s}` : "/anticipated";
  }

  const availOpts: Array<{ id: AvailFilter; label: string }> = [
    { id: "all", label: labels.availAll },
    { id: "jellyfin", label: labels.availJellyfin },
    { id: "streaming", label: labels.availStreaming },
  ];
  const releaseOpts: Array<{ id: ReleaseFilter; label: string }> = [
    { id: "all", label: labels.releaseAll },
    { id: "released", label: labels.releaseReleased },
    { id: "soon", label: labels.releaseSoon },
    { id: "later", label: labels.releaseLater },
  ];

  return (
    <div className="space-y-2">
      <ChipRow
        options={availOpts}
        active={avail}
        makeHref={(id) => href({ avail: id })}
      />
      <ChipRow
        options={releaseOpts}
        active={release}
        makeHref={(id) => href({ release: id })}
      />
    </div>
  );
}

function ChipRow<T extends string>({
  options,
  active,
  makeHref,
}: {
  options: Array<{ id: T; label: string }>;
  active: T;
  makeHref: (id: T) => string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const isActive = opt.id === active;
        return (
          <Link
            key={opt.id}
            href={makeHref(opt.id)}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition",
              isActive
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground"
            )}
            scroll={false}
          >
            {opt.label}
          </Link>
        );
      })}
    </div>
  );
}
