"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Film } from "lucide-react";

export default function SignInPage() {
  const [email, setEmail] = useState("jessejia1001@gmail.com");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const t = useTranslations("common");
  const tSign = useTranslations("signIn");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const res = await signIn("credentials", {
      email,
      name,
      redirect: false,
    });
    setLoading(false);
    if (res?.ok) router.push("/movies");
    else alert(tSign("error"));
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-8">
        <div className="mb-6 flex items-center gap-2">
          <Film className="h-5 w-5 text-primary" />
          <h1 className="font-serif text-2xl">{t("signIn")} jrakt</h1>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
              {tSign("email")}
            </label>
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs uppercase tracking-wide text-muted-foreground">
              {tSign("displayName")}
            </label>
            <Input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? tSign("signingIn") : tSign("continue")}
          </Button>
        </form>
        <p className="mt-4 text-xs text-muted-foreground">
          {tSign("devNote")}
        </p>
      </div>
    </main>
  );
}