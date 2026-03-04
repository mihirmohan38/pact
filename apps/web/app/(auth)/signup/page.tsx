"use client";

/**
 * Signup page — rendered inside (auth)/layout.tsx.
 * Renders form content only; split-screen chrome is provided by the layout.
 *
 * DESIGN.md rules applied:
 * - h1: font-serif, Feature H3 scale (text-[28px], leading-[1.2], tracking-[-0.01em])
 * - Error banner: border-only treatment, bg-white — no arbitrary opacity backgrounds
 * - Divider "or": text-foreground/30 (disabled/hint level)
 * - Buttons: active:scale-[0.98] transition-all for tactile press feedback
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signUp, signIn } from "@/lib/auth-client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleIcon } from "@/components/icons/GoogleIcon";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const result = await signUp.email({ name, email, password });

    if (result.error) {
      setError(result.error.message ?? "Sign up failed");
      setLoading(false);
      return;
    }

    // New users always go to onboarding first — they need to create an org
    // before they can access the dashboard.
    router.push("/onboarding");
  }

  async function handleGoogleSignUp() {
    // Google OAuth handles both sign-in and sign-up in the same flow.
    // New users will land on /onboarding; existing users on /dashboard.
    await signIn.social({ provider: "google", callbackURL: "/onboarding" });
  }

  return (
    <div>
      {/* Heading — font-serif for brand consistency */}
      <div className="mb-8">
        <h1 className="font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
          Create account
        </h1>
        <p className="mt-2 font-sans text-sm text-muted-foreground">
          Get started with Pact — free to try
        </p>
      </div>

      {/* Error banner — border-only treatment, bg-white, no arbitrary opacity */}
      {error && (
        <div className="mb-6 rounded-md border border-destructive/30 bg-white px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="name">Full name</Label>
          <Input
            id="name"
            type="text"
            required
            autoComplete="name"
            className="h-11"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Work email</Label>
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
            minLength={8}
            autoComplete="new-password"
            className="h-11"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="font-sans text-xs text-muted-foreground">At least 8 characters</p>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="mt-1 h-11 w-full text-sm font-medium transition-all active:scale-[0.98]"
        >
          {loading ? "Creating account…" : "Create account"}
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
        onClick={handleGoogleSignUp}
        className="h-11 w-full gap-2.5 border-border text-sm font-medium transition-all active:scale-[0.98]"
      >
        <GoogleIcon />
        Continue with Google
      </Button>

      {/* Sign in link */}
      <p className="mt-8 text-center font-sans text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-foreground transition-colors hover:text-primary"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
