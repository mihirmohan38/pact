"use client";

/**
 * Login page — rendered inside (auth)/layout.tsx.
 * Renders form content only; split-screen chrome is provided by the layout.
 *
 * DESIGN.md rules applied:
 * - h1: font-serif, Feature H3 scale (text-[28px], leading-[1.2], tracking-[-0.01em])
 * - Error banner: border-only treatment, bg-white — no arbitrary opacity backgrounds
 * - Divider "or": text-foreground/30 (disabled/hint level)
 * - Buttons: active:scale-[0.98] transition-all for tactile press feedback
 */

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, signOut } from "@/lib/auth-client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleIcon } from "@/components/icons/GoogleIcon";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get("redirect") ?? "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Clear any existing session so the user must re-authenticate.
  useEffect(() => {
    signOut({ fetchOptions: { onSuccess: () => {} } });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const result = await signIn.email({ email, password });

    if (result.error) {
      setError(result.error.message ?? "Sign in failed");
      setLoading(false);
      return;
    }

    router.push(redirect);
  }

  async function handleGoogleSignIn() {
    await signIn.social({ provider: "google", callbackURL: redirect });
  }

  return (
    <div>
      {/* Heading — font-serif for brand consistency */}
      <div className="mb-8">
        <h1 className="font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
          Sign in
        </h1>
        <p className="mt-2 font-sans text-sm text-muted-foreground">
          Welcome back to Pact
        </p>
      </div>

      {/* Error banner — left-border treatment, bg-white, no arbitrary opacity */}
      {error && (
        <div className="mb-6 rounded-md border border-destructive/30 bg-white px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Email / password form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            className="h-11"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            className="h-11"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="mt-1 h-11 w-full text-sm font-medium transition-all active:scale-[0.98]"
        >
          {loading ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {/* Divider */}
      <div className="relative my-7">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-white px-3 font-sans text-[11px] uppercase tracking-widest text-foreground/30">
            or
          </span>
        </div>
      </div>

      {/* Google SSO */}
      <Button
        variant="outline"
        onClick={handleGoogleSignIn}
        className="h-11 w-full gap-2.5 border-border text-sm font-medium transition-all active:scale-[0.98]"
      >
        <GoogleIcon />
        Continue with Google
      </Button>

      {/* Sign up link */}
      <p className="mt-8 text-center font-sans text-sm text-muted-foreground">
        No account?{" "}
        <Link
          href="/signup"
          className="font-medium text-foreground transition-colors hover:text-primary"
        >
          Sign up
        </Link>
      </p>
    </div>
  );
}
