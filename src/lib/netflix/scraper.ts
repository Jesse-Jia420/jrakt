/**
 * Headless scraper for Netflix's "Viewing Activity" page.
 *
 * IMPORTANT:
 * - Self-hosted only. Netflix's anti-bot heuristics will ban a CI runner.
 * - The `playwright` package is a devDependency (only the @playwright/test
 *   test runner was previously installed). Self-hosters must run
 *   `npm install --include=dev` (or remove playwright from devDeps) and
 *   `npx playwright install chromium` before this worker can launch a browser.
 * - The runtime imports `playwright` lazily so Next.js server builds don't fail
 *   when Playwright isn't installed (e.g. on Vercel). If the package is missing
 *   at runtime, every call returns ok=false with a clear error.
 *
 * Flow:
 *   1. Launch chromium (headless, anti-detection args, no-sandbox for Docker).
 *   2. If existing cookies are present, apply them and try /viewingactivity directly.
 *   3. Otherwise navigate to /login, fill email + password, submit, wait for browse.
 *   4. Visit /viewingactivity, scroll to load more rows.
 *   5. Parse each row for (title, date).
 *   6. Return activity + serialized cookies for the next run.
 */

export interface NetflixActivity {
  title: string;
  watchedAt: Date;
}

export interface ScrapeResult {
  ok: boolean;
  activity: NetflixActivity[];
  cookies?: string;
  error?: string;
  errorKind?: "auth_failed" | "scrape_failed" | "ratelimited";
}

export interface ScrapeOptions {
  email: string;
  password: string;
  profileName: string;
  existingCookies?: string;
}

const SCRAPE_TIMEOUT_MS = 5 * 60 * 1000;
const NAV_TIMEOUT_MS = 30 * 1000;
const VIEWING_ACTIVITY_URL = "https://www.netflix.com/viewingactivity";
const LOGIN_URL = "https://www.netflix.com/login";
const BROWNE_URL_FRAGMENT = "/browse";
const MAX_SCROLL_ATTEMPTS = 6;
const SCROLL_WAIT_MS = 1500;
const DATE_WINDOW_DAYS = 90;
const FAILURE_STRINGS = [
  "please update your password",
  "verify your email",
  "unrecognized device",
  "we don't recognize this device",
  "please complete an extra step",
  "sign in to update your password",
];

async function getPlaywright(): Promise<{
  chromium: typeof import("playwright").chromium;
} | null> {
  try {
    // Module-scope lazy import — keeps Next.js builds green when Playwright
    // is absent (Vercel deploy path).
    const mod = await import("playwright");
    return { chromium: mod.chromium };
  } catch (err) {
    console.error(
      "[netflix] playwright is not installed. Run `npm install --include=dev && npx playwright install chromium`."
    );
    return null;
  }
}

function isFailurePageText(text: string): boolean {
  const lower = text.toLowerCase();
  return FAILURE_STRINGS.some((s) => lower.includes(s));
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local[0] ?? "*"}***@${domain}`;
}

export async function scrapeNetflixActivity(opts: ScrapeOptions): Promise<ScrapeResult> {
  const pw = await getPlaywright();
  if (!pw) {
    return { ok: false, activity: [], error: "playwright_not_installed" };
  }

  const browser = await pw.chromium.launch({
    headless: true,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
    ],
  });

  let context;
  try {
    context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 900 },
      locale: "en-US",
    });
    context.setDefaultTimeout(NAV_TIMEOUT_MS);
    context.setDefaultNavigationTimeout(NAV_TIMEOUT_MS);

    const page = await context.newPage();
    page.setDefaultTimeout(NAV_TIMEOUT_MS);

    // Apply existing cookies if provided.
    if (opts.existingCookies) {
      try {
        const parsed = JSON.parse(opts.existingCookies) as Array<{
          name: string;
          value: string;
          domain: string;
          path: string;
          expires?: number;
          httpOnly?: boolean;
          secure?: boolean;
          sameSite?: "Strict" | "Lax" | "None";
        }>;
        await context.addCookies(
          parsed.map((c) => ({
            name: c.name,
            value: c.value,
            domain: c.domain,
            path: c.path,
            expires: c.expires,
            httpOnly: c.httpOnly,
            secure: c.secure,
            sameSite: c.sameSite,
          }))
        );
      } catch (err) {
        console.warn("[netflix] could not apply existing cookies, will re-login", err);
      }
    }

    // Try the viewing activity page first (with cookies if available).
    let authed = false;
    try {
      const resp = await page.goto(VIEWING_ACTIVITY_URL, {
        waitUntil: "domcontentloaded",
        timeout: NAV_TIMEOUT_MS,
      });
      await page.waitForTimeout(2000);
      if (page.url().includes("viewingactivity") || page.url().includes(BROWNE_URL_FRAGMENT)) {
        const body = await page.content();
        if (!isFailurePageText(body) && !page.url().toLowerCase().includes("login")) {
          authed = true;
        }
      }
      // Some 200s redirect via JS; tolerate either way.
      void resp;
    } catch {
      // Fall through to login
    }

    if (!authed) {
      // Fresh login.
      await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
      await page.waitForTimeout(2000);

      // Netflix's input names are stable: 'userLoginId' and 'password'.
      await page.fill('input[name="userLoginId"]', opts.email);
      await page.waitForTimeout(500);
      await page.fill('input[name="password"]', opts.password);
      await page.waitForTimeout(500);

      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }).catch(() => null),
        page.click('button[type="submit"]'),
      ]);
      await page.waitForTimeout(3000);

      // Profile gate: if Netflix shows the profile picker, click the profile.
      const profileMatch = opts.profileName.toLowerCase();
      try {
        const profileLinks = await page.$$('a, [role="link"], [data-profile-guid]');
        for (const link of profileLinks) {
          const txt = (await link.textContent())?.toLowerCase() ?? "";
          if (txt && profileMatch && txt.includes(profileMatch)) {
            await link.click().catch(() => null);
            await page.waitForTimeout(2000);
            break;
          }
        }
      } catch {
        // ignore
      }

      const url = page.url();
      if (url.toLowerCase().includes("login") || url.toLowerCase().includes("help")) {
        const text = (await page.content()).toLowerCase();
        if (isFailurePageText(text)) {
          return {
            ok: false,
            activity: [],
            error: "auth_failed",
            errorKind: "auth_failed",
          };
        }
      }

      // Navigate to viewing activity.
      try {
        await page.goto(VIEWING_ACTIVITY_URL, {
          waitUntil: "domcontentloaded",
          timeout: NAV_TIMEOUT_MS,
        });
      } catch (err) {
        return {
          ok: false,
          activity: [],
          error: "scrape_failed",
          errorKind: "scrape_failed",
        };
      }
    }

    await page.waitForTimeout(2500);

    // Scroll to bottom to lazy-load more rows.
    let lastCount = -1;
    for (let i = 0; i < MAX_SCROLL_ATTEMPTS; i++) {
      const rows = await page.$$('[data-testid="row"], li, [class*="row"], [class*="Row"]');
      if (rows.length === lastCount) break;
      lastCount = rows.length;
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(SCROLL_WAIT_MS);
    }

    // Parse rows. Netflix's actual selectors change frequently; we collect
    // any anchor or list item text and try to interpret "title + date".
    const html = await page.content();
    const activity = parseActivityFromHtml(html);

    // Filter to last N days.
    const cutoff = new Date(Date.now() - DATE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const filtered = activity.filter((a) => a.watchedAt >= cutoff);

    const cookies = await context.cookies();
    return {
      ok: true,
      activity: filtered,
      cookies: JSON.stringify(cookies),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[netflix] scrape failed for ${maskEmail(opts.email)}:`, msg);
    return {
      ok: false,
      activity: [],
      error: msg,
      errorKind: msg.toLowerCase().includes("429") ? "ratelimited" : "scrape_failed",
    };
  } finally {
    try {
      await context?.close();
    } catch {
      // ignore
    }
    try {
      await browser.close();
    } catch {
      // ignore
    }
  }
}

// --- HTML parsing helpers ----------------------------------------------------

/**
 * Pull (title, date) pairs out of Netflix's viewing activity HTML.
 * The DOM is unstable; we use a heuristic: grab visible text from each
 * list-item-shaped container and split on a date-like substring.
 */
function parseActivityFromHtml(html: string): NetflixActivity[] {
  const out: NetflixActivity[] = [];
  // Strip scripts/styles.
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
  // Extract a few common row-shaped blocks.
  const rowRegex = /<li[\s\S]*?<\/li>|<tr[\s\S]*?<\/tr>|<div[^>]*row[^>]*>[\s\S]*?<\/div>/gi;
  const rows = cleaned.match(rowRegex) ?? [];

  for (const row of rows) {
    const text = stripTags(row).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const parsed = parseActivityRow(text);
    if (parsed) out.push(parsed);
  }
  return dedupeActivity(out);
}

function parseActivityRow(text: string): NetflixActivity | null {
  // Look for a date substring at the end or beginning.
  const date = extractDate(text);
  if (!date) return null;
  // Title is whatever is left after stripping the date.
  const title = text.replace(date.raw, "").replace(/[:·•\-\s]+$/, "").trim();
  if (!title || title.length < 2) return null;
  return { title, watchedAt: date.value };
}

const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

function extractDate(text: string): { raw: string; value: Date } | null {
  // "August 5, 2026" or "Aug 5 2026" or "5 Aug 2026"
  const m1 = text.match(
    /\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\b/
  );
  if (m1) {
    const d = parseLooseDate(m1[1], m1[2], m1[3]);
    if (d) return { raw: m1[0], value: d };
  }
  const m2 = text.match(
    /\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/
  );
  if (m2) {
    const d = parseLooseDate(m2[2], m2[1], m2[3]);
    if (d) return { raw: m2[0], value: d };
  }
  // ISO yyyy-mm-dd
  const m3 = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m3) {
    const d = new Date(`${m3[1]}-${m3[2]}-${m3[3]}T00:00:00Z`);
    if (!isNaN(d.getTime())) return { raw: m3[0], value: d };
  }
  return null;
}

function parseLooseDate(day: string, month: string, year: string): Date | null {
  const d = Number(day);
  const y = Number(year);
  if (!Number.isFinite(d) || !Number.isFinite(y)) return null;
  const monIdx = MONTHS.findIndex((m) => month.toLowerCase().startsWith(m));
  if (monIdx < 0) return null;
  const dt = new Date(Date.UTC(y, monIdx, d));
  return isNaN(dt.getTime()) ? null : dt;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ");
}

function dedupeActivity(items: NetflixActivity[]): NetflixActivity[] {
  const seen = new Set<string>();
  const out: NetflixActivity[] = [];
  for (const a of items) {
    const key = `${a.title}@${a.watchedAt.toISOString()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}

export const _test = { parseActivityRow, extractDate, parseLooseDate };
