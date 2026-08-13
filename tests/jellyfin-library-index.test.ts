/**
 * Pure helpers for Jellyfin ItemAdded / ItemDeleted webhook payloads.
 */
import { describe, it, expect } from "vitest";
import {
  itemIdFromWebhookBody,
  itemTypeFromWebhookBody,
  tmdbIdFromWebhookBody,
} from "@/lib/jellyfin/library-index";

describe("tmdbIdFromWebhookBody", () => {
  it("reads Provider_tmdb", () => {
    expect(tmdbIdFromWebhookBody({ Provider_tmdb: "550" })).toBe(550);
  });

  it("reads ProviderIds.Tmdb", () => {
    expect(tmdbIdFromWebhookBody({ ProviderIds: { Tmdb: 1399 } })).toBe(1399);
  });

  it("reads nested Item.ProviderIds", () => {
    expect(
      tmdbIdFromWebhookBody({
        Item: { ProviderIds: { Tmdb: "1396" } },
      })
    ).toBe(1396);
  });

  it("returns null when missing", () => {
    expect(tmdbIdFromWebhookBody({})).toBeNull();
    expect(tmdbIdFromWebhookBody({ Provider_tmdb: "abc" })).toBeNull();
  });
});

describe("itemIdFromWebhookBody / itemTypeFromWebhookBody", () => {
  it("reads top-level ItemId + ItemType", () => {
    expect(itemIdFromWebhookBody({ ItemId: "abc-guid" })).toBe("abc-guid");
    expect(itemTypeFromWebhookBody({ ItemType: "Movie" })).toBe("Movie");
  });

  it("reads nested Item", () => {
    expect(
      itemIdFromWebhookBody({ Item: { Id: "nested-id", Type: "Series" } })
    ).toBe("nested-id");
    expect(
      itemTypeFromWebhookBody({ Item: { Id: "nested-id", Type: "Series" } })
    ).toBe("Series");
  });
});
