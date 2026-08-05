"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createSyncToken } from "./actions";

export function TokenForm() {
  const [pending, start] = useTransition();
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="mt-4 space-y-3">
      <form
        action={(fd) =>
          start(async () => {
            const r = await createSyncToken(fd);
            if (r?.raw) setCreated(r.raw);
          })
        }
        className="flex gap-2"
      >
        <Input
          name="name"
          placeholder="Token name (e.g. 'Home Plex server')"
          required
          className="max-w-sm"
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create token"}
        </Button>
      </form>

      {created && (
        <div className="rounded-md border border-leaf/40 bg-leaf/10 p-4">
          <p className="text-sm font-medium text-leaf">
            Token created — copy now, you won't see it again.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 overflow-auto rounded bg-background p-2 text-xs">
              {created}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(created);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}