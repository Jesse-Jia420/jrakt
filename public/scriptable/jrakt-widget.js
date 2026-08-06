// jrakt iOS widget — Scriptable (https://scriptable.app).
// Renders the most recently watched title across all 6 media types
// (movie / tv / anime / manga / book / game) for the signed-in jrakt
// user. Tapping the widget deep-links into the matching detail page.
//
// ─── INSTALL ────────────────────────────────────────────────────────────
// 1. Install Apple's "Scriptable" app from the App Store (free).
// 2. In Scriptable, create a new script. Paste this entire file's
//    contents into it. (Or open the "Copy script" button on
//    /settings/widget in jrakt and paste it into a new Scriptable
//    script.)
// 3. Set the two config values below (JRAKT_URL and JRAKT_TOKEN) — see
//    /settings/widget for how to grab your token.
// 4. Add a Scriptable widget to your home screen (Long-press → "+" →
//    "Scriptable" → pick this script). Choose the small size for the
//    poster + title layout.
//
// ─── REFRESH ────────────────────────────────────────────────────────────
// iOS refreshes Scriptable widgets roughly every 5 minutes. To force a
// refresh, tap the widget, then long-press → "Refresh".
//
// ─── AUTH MODEL ─────────────────────────────────────────────────────────
// jrakt SyncTokens are bearer tokens. Treat them like passwords — don't
// share them, don't paste them into public scripts, and revoke any token
// you no longer need from /settings. (A future version of jrakt will
// add a `read`-only scope; use a separate token for the widget once
// that ships.)

// >>> CONFIGURE THESE TWO LINES <<<
// JRAKT_URL = site origin only (no /api/... path). Example:
//   "https://jraktest.jessejia.pp.ua"
const JRAKT_URL = "https://your-jrakt.example.com";
// Full SyncToken shown ONCE when you create it in Settings (starts with jkt_).
// Do NOT paste the truncated "jkt_abcd… " preview from the widget settings page.
const JRAKT_TOKEN = "jkt_REPLACE_ME";

// (Optional) visual tweaks — change to taste.
const BG_COLOR = "#0b0b0f";
const ACCENT_COLOR = "#fbbf24";
const TEXT_COLOR = Color.white();
const META_COLOR = Color.gray();

async function loadWidget() {
  if (!JRAKT_TOKEN || JRAKT_TOKEN.startsWith("jkt_REPLACE") || JRAKT_TOKEN.includes("…") || JRAKT_TOKEN.includes("...")) {
    return renderError("jrakt: paste full SyncToken (jkt_…)");
  }
  if (!JRAKT_URL || JRAKT_URL.includes("your-jrakt")) {
    return renderError("jrakt: set JRAKT_URL to your site origin");
  }

  // Origin only — strip trailing slash and accidental /api/... suffixes.
  let origin = String(JRAKT_URL).trim().replace(/\/$/, "");
  origin = origin.replace(/\/api(\/.*)?$/i, "");
  if (!/^https?:\/\//i.test(origin)) {
    return renderError("jrakt: JRAKT_URL must start with https://");
  }

  const url = `${origin}/api/widget/latest?token=${encodeURIComponent(JRAKT_TOKEN.trim())}`;
  let data;
  try {
    const req = new Request(url);
    req.method = "GET";
    req.headers = {
      Accept: "application/json",
      Authorization: `Bearer ${JRAKT_TOKEN.trim()}`,
    };
    // Prefer loadString + JSON.parse so we can surface HTML / CF challenge
    // bodies instead of the opaque "data isn't in the correct format".
    const raw = await req.loadString();
    const code = req.response && req.response.statusCode;
    if (code && code >= 400) {
      let errMsg = `HTTP ${code}`;
      try {
        const errJson = JSON.parse(raw);
        if (errJson && errJson.error) errMsg = String(errJson.error);
      } catch {
        errMsg = `HTTP ${code}: ${String(raw).replace(/\s+/g, " ").slice(0, 40)}`;
      }
      return renderError(`jrakt: ${errMsg}`);
    }
    try {
      data = JSON.parse(raw);
    } catch {
      const snip = String(raw || "").replace(/\s+/g, " ").slice(0, 48);
      return renderError(`jrakt: not JSON (${snip || "empty body"})`);
    }
  } catch (e) {
    return renderError(`jrakt: network (${String(e).slice(0, 50)})`);
  }

  if (data && data.error) {
    return renderError(`jrakt: ${String(data.error)}`);
  }

  if (!data || !data.title) {
    return renderError("jrakt: nothing watched yet");
  }

  const w = new ListWidget();
  w.backgroundColor = new Color(BG_COLOR);
  w.setPadding(12, 12, 12, 12);
  w.url = `${origin}${data.link ?? "/"}`;

  const stack = w.addStack();
  stack.layoutHorizontally();
  stack.spacing = 10;

  // Poster (left).
  const imgStack = stack.addStack();
  imgStack.layoutVertically();
  if (data.posterUrl) {
    try {
      const img = await new Request(data.posterUrl).loadImage();
      const poster = imgStack.addImage(img);
      poster.imageSize = new Size(60, 90);
      poster.cornerRadius = 6;
    } catch {
      // Skip the poster if the network fetch fails — the text block
      // still renders.
      imgStack.addSpacer(90);
    }
  } else {
    imgStack.addSpacer(90);
  }

  // Title + metadata (right).
  const textStack = stack.addStack();
  textStack.layoutVertically();
  textStack.addSpacer(4);

  const kindLabel = (data.kind || "").toUpperCase();
  const meta = textStack.addText(`${kindLabel}${data.year ? ` · ${data.year}` : ""}`);
  meta.font = Font.systemFont(10);
  meta.textColor = META_COLOR;

  const title = textStack.addText(data.title);
  title.font = Font.boldSystemFont(14);
  title.textColor = TEXT_COLOR;
  title.lineLimit = 3;

  if (data.score && Number(data.score) > 0) {
    const score = textStack.addText(`★ ${data.score}/10`);
    score.font = Font.systemFont(11);
    score.textColor = new Color(ACCENT_COLOR);
  }

  if (data.watchedAt) {
    const ago = relativeTime(data.watchedAt);
    if (ago) {
      const ts = textStack.addText(ago);
      ts.font = Font.systemFont(10);
      ts.textColor = META_COLOR;
    }
  }

  textStack.addSpacer();
  return w;
}

function renderError(msg) {
  const w = new ListWidget();
  w.backgroundColor = new Color(BG_COLOR);
  w.setPadding(12, 12, 12, 12);
  const t = w.addText(msg);
  t.font = Font.systemFont(12);
  t.textColor = META_COLOR;
  t.minimumScaleFactor = 0.7;
  t.lineLimit = 5;
  return w;
}

// "2 hours ago" / "3 days ago" / "just now" — Scriptable doesn't ship a
// date-fns equivalent, so we approximate.
function relativeTime(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

const widget = await loadWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
