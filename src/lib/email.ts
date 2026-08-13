import { randomBytes } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "@/lib/db";

/**
 * SMTP transport for outbound transactional mail (verification, password reset).
 *
 * Lazy-instantiated so the module is safe to import in any server context.
 * If SMTP_HOST is missing, `sendMail` is a no-op in dev (logs to console)
 * and `sendVerificationEmail` short-circuits with the verification URL
 * returned to the caller for use by /sign-up's "check your email" page.
 */
let cachedTransport: Transporter | null = null;

function getTransport(): Transporter | null {
  if (cachedTransport) return cachedTransport;
  const host = process.env.SMTP_HOST;
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT ?? 587);

  // TLS/SSL config:
  //   - SMTP_USE_SSL=true  → wrap the socket in TLS on connect (port 465).
  //   - SMTP_USE_TLS=true  → issue STARTTLS after connect (port 587).
  // Falls back to the well-known port → protocol mapping when neither flag is set.
  const useSsl = process.env.SMTP_USE_SSL === "true";
  const useStartTls = process.env.SMTP_USE_TLS === "true";
  const secure = useSsl || (!useStartTls && port === 465);

  // Accept either SMTP_USER/SMTP_PASS (classic) or SMTP_USERNAME/SMTP_PASSWORD
  // (matches the Aliyun DirectMail .env convention). Treat empty strings as
  // unset — Compose often injects SMTP_USER="" which must not block the
  // USERNAME/PASSWORD fallback (`??` does not fall through on "").
  const user =
    (process.env.SMTP_USER || process.env.SMTP_USERNAME || "").trim() || undefined;
  const pass =
    (process.env.SMTP_PASS || process.env.SMTP_PASSWORD || "").trim() || undefined;

  cachedTransport = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: useStartTls || undefined,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
  return cachedTransport;
}

function fromAddress(): string {
  return process.env.SMTP_FROM ?? "jrakt <noreply@jrakt.local>";
}

function authUrl(): string {
  const base = process.env.AUTH_URL ?? "http://localhost:3000";
  return base.replace(/\/$/, "");
}

/**
 * Issue a 24h verification token for an email. Replaces any prior token
 * for the same identifier (Auth.js VerificationToken convention).
 */
export async function issueVerificationToken(email: string): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const identifier = email.toLowerCase();
  // Replace any existing token for this identifier (one outstanding per email).
  await prisma.verificationToken.deleteMany({ where: { identifier } });
  await prisma.verificationToken.create({
    data: { identifier, token, expires },
  });
  return { token, expires };
}

/**
 * Consume a verification token. Returns the email (identifier) on success,
 * or null if the token is missing or expired. Side-effect: deletes the
 * row so it can't be reused.
 */
export async function consumeVerificationToken(token: string): Promise<string | null> {
  const row = await prisma.verificationToken.findUnique({ where: { token } });
  if (!row) return null;
  if (row.expires.getTime() < Date.now()) {
    await prisma.verificationToken.delete({ where: { token } }).catch(() => {});
    return null;
  }
  await prisma.verificationToken.delete({ where: { token } });
  return row.identifier;
}

export type SendResult =
  | { ok: true; previewUrl?: string }
  | { ok: false; reason: string };

/**
 * Send a verification email. In production this hits SMTP; if SMTP is not
 * configured we log the URL and return a previewUrl so the dev/test page
 * can show the link directly.
 */
export async function sendVerificationEmail(opts: {
  to: string;
  token: string;
}): Promise<SendResult> {
  const url = `${authUrl()}/api/auth/verify-email?token=${encodeURIComponent(opts.token)}`;
  const transport = getTransport();
  if (!transport) {
    // Dev fallback: log to server console. The /sign-up "check your email"
    // page reads the latest verification URL from a small dev-only API so
    // you can still click through without a real SMTP server.
    console.warn(`[email] SMTP_HOST not set; verification link for ${opts.to}: ${url}`);
    const previewPath = await rememberPreviewUrl(opts.to, url);
    return { ok: true, previewUrl: previewPath };
  }
  try {
    await transport.sendMail({
      from: fromAddress(),
      to: opts.to,
      subject: "Verify your email for jrakt",
      text: verificationEmailText(url),
      html: verificationEmailHtml(url),
    });
    return { ok: true };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error(`[email] sendVerificationEmail failed for ${opts.to}: ${reason}`);
    return { ok: false, reason };
  }
}

function verificationEmailText(url: string): string {
  return [
    "Welcome to jrakt.",
    "",
    "Click the link below to verify your email and finish setting up your account.",
    "The link expires in 24 hours.",
    "",
    url,
    "",
    "If you didn't request this, you can safely ignore this email.",
  ].join("\n");
}

function verificationEmailHtml(url: string): string {
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:24px auto;color:#0f0f0e">
<p>Welcome to <strong>jrakt</strong>.</p>
<p>Click the button below to verify your email and finish setting up your account. The link expires in 24 hours.</p>
<p style="margin:32px 0"><a href="${url}" style="background:#0f0f0e;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;display:inline-block">Verify email</a></p>
<p style="font-size:12px;color:#666">If the button doesn't work, copy this link:<br><code>${url}</code></p>
<p style="font-size:12px;color:#666">If you didn't request this, you can safely ignore this email.</p>
</body></html>`;
}

// --- dev-only preview URL store -------------------------------------------------
// Tiny in-memory ring buffer keyed by lowercase email. Used only when SMTP is
// unconfigured so the local /sign-up flow can be smoke-tested without a real
// mail server. Cleared on process restart.

type PreviewEntry = { email: string; url: string; createdAt: number };
const PREVIEW_LIMIT = 8;
const previewBuffer: PreviewEntry[] = [];

async function rememberPreviewUrl(email: string, url: string): Promise<string> {
  previewBuffer.unshift({ email: email.toLowerCase(), url, createdAt: Date.now() });
  if (previewBuffer.length > PREVIEW_LIMIT) previewBuffer.length = PREVIEW_LIMIT;
  return `/api/dev/verification-preview?email=${encodeURIComponent(email.toLowerCase())}`;
}

export async function latestPreviewFor(email: string): Promise<string | null> {
  const target = email.toLowerCase();
  for (const entry of previewBuffer) {
    if (entry.email === target) return entry.url;
  }
  return null;
}

export function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST);
}
