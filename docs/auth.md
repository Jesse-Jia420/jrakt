# Authentication

jrakt ships a real multi-user authentication layer (P0-1). This document covers the architecture, env vars, the supported sign-in flows, the threat model, how to wire up Keycloak / Authentik / Auth0, and how to lock the app down to invite-only.

## What's actually shipped

- **Credentials** (email + bcrypt-hashed password, 12 rounds).
- **GitHub** OAuth.
- **Google** OAuth.
- **Generic OIDC** for self-hosted IdPs (Keycloak, Authentik, Auth0, Authentik, Zitadel, etc.).
- **Email verification** via SMTP, with a dev-only `/api/dev/verification-preview` route so you can click the link without leaving the host.
- **Account linking** — a user can sign up with email/password and later link any of the OAuth providers without losing their data (provider id is matched to the same `User` row via `Account`).
- **Per-account settings**: change password, unlink OAuth providers, resend verification.
- **Hard runtime gate** — Credentials sign-in is rejected when `emailVerified` is `null`. The `/sign-up` flow blocks new sessions until the link is clicked.

All four providers are optional. The app boots with whatever is configured; if nothing is configured, only Credentials + email verification is available.

## Architecture

- `src/lib/auth.ts` — Auth.js v5 `NextAuthConfig`. Providers, callbacks, session shape.
- `src/lib/email.ts` — SMTP transport + verification token issuance / redemption.
- `prisma/schema.prisma` — `User` (with `passwordHash`, `emailVerified`), `Account`, `Session`, `VerificationToken`. Standard Auth.js adapter tables.
- `src/app/api/auth/[...nextauth]/route.ts` — Auth.js handler.
- `src/app/api/auth/{register,verify-email,check-email,resend-verification}/route.ts` — explicit endpoints used by the sign-up flow.
- `src/app/sign-in/page.tsx` + `sign-in-form.tsx` — tabs for Email/Password, GitHub, Google, OIDC.
- `src/app/sign-up/page.tsx` — uses the same form, default mode `signup`.
- `src/app/check-email/page.tsx` — post-signup screen with a dev-only "open verification link" affordance.
- `src/app/(app)/settings/page.tsx` — wires in `LinkedAccountsForm`, `ChangePasswordForm`, `ResendVerificationButton`.

### Session shape

```ts
declare module "next-auth" {
  interface Session {
    user: { id: string; username?: string | null } & DefaultSession["user"];
  }
}
```

The `id` is required because every server action and sync API key resolves the current user from `session.user.id`. Username is optional (only used when the user signs in with the legacy credentials dev provider).

## Environment variables

Copy `.env.example` to `.env`. Required for the new flow:

```bash
# Core
AUTH_SECRET="..."           # openssl rand -base64 32
AUTH_URL="http://localhost:3000"

# Credentials sign-in always requires SMTP for email verification
SMTP_HOST="smtp.example.com"
SMTP_PORT="587"
SMTP_USER="..."
SMTP_PASS="..."
SMTP_FROM="jrakt <no-reply@example.com>"

# GitHub (optional)
AUTH_GITHUB_ID=""
AUTH_GITHUB_SECRET=""

# Google (optional)
AUTH_GOOGLE_ID=""
AUTH_GOOGLE_SECRET=""

# Generic OIDC (optional)
OIDC_ISSUER="https://keycloak.example.com/realms/jrakt"
OIDC_CLIENT_ID=""
OIDC_CLIENT_SECRET=""
OIDC_DISPLAY_NAME="Keycloak"   # shown on the button
```

If `SMTP_HOST` is unset, `sendVerificationEmail` short-circuits and prints the verification URL to stdout — useful for local development. The dev route `/api/dev/verification-preview` then surfaces the most recently issued link so a click-through test is possible without configuring mail.

## Quickstart (local)

```bash
cp .env.example .env
# fill AUTH_SECRET + SMTP_* (or leave SMTP blank for dev)
npx prisma migrate deploy
npx next dev
```

Visit `/sign-up`, register, watch the verification URL appear in stdout (or fetch `/api/dev/verification-preview?email=...`), click it, sign in.

## Adding a self-hosted OIDC provider (Keycloak example)

1. In your Keycloak admin console, create a new realm (or use an existing one).
2. Create a client with `Client authentication: ON`, `Standard flow: ON`, `Root URL: http://localhost:3000`, `Valid redirect URIs: http://localhost:3000/api/auth/callback/keycloak`, `Web origins: +`.
3. Copy the client secret into `.env`:

```bash
OIDC_ISSUER="https://kc.example.com/realms/jrakt"
OIDC_CLIENT_ID="jrakt-web"
OIDC_CLIENT_SECRET="..."
OIDC_DISPLAY_NAME="Keycloak"
```

4. Restart the dev server. The sign-in page now shows a third tab labelled "Keycloak".

The same variables work for Authentik (`OIDC_ISSUER=https://authentik.example.com/application/o/jrakt/`), Auth0 (`https://YOUR_TENANT.auth0.com/`), Zitadel, Logto, etc.

## Threat model

What's covered:

- **Password storage** — bcrypt with 12 rounds. Never logged, never returned by any API.
- **Email verification enforcement** — Credentials sign-in is hard-blocked when `emailVerified` is null, even if the password matches. This prevents unverified signups from creating data.
- **Rate-limiting** — the registration endpoint uses `lib/sync.ts` token-bucket logic (same primitive the Sync API uses). Tune via `AUTH_RATE_LIMIT_*` envs.
- **CSRF** — Auth.js handles its own CSRF tokens on the credentials flow.
- **OAuth state / nonce** — Auth.js verifies the OIDC `state` and `nonce` automatically.
- **Session cookies** — `httpOnly`, `secure` in production, `SameSite=Lax`.

What's **not** covered (intentionally, for v1):

- MFA / WebAuthn. Users with a `passwordHash` can add TOTP later (P1.4+).
- Password reset by email. Out of scope; users can change their password from `/settings`.
- Brute-force lockouts beyond the token-bucket. Use a reverse proxy (`fail2ban`, Cloudflare Turnstile) in front if you're worried.
- OAuth provider compliance audit (e.g. Google's `email_verified` claim). Provider-trusted sign-in is treated as verified — that's the same compromise Trakt makes.

## Invite-only mode

To run a single-tenant or closed-beta deployment:

```bash
DISABLE_EMAIL_SIGNUP="true"
```

The `/api/auth/register` endpoint returns `403 Sign-up is disabled on this instance.` Existing users continue to work, and OAuth logins still create accounts. To migrate an existing user pool to invite-only, no DB change is needed — registration simply stops accepting new credentials signups.

If you also want to disable OAuth auto-provisioning (so only pre-seeded accounts can log in), wrap the OAuth `signIn` callback in `src/lib/auth.ts` to require `email in ALLOWED_EMAILS`. That's a 5-line change.

## API surface for ops

| Route | Method | Purpose |
|---|---|---|
| `/api/auth/register` | POST | Create a credentials account + send verification email. |
| `/api/auth/verify-email?token=...` | GET | Redeem a verification token. |
| `/api/auth/check-email?email=...` | GET | Whether an account exists + whether it's verified. Used by the sign-in form to decide between "send password reset" vs "sign-in" UI. |
| `/api/auth/resend-verification` | POST | Re-issue a verification email. Throttled to 1/min/email. |
| `/api/dev/verification-preview?email=...` | GET | Dev-only: returns the most recent un-redeemed verification link for the given email. Disabled when `NODE_ENV=production`. |

## Migrating the legacy dev user

If you upgraded from the pre-P0-1 build and your `User` row has no `passwordHash`, the migration (`20260805124409_real_auth`) sets a default bcrypt hash of `dev123`. Change it immediately from `/settings` → "Change password". Sign-in with OAuth still works for the same row once linked.

## Testing

- Vitest covers `src/lib/auth.ts` provider gating and `src/lib/email.ts` token issuance.
- Playwright covers the full `/sign-up → /check-email → click → /sign-in` loop with a stubbed transport.
- Locally, with SMTP unset, register via `/sign-up` and open the verification URL from stdout (or `/api/dev/verification-preview?email=...`).
