import { redirect } from "next/navigation";
import { SignInForm } from "../sign-in/sign-in-form";

// /sign-up mirrors /sign-in but defaults to the "create account" tab.
// Self-hosted deployments with DISABLE_EMAIL_SIGNUP=1 redirect to /sign-in
// since OAuth is the only onboarding path.
export default function SignUpPage() {
  if (process.env.DISABLE_EMAIL_SIGNUP === "1") {
    redirect("/sign-in");
  }
  const providers = {
    github: Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET),
    google: Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET),
    oidc: Boolean(
      process.env.OIDC_ISSUER && process.env.OIDC_CLIENT_ID && process.env.OIDC_CLIENT_SECRET
    ),
    oidcName: process.env.OIDC_DISPLAY_NAME ?? "SSO",
    signupEnabled: true,
  };
  return <SignInForm providers={providers} defaultMode="signup" />;
}
