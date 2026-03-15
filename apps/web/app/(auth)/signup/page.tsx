"use client";

/**
 * Signup page — rendered inside (auth)/layout.tsx.
 *
 * Motion enhancements:
 * - Staggered field entrance: heading → fields → button → divider → Google → links
 * - Each element uses fade-in-up with blur dissolve (80ms intervals)
 * - Submit button: spring press, arrow slides right on hover
 * - Error banner: spring slide-in
 * - Password strength hint fades in with the password field
 *
 * Auth logic preserved exactly — no functional changes.
 *
 * DESIGN.md rules applied:
 * - h1: font-serif (Lora), 28px — H3 scale
 * - Error banner: left-border coral accent, bg-coral-light
 * - Inputs: h-11, rounded-lg, border-default, focus: border-primary + ring
 * - Submit: bg-primary, h-11, spring press
 * - Caveat hint — allowed per personality framework
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signUp, signIn } from "@/lib/auth-client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleIcon } from "@/components/icons/GoogleIcon";

/**
 * Map generic auth errors to friendly, actionable messages
 * per voice guide: "Error messages offer a next step"
 */
function friendlyError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("already") || lower.includes("exists") || lower.includes("duplicate")) {
    return "That email is already registered. Try signing in instead.";
  }
  if (lower.includes("password") && (lower.includes("short") || lower.includes("weak") || lower.includes("length"))) {
    return "Password needs to be at least 8 characters. Add a few more.";
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return "That doesn't look like a valid email. Double-check and try again.";
  }
  if (lower.includes("network") || lower.includes("fetch") || lower.includes("connection")) {
    return "We couldn't reach the server. Check your connection and try again.";
  }
  return `${raw}. Try again?`;
}

/** Shared entrance animation style generator */
function entrance(delay: number, mounted: boolean) {
  return {
    opacity: mounted ? 1 : 0,
    transform: mounted ? "translateY(0)" : "translateY(14px)",
    filter: mounted ? "blur(0px)" : "blur(2px)",
    transitionProperty: "opacity, transform, filter",
    transitionDuration: "600ms",
    transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
    transitionDelay: `${delay}ms`,
  } as const;
}

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Trigger entrance animations
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 50);
    return () => clearTimeout(t);
  }, []);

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

    // New users always go to onboarding first
    router.push("/onboarding");
  }

  async function handleGoogleSignUp() {
    await signIn.social({ provider: "google", callbackURL: "/onboarding" });
  }

  return (
    <div>
      {/* Heading — staggered reveal */}
      <div className="mb-8" style={entrance(0, mounted)}>
        <h1 className="font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-[var(--text-primary)]">
          Create your account
        </h1>
        <p className="mt-2 font-sans text-sm text-[var(--text-secondary)]">
          Start reviewing contracts in under 2 minutes
        </p>
      </div>

      {/* Error banner — spring slide-in */}
      {error && (
        <div
          className="mb-6 flex items-start gap-3 rounded-lg border-l-4 border-l-[var(--color-coral)] bg-[var(--color-coral-light)] px-4 py-3 text-sm text-[var(--color-coral)]"
          style={{
            animation: "spring-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) both",
          }}
        >
          <svg
            className="mt-0.5 h-4 w-4 flex-shrink-0"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 4.5v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="11.5" r="0.75" fill="currentColor" />
          </svg>
          <span>{friendlyError(error)}</span>
        </div>
      )}

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-1.5" style={entrance(80, mounted)}>
          <Label htmlFor="name" className="text-sm font-medium text-[var(--text-primary)]">
            Full name
          </Label>
          <Input
            id="name"
            type="text"
            required
            autoComplete="name"
            placeholder="Jane Smith"
            className="h-11 rounded-lg border-[var(--border-default)] text-[15px] transition-shadow duration-200 focus:border-primary focus:ring-[3px] focus:ring-primary/10"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-1.5" style={entrance(160, mounted)}>
          <Label htmlFor="email" className="text-sm font-medium text-[var(--text-primary)]">
            Work email
          </Label>
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@company.com"
            className="h-11 rounded-lg border-[var(--border-default)] text-[15px] transition-shadow duration-200 focus:border-primary focus:ring-[3px] focus:ring-primary/10"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div className="space-y-1.5" style={entrance(240, mounted)}>
          <Label htmlFor="password" className="text-sm font-medium text-[var(--text-primary)]">
            Password
          </Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              autoComplete="new-password"
              className="h-11 rounded-lg border-[var(--border-default)] pr-10 text-[15px] transition-shadow duration-200 focus:border-primary focus:ring-[3px] focus:ring-primary/10"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {/* Show/hide password toggle */}
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-secondary)]"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
          <p className="font-sans text-xs text-[var(--text-tertiary)]">At least 8 characters</p>
        </div>

        <div style={entrance(320, mounted)}>
          <Button
            type="submit"
            disabled={loading}
            className="group mt-1 h-11 w-full rounded-lg bg-primary text-sm font-medium text-primary-foreground transition-all duration-150 hover:bg-primary-hover hover:shadow-md disabled:opacity-50"
            style={{
              transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
          >
            {loading ? (
              <span className="inline-flex items-center gap-2">
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
                  <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
                Creating account...
              </span>
            ) : (
              <span className="inline-flex items-center gap-2">
                Create account
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  className="transition-transform duration-200 ease-out group-hover:translate-x-0.5"
                  aria-hidden="true"
                >
                  <path
                    d="M3 8H13M13 8L9 4M13 8L9 12"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            )}
          </Button>
        </div>
      </form>

      {/* Divider */}
      <div className="relative my-7" style={entrance(400, mounted)}>
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t" style={{ borderColor: "var(--border-default)" }} />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-background px-3 font-sans text-[11px] uppercase tracking-widest text-[var(--text-quaternary)] lg:bg-white">
            or
          </span>
        </div>
      </div>

      {/* Google SSO */}
      <div style={entrance(480, mounted)}>
        <Button
          variant="outline"
          onClick={handleGoogleSignUp}
          className="h-11 w-full gap-2.5 rounded-lg border-[var(--border-default)] text-sm font-medium transition-all duration-150 hover:bg-background hover:shadow-sm active:scale-[0.98]"
          style={{
            transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
          }}
        >
          <GoogleIcon />
          Continue with Google
        </Button>
      </div>

      {/* Sign in link */}
      <p
        className="mt-8 text-center font-sans text-sm text-[var(--text-secondary)]"
        style={entrance(560, mounted)}
      >
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-primary transition-colors duration-150 hover:underline"
        >
          Sign in
        </Link>
      </p>

      {/* Personality hint */}
      <p
        className="mt-4 text-center text-base text-[var(--text-tertiary)]"
        style={{
          fontFamily: "var(--font-caveat, Caveat, cursive)",
          ...entrance(640, mounted),
        }}
      >
        Free while we build in public
      </p>
    </div>
  );
}
