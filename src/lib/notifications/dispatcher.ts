import { prisma } from "@/lib/db";
import { notify, type AppriseNotifyInput } from "./apprise";

export type NotificationKind = "calendar" | "sync" | "scrobble";

export interface DispatchInput {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
}

/**
 * Send a notification to every enabled channel of `kind` for `userId`,
 * honoring the user's NotificationPreference for that kind.
 *
 * Best-effort: never throws. Returns counts for logging.
 */
export async function dispatchToUser(input: DispatchInput): Promise<{ sent: number; skipped: number }> {
  let sent = 0;
  let skipped = 0;

  const pref = await prisma.notificationPreference.findUnique({
    where: { userId_kind: { userId: input.userId, kind: input.kind } },
  });
  // Default: opt-in. If a row exists with enabled=false, skip.
  if (pref && pref.enabled === false) {
    return { sent: 0, skipped: 0 };
  }

  const channels = await prisma.notificationChannel.findMany({
    where: { userId: input.userId, kind: input.kind, enabled: true },
  });

  if (channels.length === 0) {
    skipped = 1;
    return { sent, skipped };
  }

  for (const ch of channels) {
    const payload: AppriseNotifyInput = {
      url: ch.appriseUrl,
      title: `[${input.kind}] ${input.title}`,
      body: input.body,
      kind: input.kind,
    };
    const r = await notify(payload);
    if (r.ok) sent++;
    else skipped++;
  }

  return { sent, skipped };
}