/**
 * Optional Sentry wiring (server-side via instrumentation.ts).
 * No-ops when SENTRY_DSN is unset.
 */

let initialized = false;

export async function initMonitoring() {
  if (initialized) return;
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;

  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init({
      dsn,
      enabled: true,
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    });
    initialized = true;
  } catch (e) {
    console.warn("[monitoring] failed to init Sentry", e);
  }
}

export async function captureException(error: unknown, context?: Record<string, unknown>) {
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) {
    console.error(error, context);
    return;
  }
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error, context ? { extra: context } : undefined);
  } catch {
    console.error(error, context);
  }
}
