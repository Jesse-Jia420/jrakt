"use client";
import * as React from "react";

type Toast = { id: number; title: string; description?: string; variant?: "default" | "leaf" | "danger" };

const Ctx = React.createContext<{ push: (t: Omit<Toast, "id">) => void } | null>(null);

export function useToast() {
  const ctx = React.useContext(Ctx);
  // SSR / pre-hydration safety: return a no-op so client code doesn't crash
  // when rendered outside the <Toaster /> provider (e.g. RSC pass).
  if (!ctx) return { push: () => {} };
  return ctx;
}

export function Toaster() {
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const push = React.useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((cur) => [...cur, { ...t, id }]);
    setTimeout(() => setToasts((cur) => cur.filter((x) => x.id !== id)), 3000);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={
              "pointer-events-auto rounded-md border border-border bg-card p-3 text-sm shadow-lg animate-slide-up " +
              (t.variant === "leaf"
                ? "border-leaf/40"
                : t.variant === "danger"
                ? "border-danger/40"
                : "")
            }
          >
            <div className="font-medium">{t.title}</div>
            {t.description && (
              <div className="text-xs text-muted-foreground">{t.description}</div>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}