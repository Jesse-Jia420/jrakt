// jrakt iOS widget — Scriptable (https://scriptable.app).
// Renders the most recently watched title across all 6 media types
// (movie / tv / anime / manga / book / game) for the signed-in jrakt
// user. Tapping the widget deep-links into the matching detail page.
//
// Layouts (config.widgetFamily):
//   small  — square: full-bleed poster + bottom fade + title (recommended)
//   medium — poster left, title / meta / score / time right
//   large  — large poster + roomier type + meta
//
// ─── INSTALL ────────────────────────────────────────────────────────────
// 1. Install Apple's "Scriptable" app from the App Store (free).
// 2. In Scriptable, create a new script. Paste this entire file
//    (or use "Copy script" on /settings/widget — URL is prefilled).
// 3. Set JRAKT_TOKEN to your full SyncToken (jkt_…).
// 4. Home screen → "+" → Scriptable → Small.
//
// ─── REFRESH ────────────────────────────────────────────────────────────
// iOS refreshes ~every 5 min. Force: tap widget → long-press → Refresh.

// >>> CONFIGURE THESE TWO LINES <<<
// JRAKT_URL = site origin only (no /api/... path). Example:
//   "https://jraktest.jessejia.pp.ua"
const JRAKT_URL = "https://your-jrakt.example.com";
// Full SyncToken shown ONCE when you create it in Settings (starts with jkt_).
// Do NOT paste the truncated "jkt_abcd…" preview from the widget settings page.
const JRAKT_TOKEN = "jkt_REPLACE_ME";

const BG_COLOR = "#0b0b0f";
const ACCENT_COLOR = "#fbbf24";
const TEXT_COLOR = Color.white();
const META_COLOR = new Color("#a1a1aa");

async function loadWidget() {
  if (!JRAKT_TOKEN || JRAKT_TOKEN.startsWith("jkt_REPLACE") || JRAKT_TOKEN.includes("…") || JRAKT_TOKEN.includes("...")) {
    return renderError("jrakt: paste full SyncToken (jkt_…)");
  }
  if (!JRAKT_URL || JRAKT_URL.includes("your-jrakt")) {
    return renderError("jrakt: set JRAKT_URL to your site origin");
  }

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

  const poster = await fetchPoster(data.posterUrl);
  const family = config.widgetFamily || "small";
  const deepLink = `${origin}${data.link ?? "/"}`;

  if (family === "medium") return renderMedium(data, poster, deepLink);
  if (family === "large" || family === "extraLarge") return renderLarge(data, poster, deepLink);
  return renderSmall(data, poster, deepLink);
}

// ─── SMALL (square) ─────────────────────────────────────────────────────
// Full-bleed poster card: image covers the square, bottom third fades to
// black so kind / title / score stay readable without a side column.
async function renderSmall(data, poster, deepLink) {
  const w = new ListWidget();
  w.setPadding(0, 0, 0, 0);
  w.url = deepLink;
  w.backgroundColor = new Color(BG_COLOR);
  w.backgroundImage = composePosterCard(poster, 600, 600);

  w.addSpacer();

  const pad = w.addStack();
  pad.layoutVertically();
  pad.setPadding(0, 11, 11, 11);
  pad.spacing = 2;

  const kindYear = metaLine(data);
  if (kindYear) {
    const meta = pad.addText(kindYear);
    meta.font = Font.mediumSystemFont(9);
    meta.textColor = new Color("#d4d4d8");
    meta.shadowColor = new Color("#000000", 0.7);
    meta.shadowRadius = 2;
    meta.shadowOffset = new Point(0, 1);
    meta.lineLimit = 1;
  }

  const title = pad.addText(data.title);
  title.font = Font.boldSystemFont(13);
  title.textColor = TEXT_COLOR;
  title.shadowColor = new Color("#000000", 0.8);
  title.shadowRadius = 3;
  title.shadowOffset = new Point(0, 1);
  title.lineLimit = 2;
  title.minimumScaleFactor = 0.85;

  const foot = footerBits(data);
  if (foot) {
    const f = pad.addText(foot);
    f.font = Font.mediumSystemFont(9);
    f.textColor = new Color(ACCENT_COLOR);
    f.shadowColor = new Color("#000000", 0.7);
    f.shadowRadius = 2;
    f.shadowOffset = new Point(0, 1);
    f.lineLimit = 1;
  }

  return w;
}

// ─── MEDIUM ─────────────────────────────────────────────────────────────
async function renderMedium(data, poster, deepLink) {
  const w = new ListWidget();
  w.backgroundColor = new Color(BG_COLOR);
  w.setPadding(12, 12, 12, 14);
  w.url = deepLink;

  const row = w.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 12;

  addPosterThumb(row, poster, 72, 108);

  const text = row.addStack();
  text.layoutVertically();
  text.spacing = 3;

  const kindYear = metaLine(data);
  if (kindYear) {
    const meta = text.addText(kindYear);
    meta.font = Font.mediumSystemFont(11);
    meta.textColor = META_COLOR;
    meta.lineLimit = 1;
  }

  const title = text.addText(data.title);
  title.font = Font.boldSystemFont(17);
  title.textColor = TEXT_COLOR;
  title.lineLimit = 2;
  title.minimumScaleFactor = 0.8;

  text.addSpacer(4);

  if (data.score && Number(data.score) > 0) {
    const score = text.addText(`★ ${data.score}/10`);
    score.font = Font.mediumSystemFont(12);
    score.textColor = new Color(ACCENT_COLOR);
  }

  const ago = data.watchedAt ? relativeTime(data.watchedAt) : null;
  if (ago) {
    const ts = text.addText(ago);
    ts.font = Font.systemFont(11);
    ts.textColor = META_COLOR;
  }

  text.addSpacer();
  return w;
}

// ─── LARGE ──────────────────────────────────────────────────────────────
async function renderLarge(data, poster, deepLink) {
  const w = new ListWidget();
  w.backgroundColor = new Color(BG_COLOR);
  w.setPadding(16, 16, 16, 16);
  w.url = deepLink;

  const row = w.addStack();
  row.layoutHorizontally();
  row.topAlignContent();
  row.spacing = 16;

  addPosterThumb(row, poster, 110, 165);

  const text = row.addStack();
  text.layoutVertically();
  text.spacing = 4;

  const brand = text.addText("jrakt");
  brand.font = Font.mediumSystemFont(10);
  brand.textColor = META_COLOR;
  brand.textOpacity = 0.7;

  const kindYear = metaLine(data);
  if (kindYear) {
    const meta = text.addText(kindYear);
    meta.font = Font.mediumSystemFont(12);
    meta.textColor = META_COLOR;
    meta.lineLimit = 1;
  }

  const title = text.addText(data.title);
  title.font = Font.boldSystemFont(22);
  title.textColor = TEXT_COLOR;
  title.lineLimit = 3;
  title.minimumScaleFactor = 0.75;

  text.addSpacer(8);

  if (data.score && Number(data.score) > 0) {
    const score = text.addText(`★ ${data.score}/10`);
    score.font = Font.mediumSystemFont(14);
    score.textColor = new Color(ACCENT_COLOR);
  }

  const ago = data.watchedAt ? relativeTime(data.watchedAt) : null;
  if (ago) {
    const ts = text.addText(`Last watched · ${ago}`);
    ts.font = Font.systemFont(12);
    ts.textColor = META_COLOR;
  }

  text.addSpacer();
  return w;
}

/**
 * Letterbox-fit `img` into a square canvas and paint a bottom fade so text
 * on top of the widget stays readable. Falls back to solid ink if no image.
 *
 * We use `contain` semantics (Math.min, not Math.max) so the whole poster
 * stays visible — no side or top/bottom crops. Any empty space is filled
 * with BG_COLOR.
 */
function composePosterCard(img, width, height) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = true;
  ctx.respectScreenScale = true;

  ctx.setFillColor(new Color(BG_COLOR));
  ctx.fillRect(new Rect(0, 0, width, height));

  if (img) {
    const srcW = img.size.width;
    const srcH = img.size.height;
    // contain: scale to the smaller axis so the entire image fits.
    const scale = Math.min(width / srcW, height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (width - drawW) / 2;
    const dy = (height - drawH) / 2;
    ctx.drawImageInRect(img, new Rect(dx, dy, drawW, drawH));
  }

  // Bottom fade: stacked translucent bands (DrawContext has no real gradient).
  const fadeTop = Math.floor(height * 0.42);
  const bands = 48;
  const bandH = (height - fadeTop) / bands;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    // ease-in so the top of the fade stays subtle
    const alpha = 0.08 + Math.pow(t, 1.35) * 0.78;
    ctx.setFillColor(new Color("#000000", alpha));
    ctx.fillRect(new Rect(0, fadeTop + i * bandH, width, bandH + 1));
  }

  return ctx.getImage();
}

function addPosterThumb(parent, poster, width, height) {
  const box = parent.addStack();
  box.layoutVertically();
  box.size = new Size(width, height);
  if (poster) {
    const img = box.addImage(poster);
    img.imageSize = new Size(width, height);
    img.cornerRadius = 8;
    // Fit (contain) instead of fill (cover) so the whole poster is visible.
    img.applyFittingContentMode();
  } else {
    box.backgroundColor = new Color("#1c1c22");
    box.cornerRadius = 8;
    box.addSpacer();
    const ph = box.addText("—");
    ph.font = Font.systemFont(14);
    ph.textColor = META_COLOR;
    ph.centerAlignText();
    box.addSpacer();
  }
}

async function fetchPoster(posterUrl) {
  if (!posterUrl) return null;
  try {
    return await new Request(posterUrl).loadImage();
  } catch {
    return null;
  }
}

function metaLine(data) {
  const kind = (data.kind || "").toUpperCase();
  if (!kind && !data.year) return "";
  if (kind && data.year) return `${kind} · ${data.year}`;
  return kind || String(data.year);
}

function footerBits(data) {
  const parts = [];
  if (data.score && Number(data.score) > 0) parts.push(`★ ${data.score}`);
  const ago = data.watchedAt ? relativeTime(data.watchedAt) : null;
  if (ago) parts.push(ago);
  return parts.join("  ·  ");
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
  // Preview the small (square) layout when running inside Scriptable.
  await widget.presentSmall();
}
Script.complete();
