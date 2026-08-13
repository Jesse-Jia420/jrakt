/**
 * Maintain a local index of Movie/Series items present in a user's Jellyfin
 * library. Fed by:
 *   - ItemAdded / ItemDeleted webhook notifications
 *   - pull-sync library scans (`refreshLibraryIndexForConnection`)
 *
 * Anticipated (and similar surfaces) read this index first so poster badges
 * do not require a live Jellyfin lookup per row.
 */

import { prisma } from "@/lib/db";
import {
  findJellyfinItemByTmdb,
  getItemById,
  getSystemInfo,
  jellyfinTypeToMediaType,
  listLibraryItemsWithTmdb,
  tmdbIdFromItem,
  type JellyfinBaseItem,
} from "./client";

export type LibraryKind = "movie" | "tv";

function kindFromJellyfinType(type: string | undefined): LibraryKind | null {
  const mapped = jellyfinTypeToMediaType(type);
  if (mapped === "movie" || mapped === "tv") return mapped;
  return null;
}

/** Extract a TMDB id from common Jellyfin webhook payload shapes. */
export function tmdbIdFromWebhookBody(body: Record<string, unknown>): number | null {
  const providerIds = body.ProviderIds as { Tmdb?: string | number } | undefined;
  const candidates = [
    body.Provider_tmdb,
    body.Provider_Tmdb,
    body.Tmdb,
    body.tmdbId,
    providerIds?.Tmdb,
    (body.Item as { ProviderIds?: { Tmdb?: string | number } } | undefined)?.ProviderIds
      ?.Tmdb,
  ];
  for (const raw of candidates) {
    if (raw == null || raw === "") continue;
    const n = typeof raw === "number" ? raw : parseInt(String(raw), 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

export function itemIdFromWebhookBody(body: Record<string, unknown>): string | null {
  const raw =
    body.ItemId ??
    body.Id ??
    (body.Item as { Id?: string } | undefined)?.Id ??
    null;
  if (raw == null) return null;
  const s = String(raw).trim();
  return s || null;
}

export function itemTypeFromWebhookBody(body: Record<string, unknown>): string | null {
  const raw =
    body.ItemType ??
    body.Type ??
    (body.Item as { Type?: string } | undefined)?.Type ??
    null;
  if (raw == null) return null;
  const s = String(raw).trim();
  return s || null;
}

export async function upsertLibraryItem(opts: {
  userId: string;
  connectionId: string;
  jellyfinItemId: string;
  tmdbId: number;
  kind: LibraryKind;
  title?: string | null;
}): Promise<void> {
  if (!opts.tmdbId || opts.tmdbId <= 0 || !opts.jellyfinItemId) return;
  await prisma.jellyfinLibraryItem.upsert({
    where: {
      connectionId_jellyfinItemId: {
        connectionId: opts.connectionId,
        jellyfinItemId: opts.jellyfinItemId,
      },
    },
    create: {
      userId: opts.userId,
      connectionId: opts.connectionId,
      jellyfinItemId: opts.jellyfinItemId,
      tmdbId: opts.tmdbId,
      kind: opts.kind,
      title: opts.title ?? null,
    },
    update: {
      tmdbId: opts.tmdbId,
      kind: opts.kind,
      title: opts.title ?? null,
    },
  });
}

export async function removeLibraryItem(opts: {
  connectionId: string;
  jellyfinItemId: string;
}): Promise<number> {
  if (!opts.jellyfinItemId) return 0;
  const res = await prisma.jellyfinLibraryItem.deleteMany({
    where: {
      connectionId: opts.connectionId,
      jellyfinItemId: opts.jellyfinItemId,
    },
  });
  return res.count;
}

/**
 * Resolve a webhook ItemAdded payload into a Movie/Series index row.
 * Episodes are lifted to their Series parent when possible.
 */
export async function indexFromWebhookItemAdded(opts: {
  userId: string;
  connectionId: string;
  serverUrl: string;
  apiKey: string;
  body: Record<string, unknown>;
}): Promise<{ indexed: boolean; reason?: string }> {
  const itemId = itemIdFromWebhookBody(opts.body);
  if (!itemId) return { indexed: false, reason: "missing_item_id" };

  let itemType = itemTypeFromWebhookBody(opts.body);
  let tmdbId = tmdbIdFromWebhookBody(opts.body);
  let title =
    typeof opts.body.Name === "string"
      ? opts.body.Name
      : typeof (opts.body.Item as { Name?: string } | undefined)?.Name === "string"
        ? (opts.body.Item as { Name: string }).Name
        : null;
  let jellyfinItemId = itemId;

  // Episodes: index the Series, not the episode TMDB id.
  if (itemType?.toLowerCase() === "episode") {
    const seriesIdRaw =
      opts.body.SeriesId ??
      (opts.body.Item as { SeriesId?: string } | undefined)?.SeriesId ??
      null;
    const seriesId = seriesIdRaw ? String(seriesIdRaw) : null;
    if (!seriesId) {
      return { indexed: false, reason: "episode_without_series" };
    }
    const series = await getItemById(opts.serverUrl, opts.apiKey, seriesId);
    if (!series?.Id) {
      return { indexed: false, reason: "series_not_found" };
    }
    jellyfinItemId = series.Id;
    itemType = "Series";
    tmdbId = tmdbIdFromItem(series);
    title = series.Name ?? title;
  } else if (!tmdbId || !kindFromJellyfinType(itemType ?? undefined)) {
    // Webhook payloads often omit ProviderIds — fetch the item.
    const full = await getItemById(opts.serverUrl, opts.apiKey, itemId);
    if (!full?.Id) return { indexed: false, reason: "item_not_found" };
    jellyfinItemId = full.Id;
    itemType = full.Type ?? itemType;
    tmdbId = tmdbIdFromItem(full) ?? tmdbId;
    title = full.Name ?? title;
  }

  const kind = kindFromJellyfinType(itemType ?? undefined);
  if (!kind) return { indexed: false, reason: "unsupported_type" };
  if (!tmdbId) return { indexed: false, reason: "missing_tmdb" };

  await upsertLibraryItem({
    userId: opts.userId,
    connectionId: opts.connectionId,
    jellyfinItemId,
    tmdbId,
    kind,
    title,
  });
  return { indexed: true };
}

export async function indexFromWebhookItemDeleted(opts: {
  connectionId: string;
  body: Record<string, unknown>;
}): Promise<{ removed: number }> {
  const itemId = itemIdFromWebhookBody(opts.body);
  if (!itemId) return { removed: 0 };
  const removed = await removeLibraryItem({
    connectionId: opts.connectionId,
    jellyfinItemId: itemId,
  });
  return { removed };
}

function upsertFromBaseItem(opts: {
  userId: string;
  connectionId: string;
  item: JellyfinBaseItem;
}): Promise<void> | null {
  const tmdbId = tmdbIdFromItem(opts.item);
  const kind = kindFromJellyfinType(opts.item.Type);
  if (!opts.item.Id || !tmdbId || !kind) return null;
  return upsertLibraryItem({
    userId: opts.userId,
    connectionId: opts.connectionId,
    jellyfinItemId: opts.item.Id,
    tmdbId,
    kind,
    title: opts.item.Name,
  });
}

/**
 * Scan recent Movies + Series for a Jellyfin user and upsert into the index.
 * Does not prune missing rows (webhook ItemDeleted handles removals; a full
 * reconcile would need a complete library walk).
 */
export async function refreshLibraryIndexForConnection(opts: {
  userId: string;
  connectionId: string;
  serverUrl: string;
  apiKey: string;
  jellyfinUserId: string;
  limitPerType?: number;
}): Promise<{ upserted: number; errors: string[] }> {
  const limit = opts.limitPerType ?? 200;
  const errors: string[] = [];
  let upserted = 0;

  for (const itemType of ["Movie", "Series"] as const) {
    try {
      const items = await listLibraryItemsWithTmdb(
        opts.serverUrl,
        opts.apiKey,
        opts.jellyfinUserId,
        itemType,
        limit
      );
      for (const item of items) {
        const p = upsertFromBaseItem({
          userId: opts.userId,
          connectionId: opts.connectionId,
          item,
        });
        if (!p) continue;
        await p;
        upserted += 1;
      }
    } catch (err) {
      errors.push(
        `libraryIndex.${itemType}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return { upserted, errors };
}

/** Prefer matching serverUrl; otherwise first enabled connection for the user. */
export async function resolveJellyfinConnectionForWebhook(opts: {
  userId: string;
  serverUrlHint?: string | null;
}): Promise<{
  id: string;
  serverUrl: string;
  apiKey: string;
} | null> {
  const conns = await prisma.jellyfinConnection.findMany({
    where: { userId: opts.userId, enabled: true },
    select: { id: true, serverUrl: true, apiKey: true },
    orderBy: { updatedAt: "desc" },
  });
  if (conns.length === 0) return null;
  const hint = (opts.serverUrlHint ?? "").trim().replace(/\/+$/, "").toLowerCase();
  if (hint) {
    const match = conns.find(
      (c) => c.serverUrl.trim().replace(/\/+$/, "").toLowerCase() === hint
    );
    if (match) return match;
  }
  return conns[0] ?? null;
}

/**
 * Resolve a deep-linkable Jellyfin/Emby library hit for a TMDB movie/show.
 * Prefers the local `JellyfinLibraryItem` index (reliable on Emby, where
 * `AnyProviderIdEquals` is noisy). Falls back to a live API search across
 * every enabled connection.
 */
export async function resolveJellyfinWatchTarget(
  userId: string,
  tmdbId: number,
  kind: LibraryKind
): Promise<{
  configured: boolean;
  hit: {
    id: string;
    name: string;
    serverUrl: string;
    serverId: string | null;
    productName: string | null;
    /** Opens the item in the Jellyfin/Emby web UI (play is one click away). */
    detailsUrl: string;
    /**
     * Best-effort "start playback" deep link. Jellyfin web has no stable
     * autoplay route; we point at the item page with serverId so the Play
     * button is immediately available. Emby uses the item route.
     */
    playUrl: string;
  } | null;
}> {
  if (!tmdbId || tmdbId <= 0) {
    return { configured: false, hit: null };
  }

  const conns = await prisma.jellyfinConnection.findMany({
    where: { userId, enabled: true },
    select: { id: true, serverUrl: true, apiKey: true },
    orderBy: { updatedAt: "desc" },
  });
  if (conns.length === 0) return { configured: false, hit: null };

  async function enrich(
    serverUrl: string,
    apiKey: string,
    item: { id: string; name: string }
  ) {
    let serverId: string | null = null;
    let productName: string | null = null;
    try {
      const info = await getSystemInfo(serverUrl, apiKey);
      serverId = info.Id ?? null;
      productName = info.ProductName ?? null;
    } catch {
      /* fail-soft — deep link still works without serverId on single-server */
    }
    const urls = buildJellyfinItemDeepLinks({
      serverUrl,
      itemId: item.id,
      serverId,
      productName,
    });
    return {
      id: item.id,
      name: item.name,
      serverUrl,
      serverId,
      productName,
      detailsUrl: urls.detailsUrl,
      playUrl: urls.playUrl,
    };
  }

  const indexed = await prisma.jellyfinLibraryItem.findFirst({
    where: { userId, tmdbId, kind },
    select: {
      jellyfinItemId: true,
      title: true,
      connection: {
        select: { id: true, serverUrl: true, apiKey: true, enabled: true },
      },
    },
  });
  if (indexed?.connection?.enabled && indexed.jellyfinItemId) {
    return {
      configured: true,
      hit: await enrich(indexed.connection.serverUrl, indexed.connection.apiKey, {
        id: indexed.jellyfinItemId,
        name: indexed.title ?? "",
      }),
    };
  }

  for (const c of conns) {
    const live = await findJellyfinItemByTmdb(c.serverUrl, c.apiKey, tmdbId, kind);
    if (!live) continue;
    await upsertLibraryItem({
      userId,
      connectionId: c.id,
      jellyfinItemId: live.id,
      tmdbId,
      kind,
      title: live.name,
    }).catch(() => {
      /* ignore */
    });
    return {
      configured: true,
      hit: await enrich(c.serverUrl, c.apiKey, live),
    };
  }

  return { configured: true, hit: null };
}

/**
 * Build Jellyfin / Emby web deep links for an item.
 *
 * True one-click autoplay is not supported by Jellyfin web; the closest
 * stable entry is the item details page (Play is the primary action there).
 * Emby uses `#!/item`, Jellyfin uses `#!/details`.
 */
export function buildJellyfinItemDeepLinks(opts: {
  serverUrl: string;
  itemId: string;
  serverId?: string | null;
  productName?: string | null;
}): { detailsUrl: string; playUrl: string } {
  const base = opts.serverUrl.replace(/\/+$/, "");
  const params = new URLSearchParams({ id: opts.itemId });
  if (opts.serverId) params.set("serverId", opts.serverId);
  const qs = params.toString();
  const isEmby = /emby/i.test(opts.productName ?? "");
  const detailsHash = isEmby ? `!/item?${qs}` : `!/details?${qs}`;
  const detailsUrl = `${base}/web/index.html#${detailsHash}`;
  // Same destination: web clients do not expose a reliable autoplay hash.
  // Keeping playUrl distinct lets the UI label it "播放" while details stays available.
  const playUrl = detailsUrl;
  return { detailsUrl, playUrl };
}
