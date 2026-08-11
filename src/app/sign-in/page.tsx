import { SignInForm } from "./sign-in-form";

// /sign-in mirrors the shared form but defaults to the "sign in" tab.
// Server component so it can read OAuth env vars at request time and avoid
// the previous client-side stub (which called NextAuth directly without
// validating the password hash).
export default function SignInPage() {
  const providers = {
    github: Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET),
    google: Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET),
    oidc: Boolean(
      process.env.OIDC_ISSUER && process.env.OIDC_CLIENT_ID && process.env.OIDC_CLIENT_SECRET
    ),
    oidcName: process.env.OIDC_DISPLAY_NAME ?? "SSO",
    signupEnabled: process.env.DISABLE_EMAIL_SIGNUP !== "1",
  };
  return <SignInForm providers={providers} defaultMode="signin" />;
}