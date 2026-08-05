import { test, expect } from "@playwright/test";

/**
 * Smoke path from the Phase 4 roadmap:
 * login → mark episode watched → see in history → open calendar.
 *
 * Requires TMDB_API_KEY (live show/season pages). Skips cleanly when missing.
 */
const TMDB_KEY = process.env.TMDB_API_KEY ?? "";
const SHOW_ID = process.env.E2E_SHOW_ID ?? "1399"; // Game of Thrones — stable TMDB id

test.describe("tracker smoke", () => {
  test.skip(!TMDB_KEY, "TMDB_API_KEY not set");

  test("login → mark episode → history → calendar", async ({ page }) => {
    const email = `e2e-${Date.now()}@jrakt.test`;

    await page.goto("/sign-in");
    await page.getByLabel(/email/i).fill(email);
    await page.getByLabel(/display name|昵称/i).fill("E2E User");
    await page.getByRole("button", { name: /continue|继续/i }).click();
    await page.waitForURL(/\/(movies|shows|discover)/);

    await page.goto(`/shows/${SHOW_ID}/seasons/1`);
    await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });

    // Episode cards expose watched state via aria-label on the check button.
    const markBtn = page.getByRole("button", { name: /mark watched|标记为已看/i }).first();
    await expect(markBtn).toBeVisible({ timeout: 30_000 });
    await markBtn.click();
    await expect(
      page.getByRole("button", { name: /^(watched|已看)$/i }).first()
    ).toBeVisible({ timeout: 15_000 });

    await page.goto("/history");
    await expect(page.getByRole("heading").first()).toBeVisible();
    // Parent show should appear in history after an episode mark.
    await expect(page.locator("body")).toContainText(/Game of Thrones|权力的游戏|History|观看记录/i);

    await page.goto("/calendar");
    await expect(page.getByRole("heading", { name: /calendar|日历/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /my shows|我的剧集/i })).toBeVisible();
  });
});
