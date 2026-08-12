"use client";

import { useState, useTransition } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Eye,
  Tv,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type WatchedChoice =
  | { kind: "watching" }
  | { kind: "justWatched" }
  | { kind: "releaseDate" }
  | { kind: "customDate"; date: Date };

interface WatchedDatePopoverProps {
  /**
   * "tv" exposes the "Currently watching" option, which only makes sense
   * for episodic shows. "movie" hides it — a film is either watched or it
   * isn't.
   */
  mediaType: "movie" | "tv";
  /**
   * TMDB release_date / first_air_date as a YYYY-MM-DD string. May be
   * null/empty if the metadata hasn't been fetched yet. When set, the
   * "Release date" option is enabled; otherwise it's rendered disabled
   * with a "No release date" tooltip.
   */
  releaseDate: string | null;
  /** Disable the trigger while the parent is in a pending transition. */
  disabled?: boolean;
  /** Trigger button label — usually the "Mark watched" / "Watched" copy. */
  triggerLabel: string;
  /** Visual style of the trigger button. Defaults to `outline`. */
  triggerVariant?: "outline" | "leaf";
  /**
   * Fired when the user confirms a watched-date choice. The parent owns
   * the actual server call + toast + revalidate.
   */
  onConfirm: (choice: WatchedChoice) => void;
}

export function WatchedDatePopover({
  mediaType,
  releaseDate,
  disabled,
  triggerLabel,
  triggerVariant = "outline",
  onConfirm,
}: WatchedDatePopoverProps) {
  const t = useTranslations("watched");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [customDate, setCustomDate] = useState("");
  const [step, setStep] = useState<"list" | "custom">("list");
  const [, startTransition] = useTransition();

  // The "Release date" button is only selectable when we actually have a
  // date — TMDB occasionally omits this for unreleased or stub entries.
  const releaseDateObj = parseIsoDate(releaseDate);
  const releaseLabel = releaseDateObj
    ? formatHumanDate(releaseDateObj, localeForIntl())
    : null;

  function reset() {
    setCustomDate("");
    setStep("list");
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleConfirm(choice: WatchedChoice) {
    startTransition(() => {
      onConfirm(choice);
      setOpen(false);
      reset();
    });
  }

  function pickCustom() {
    setStep("custom");
  }

  function confirmCustom() {
    const parsed = parseIsoDate(customDate);
    if (!parsed) return;
    handleConfirm({ kind: "customDate", date: parsed });
  }

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <Button variant={triggerVariant} disabled={disabled} className="w-full active:scale-95">
          <Eye className="h-4 w-4" />
          {triggerLabel}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="center"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-72 rounded-lg border border-border bg-card text-card-foreground shadow-lg outline-none animate-fade-in"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-primary" />
              <h3 className="font-serif text-base">{t("pickDate")}</h3>
            </div>
            <Popover.Close asChild>
              <button
                aria-label={tc("close")}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </Popover.Close>
          </div>

          {step === "list" ? (
            <ul className="space-y-1 px-2 py-2">
              {mediaType === "tv" && (
                <WatchedOption
                  icon={<Tv className="h-4 w-4 text-muted-foreground" />}
                  label={t("optionWatching")}
                  onClick={() => handleConfirm({ kind: "watching" })}
                />
              )}
              <WatchedOption
                icon={<CheckCircle2 className="h-4 w-4 text-leaf" />}
                label={t("optionJustWatched")}
                onClick={() => handleConfirm({ kind: "justWatched" })}
              />
              <WatchedOption
                icon={<CalendarClock className="h-4 w-4 text-muted-foreground" />}
                label={t("optionReleaseDate")}
                sublabel={releaseLabel ?? t("releaseDateMissing")}
                disabled={!releaseDateObj}
                onClick={() => handleConfirm({ kind: "releaseDate" })}
              />
              <WatchedOption
                icon={<CalendarDays className="h-4 w-4 text-muted-foreground" />}
                label={t("optionCustomDate")}
                onClick={pickCustom}
              />
            </ul>
          ) : (
            <div className="space-y-3 px-4 py-4">
              <p className="text-xs text-muted-foreground">{t("optionCustomDateHint")}</p>
              <label className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("customDateLabel")}
              </label>
              <Input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                max={todayIso()}
                aria-label={t("customDateLabel")}
                placeholder={t("customDatePlaceholder")}
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setStep("list")}
                >
                  {tc("back")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!parseIsoDate(customDate)}
                  onClick={confirmCustom}
                >
                  {t("confirm")}
                </Button>
              </div>
            </div>
          )}

          <Popover.Arrow className="fill-card" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function WatchedOption({
  icon,
  label,
  sublabel,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  sublabel?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="group flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
      >
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{label}</span>
          {sublabel && (
            <span className="block text-xs text-muted-foreground">{sublabel}</span>
          )}
        </span>
      </button>
    </li>
  );
}

function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  // Both YYYY-MM-DD (release_date from TMDB) and full ISO strings are
  // accepted. We normalize to local midnight so date-only values don't
  // drift across timezones when stored as Date.
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function formatHumanDate(date: Date, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(date);
  } catch {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
}

function localeForIntl(): string {
  // next-intl exposes the active locale off `document.documentElement.lang`
  // when running on the client; this is a best-effort fallback.
  if (typeof document !== "undefined" && document.documentElement.lang) {
    return document.documentElement.lang;
  }
  return "en-US";
}

function todayIso(): string {
  // `new Date()` then `.toISOString()` is UTC; date inputs in the picker
  // need a *local* max so users can't accidentally pick a future date
  // (e.g. picking today in a UTC-5 zone while the server is in UTC).
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}