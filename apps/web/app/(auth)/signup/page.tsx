"use client";

/**
 * Signup page — rendered inside (auth)/layout.tsx.
 * Renders form content only; split-screen chrome is provided by the layout.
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
      {/* Heading */}
      <div className="mb-8">
        <h1 className="text-[1.75rem] font-semibold leading-none tracking-tight text-foreground">
          Create account
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Get started with Pact — free to try
        </p>
      </div>

      {/* Error banner */}
      {error && (
        <div className="mb-6 rounded-lg border border-destructive/20 bg-destructive/8 px-4 py-3 text-sm text-destructive">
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
          <p className="text-xs text-muted-foreground">At least 8 characters</p>
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="mt-1 h-11 w-full text-sm font-medium"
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
          <span className="bg-white px-3 text-[11px] uppercase tracking-widest text-muted-foreground/50">
            or
          </span>
        </div>
      </div>

      {/* Google SSO */}
      <Button
        variant="outline"
        onClick={handleGoogleSignUp}
        className="h-11 w-full gap-2.5 border-border text-sm font-medium"
      >
        <GoogleIcon />
        Continue with Google
      </Button>

      {/* Sign in link */}
      <p className="mt-8 text-center text-sm text-muted-foreground">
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
