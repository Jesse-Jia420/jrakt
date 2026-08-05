/**
 * AES-256-GCM encryption for Netflix credentials.
 *
 * ## Threat model
 * - Protects credentials at rest in the database. A database dump alone is not
 *   enough to recover the password.
 * - Does NOT protect against server compromise. If the attacker controls the
 *   running jrakt process, they can call `decrypt()` as easily as the legitimate
 *   worker, since both have access to `AUTH_SECRET`.
 * - Therefore: self-host on trusted infrastructure only. The same
 *   `AUTH_SECRET` already grants access to session cookies and Auth.js JWTs —
 *   Netflix credentials are not the highest-value secret in this app, but they
 *   are the only one we use a third-party service to authenticate against.
 *
 * ## Format
 * Base64( iv(12) || authTag(16) || ciphertext )
 * - iv: 12 bytes (GCM standard)
 * - authTag: 16 bytes (GCM standard)
 * - ciphertext: variable length, equals plaintext length
 *
 * The key is derived once per process from `AUTH_SECRET` via scrypt with a
 * static salt — sufficient because `AUTH_SECRET` is already a high-entropy
 * server secret (≥ 32 random bytes).
 */
import { createCipheriv, createDecipheriv, scryptSync, randomBytes } from "node:crypto";

function getKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "AUTH_SECRET is not set. The Netflix sync worker requires a stable AUTH_SECRET to derive its encryption key. Generate one with `openssl rand -base64 32` and add it to .env."
    );
  }
  return scryptSync(secret, "jrakt-netflix", 32);
}

export function encrypt(plain: string): string {
  const KEY = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString("base64");
}

export function decrypt(b64: string): string {
  const KEY = getKey();
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 12 + 16) {
    throw new Error("Encrypted payload is too short to be valid AES-256-GCM.");
  }
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}
