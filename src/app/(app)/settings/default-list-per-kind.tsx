"use client";

import { useTransition } from "react";
import { ListChecks, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { setDefaultListForKind } from "@/app/(app)/lists/actions";
import { useToast } from "@/components/ui/toaster";
import type { MediaKind } from "@/lib/media";

interface UserList {
  id: string;
  name: string;
}

export interface DefaultListOption {
  kind: MediaKind;
  /** The user's current default list for this kind, if any. */
  currentListId: string | null;
  /** All user-owned CustomList rows (excluding the system defaults). */
  candidates: UserList[];
}

/**
 * Per-kind default-list picker for the Settings page.
 *
 * Renders one `<select>` per media kind. Changing the selection calls
 * `setDefaultListForKind({ kind, listId })`, which:
 *   - marks the chosen list as `isDefault: true` for this user
 *   - unmarks any other `isDefault: true` rows for this user
 *   - shows a success / failure toast
 *
 * The form is purely server-action driven — no client state for the list
 * itself; after revalidate the parent page picks up the new default.
 */
export function DefaultListPerKindSection({ options }: { options: DefaultListOption[] }) {
  const t = useTranslations("settings");
  const tt = useTranslations("toasts");
  const { push } = useToast();
  const [pending, startTransition] = useTransition();

  function handleChange(kind: MediaKind, value: string) {
    const listId = value === "" ? null : value;
    startTransition(async () => {
      const res = await setDefaultListForKind({ kind, listId });
      if ("error" in res) {
        push({ title: tt("failed"), description: res.error, variant: "danger" });
        return;
      }
      push({
        title: listId ? tt("defaultListSet", { kind: t(`kind.${kind}`) }) : tt("defaultListCleared", { kind: t(`kind.${kind}`) }),
        variant: "leaf",
      });
    });
  }

  return (
    <section className="rounded-lg border border-border bg-card p-6">
      <div className="flex items-center gap-2">
        <ListChecks className="h-4 w-4 text-muted-foreground" />
        <h2 className="font-serif text-2xl">{t("defaultListPerKind")}</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{t("defaultListHelp")}</p>

      <ul className="mt-4 space-y-3">
        {options.map((opt) => (
          <li
            key={opt.kind}
            className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-background px-3 py-2"
          >
            <label className="min-w-[7rem] text-sm font-medium capitalize">
              {t(`kind.${opt.kind}`)}
            </label>
            <select
              aria-label={t("defaultListPerKind", { kind: t(`kind.${opt.kind}`) })}
              value={opt.currentListId ?? ""}
              onChange={(e) => handleChange(opt.kind, e.target.value)}
              disabled={pending}
              className="h-9 min-w-[200px] rounded-md border border-border bg-card px-2 text-sm"
            >
              <option value="">{t("noDefaultList")}</option>
              {opt.candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {pending && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}