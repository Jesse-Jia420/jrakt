/**
 * Per-user Netflix sync orchestrator.
 *
 * Invoked by:
 *  - the standalone worker process (`worker/netflix-sync.ts`) on a timer
 *  - the "Sync now" server action in /settings/netflix
 *
 * Steps for each user:
 *  1. Load + decrypt credentials.
 *  2. Scrape viewingactivity (returns activity + cookies).
 *  3. For each (title, watchedAt) not already imported, parse + map to TMDB.
 *  4. If mapped, write jrakt's existing WatchHistory (+ EpisodeProgress for TV).
 *  5. Persist a NetflixViewingSync row (so we don't re-import + have an audit log).
 *  6. Save encrypted cookies back to the connection.
 */

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { decrypt, encrypt } from "./crypto";
import { mapToTmdb, parseNetflixTitle } from "./parser";
import { scrapeNetflixActivity } from "./scraper";
import { cacheMediaItem } from "@/lib/media";
import { tmdb } from "@/lib/tmdb";

export type SyncStatus =
  | "ok"
  | "auth_failed"
  | "scrape_failed"
  | "ratelimited"
  | "partial"
  | "not_deployed"
  | "no_connection";

export interface SyncResult {
  ok: boolean;
  status: SyncStatus;
  added: number;
  skipped: number;
  errors: string[];
  message?: string;
}

function assertSelfHosted(): void {
  if (process.env.DEPLOYMENT_TARGET !== "self-hosted") {
    throw new Error(
      "Netflix sync is disabled. Set DEPLOYMENT_TARGET=self-hosted to enable it. " +
        "This feature uses headless browser automation against Netflix.com and is " +
        "not safe to run on shared/multi-tenant infrastructure."
    );
  }
}

export async function runSyncForUser(userId: string): Promise<SyncResult> {
  try {
    assertSelfHosted();
  } catch (err) {
    return {
      ok: false,
      status: "not_deployed",
      added: 0,
      skipped: 0,
      errors: [err instanceof Error ? err.message : String(err)],
    };
  }

  const conn = await prisma.netflixConnection.findUnique({ where: { userId } });
  if (!conn) {
    return {
      ok: false,
      status: "no_connection",
      added: 0,
      skipped: 0,
      errors: ["No NetflixConnection for this user."],
    };
  }

  const errors: string[] = [];
  let added = 0;
  let skipped = 0;

  let email: string;
  let password: string;
  let existingCookies: string | undefined;
  try {
    email = decrypt(conn.encryptedEmail);
    password = decrypt(conn.encryptedPassword);
    existingCookies = conn.encryptedCookies
      ? decrypt(conn.encryptedCookies)
      : undefined;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.netflixConnection.update({
      where: { id: conn.id },
      data: {
        lastSyncedAt: new Date(),
        lastSyncStatus: "scrape_failed",
        lastSyncMessage: "Could not decrypt credentials — was AUTH_SECRET changed?",
        lastSyncItemsAdded: 0,
      },
    });
    return { ok: false, status: "scrape_failed", added: 0, skipped: 0, errors: [msg] };
  }

  const scrape = await scrapeNetflixActivity({
    email,
    password,
    profileName: conn.profileName,
    existingCookies,
  });

  if (!scrape.ok) {
    const status: SyncStatus =
      scrape.errorKind === "auth_failed"
        ? "auth_failed"
        : scrape.errorKind === "ratelimited"
          ? "ratelimited"
          : "scrape_failed";
    await prisma.netflixConnection.update({
      where: { id: conn.id },
      data: {
        lastSyncedAt: new Date(),
        lastSyncStatus: status,
        lastSyncMessage: scrape.error ?? "Scrape failed",
        lastSyncItemsAdded: 0,
      },
    });
    return { ok: false, status, added: 0, skipped: 0, errors: [scrape.error ?? "scrape failed"] };
  }

  // Persist cookies back regardless of import success.
  if (scrape.cookies) {
    try {
      await prisma.netflixConnection.update({
        where: { id: conn.id },
        data: {
          encryptedCookies: encrypt(scrape.cookies),
          cookiesUpdatedAt: new Date(),
        },
      });
    } catch (err) {
      console.warn("[netflix] could not save cookies", err);
    }
  }

  let unmapped = 0;
  for (const a of scrape.activity) {
    // Skip if we've already imported this exact (user, title, watchedAt) tuple.
    const existing = await prisma.netflixViewingSync.findUnique({
      where: {
        userId_netflixTitle_watchedAt: {
          userId,
          netflixTitle: a.title,
          watchedAt: a.watchedAt,
        },
      },
    });
    if (existing) {
      skipped += 1;
      continue;
    }

    const parsed = parseNetflixTitle(a.title);
    let mapped: Awaited<ReturnType<typeof mapToTmdb>> = null;
    if (parsed) {
      mapped = await mapToTmdb(parsed);
    }

    let mediaItemId: string | null = null;
    if (mapped) {
      try {
        const detail =
          mapped.mediaType === "tv"
            ? await tmdb.tvDetail(mapped.tmdbId)
            : await tmdb.movieDetail(mapped.tmdbId);
        const media = await cacheMediaItem(detail, mapped.mediaType);
        mediaItemId = media.id;

        if (mapped.mediaType === "tv" && mapped.seasonNumber && mapped.episodeNumber) {
          await prisma.episodeProgress.upsert({
            where: {
              userId_mediaItemId_seasonNumber_episodeNumber: {
                userId,
                mediaItemId: media.id,
                seasonNumber: mapped.seasonNumber,
                episodeNumber: mapped.episodeNumber,
              },
            },
            create: {
              userId,
              mediaItemId: media.id,
              seasonNumber: mapped.seasonNumber,
              episodeNumber: mapped.episodeNumber,
              watchedAt: a.watchedAt,
              plays: 1,
            },
            update: {
              watchedAt: a.watchedAt,
              plays: { increment: 1 },
            },
          });
        }
        // Always also create a parent WatchHistory row so it shows up on /history.
        await prisma.watchHistory.create({
          data: {
            userId,
            mediaItemId: media.id,
            watchedAt: a.watchedAt,
          },
        });
        added += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`import ${a.title}: ${msg}`);
        unmapped += 1;
      }
    } else {
      unmapped += 1;
    }

    // Always log the raw entry, even if we couldn't map it — for later retry.
    try {
      await prisma.netflixViewingSync.create({
        data: {
          userId,
          netflixTitle: a.title,
          watchedAt: a.watchedAt,
          tmdbId: mapped?.tmdbId ?? null,
          mediaType: mapped?.mediaType ?? null,
          seasonNumber: mapped?.seasonNumber ?? null,
          episodeNumber: mapped?.episodeNumber ?? null,
          mediaItemId,
        },
      });
    } catch (err) {
      // Unique constraint race — skip silently.
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes("Unique constraint")) errors.push(`log: ${msg}`);
    }
  }

  // Revalidate the user-facing pages that depend on watch history.
  try {
    revalidatePath("/history");
    revalidatePath("/stats");
    revalidatePath("/up-next");
  } catch {
    // revalidatePath only works in a Next.js request scope; fine to skip in the worker.
  }

  const status: SyncStatus = unmapped > 0 && added > 0 ? "partial" : "ok";
  const message =
    status === "partial"
      ? `Imported ${added}; ${unmapped} couldn't be mapped to TMDB.`
      : `Imported ${added} new items.`;

  await prisma.netflixConnection.update({
    where: { id: conn.id },
    data: {
      lastSyncedAt: new Date(),
      lastSyncStatus: status,
      lastSyncMessage: message,
      lastSyncItemsAdded: added,
    },
  });

  return { ok: true, status, added, skipped, errors, message };
}
