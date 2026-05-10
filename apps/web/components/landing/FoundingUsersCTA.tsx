"use client";

/**
 * FoundingUsersCTA — landing page founding-users sign-up.
 *
 * Two-column layout on green primary background. Left column carries the
 * pitch (eyebrow + H2 + body); right column is a glassmorphic card that
 * holds the email + role form. The card is the ONE place on this section
 * where glassmorphism is allowed (DESIGN.md landing-only treatment).
 *
 * State machine:
 *   loading-spots → idle → submitting → success
 *                              ↓             ↑
 *                            error      (toggleable retry)
 *
 *   loading-spots → waitlist  (when /spots returns 0)
 *
 * Server contracts (wired by main agent later):
 *   GET  /api/founding-users/spots  → { spotsRemaining: number }
 *   POST /api/founding-users        → { ok: true, alreadyRegistered?: boolean }
 *                                     | { full: true }
 *                                     | { error: string }  (4xx/5xx)
 *
 * Analytics events (see lib/analytics.ts — currently a stub):
 *   founding.form_focused   — first focus on email field per session
 *   founding.submitted      — after a successful POST, before UI swap
 *   founding.role_provided  — on success only when a non-empty role was sent
 */

import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics";

type ViewMode = "form" | "waitlist";
type SubmitState = "idle" | "submitting" | "success" | "error";

// Shape of the success ack we render. `alreadyRegistered` lets us render a slightly
// different copy line so users who hit submit twice don't see a stale "thanks!" again.
interface SuccessPayload {
  alreadyRegistered: boolean;
}

export function FoundingUsersCTA() {
  // -- spots state ------------------------------------------------------------
  // null = still loading. Used for both the eyebrow + helper line.
  const [spotsRemaining, setSpotsRemaining] = useState<number | null>(null);
  const [mode, setMode] = useState<ViewMode>("form");

  // -- form state -------------------------------------------------------------
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [success, setSuccess] = useState<SuccessPayload | null>(null);

  // Prevent double-fire on focus event (React fires onFocus per click sometimes).
  const focusFiredRef = useRef(false);

  // ── Fetch spots on mount ───────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/founding-users/spots", { cache: "no-store" });
        if (!res.ok) throw new Error("spots fetch failed");
        const data = (await res.json()) as { spotsRemaining: number };
        if (cancelled) return;
        setSpotsRemaining(data.spotsRemaining);
        if (data.spotsRemaining === 0) setMode("waitlist");
      } catch {
        // If we can't reach the API, default to "—" in the eyebrow rather than
        // hiding the section. The form still functions; the server is the source
        // of truth for full/not-full at submit time.
        if (!cancelled) setSpotsRemaining(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // ── Submit handler ─────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitState === "submitting") return;

    setSubmitState("submitting");
    setErrorMsg("");

    const trimmedRole = role.trim();
    const payload =
      mode === "waitlist"
        ? { email: email.trim() }
        : { email: email.trim(), role: trimmedRole };

    try {
      const res = await fetch("/api/founding-users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 400) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(data.error ?? "That didn’t go through. Check the email and try again?");
        setSubmitState("error");
        return;
      }

      if (!res.ok) {
        // 5xx / network — generic recoverable error
        setErrorMsg(
          "Something went wrong on our end. Try again in a moment."
        );
        setSubmitState("error");
        return;
      }

      const data = (await res.json()) as
        | { ok: true; alreadyRegistered?: boolean }
        | { full: true };

      // Server says quota just filled — flip mode and ask user to resubmit as waitlist.
      if ("full" in data && data.full) {
        setMode("waitlist");
        setSpotsRemaining(0);
        setSubmitState("idle");
        return;
      }

      // Success path
      track("founding.submitted", { mode });
      if (mode === "form" && trimmedRole.length > 0) {
        track("founding.role_provided");
      }
      setSuccess({
        alreadyRegistered: "alreadyRegistered" in data && Boolean(data.alreadyRegistered),
      });
      setSubmitState("success");
    } catch {
      setErrorMsg(
        "Something went wrong on our end. Try again in a moment."
      );
      setSubmitState("error");
    }
  }

  // ── Derived UI strings ─────────────────────────────────────────────────────
  const spotsLabel = spotsRemaining === null ? "—" : `${spotsRemaining}`;

  // Helper line shown under the submit button — recomputed live from spots count.
  const helperLine =
    spotsRemaining === null
      ? "— spots · 20 minutes of feedback · Year free"
      : `${spotsRemaining} spots · 20 minutes of feedback · Year free`;

  return (
    <section
      id="founding-users"
      className="relative overflow-hidden px-6 py-[120px]"
      style={{ backgroundColor: "var(--primary)" }}
    >
      <div className="relative mx-auto max-w-6xl">
        <div className="grid grid-cols-1 lg:grid-cols-[60fr_40fr] gap-12 lg:gap-16 items-center">

          {/* ── Left column: pitch ─────────────────────────────────────── */}
          <div>
            {/* Eyebrow — dynamic spots count */}
            <p
              className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em]"
              style={{ color: "var(--color-sage-light)" }}
            >
              {mode === "waitlist"
                ? "Waitlist · founding spots full"
                : `Founding users · ${spotsLabel} spots left`}
            </p>

            <h2
              className="font-serif text-4xl font-semibold leading-[1.15] tracking-[-0.015em] text-white"
            >
              {mode === "waitlist"
                ? "Founding spots are full. Join the waitlist."
                : "Get a free year. Help shape what we build next."}
            </h2>

            <p
              className="mt-6 font-sans text-base leading-[1.7] max-w-[520px]"
              style={{ color: "var(--color-sage-light)" }}
            >
              {mode === "waitlist"
                ? "All 20 founding spots are claimed. Drop your email and we’ll let you know when the next round opens — usually within a few weeks."
                : "The first 20 founding users get Pact free for a year in exchange for 20 minutes of feedback on a real contract. Tell us what’s missing for your workflow and we’ll build for it."}
            </p>
          </div>

          {/* ── Right column: glassmorphic form card ──────────────────── */}
          <div
            className="rounded-xl p-6"
            style={{
              backgroundColor: "rgba(255,255,255,0.10)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              border: "1px solid rgba(255,255,255,0.20)",
            }}
          >
            {submitState === "success" && success ? (
              // ── Success state ────────────────────────────────────────
              // Caveat font allowed here per DESIGN.md (landing personality callout #3).
              <div className="py-2 text-center">
                <p
                  className="leading-[1.4] text-white"
                  style={{
                    fontFamily: "var(--font-caveat, Caveat, cursive)",
                    fontSize: "22px",
                  }}
                >
                  {success.alreadyRegistered
                    ? "you’re already in. checking my inbox."
                    : "you’re in. checking my inbox now."}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
                {/* Email input — required in both modes */}
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={(e) => {
                    if (!focusFiredRef.current) {
                      focusFiredRef.current = true;
                      track("founding.form_focused");
                    }
                    e.currentTarget.style.borderColor = "white";
                    e.currentTarget.style.boxShadow = "0 0 0 3px rgba(255,255,255,0.20)";
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = "rgba(255,255,255,0.30)";
                    e.currentTarget.style.boxShadow = "none";
                  }}
                  placeholder="you@company.com"
                  aria-label="Work email"
                  aria-invalid={submitState === "error" && Boolean(errorMsg)}
                  className="w-full rounded-lg px-3 py-2.5 text-[15px] outline-none transition-[box-shadow,border-color] duration-150"
                  style={{
                    backgroundColor: "rgba(255,255,255,0.10)",
                    color: "white",
                    border: "1px solid rgba(255,255,255,0.30)",
                  }}
                />

                {/* Role input — only in form mode */}
                {mode === "form" && (
                  <input
                    type="text"
                    maxLength={100}
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    onFocus={(e) => {
                      e.currentTarget.style.borderColor = "white";
                      e.currentTarget.style.boxShadow = "0 0 0 3px rgba(255,255,255,0.20)";
                    }}
                    onBlur={(e) => {
                      e.currentTarget.style.borderColor = "rgba(255,255,255,0.30)";
                      e.currentTarget.style.boxShadow = "none";
                    }}
                    placeholder="BD lead, founder, ops…"
                    aria-label="Your role (optional)"
                    className="w-full rounded-lg px-3 py-2.5 text-[15px] outline-none transition-[box-shadow,border-color] duration-150"
                    style={{
                      backgroundColor: "rgba(255,255,255,0.10)",
                      color: "white",
                      border: "1px solid rgba(255,255,255,0.30)",
                    }}
                  />
                )}

                {/* Submit */}
                <button
                  type="submit"
                  disabled={submitState === "submitting"}
                  className="w-full rounded-lg px-4 py-3 font-sans text-sm font-medium transition-colors duration-150 ease-out hover:bg-[var(--bg-paper)] disabled:opacity-50"
                  style={{
                    backgroundColor: "white",
                    color: "var(--primary)",
                  }}
                >
                  {submitState === "submitting"
                    ? "Saving…"
                    : mode === "waitlist"
                      ? "Join the waitlist"
                      : "Claim a founding spot"}
                </button>

                {/* Helper line — live spots count in form mode, static in waitlist mode */}
                <p
                  className="text-center font-sans text-xs leading-relaxed"
                  style={{ color: "var(--color-sage-light)" }}
                >
                  {mode === "waitlist"
                    ? "We’ll email you when the next round opens"
                    : helperLine}
                </p>

                {/* Error — coral text on green bg. We use --color-coral-light here
                    instead of --color-coral because the dark green primary background
                    crushes the saturated coral; the lighter tint keeps WCAG contrast. */}
                {submitState === "error" && errorMsg && (
                  <p
                    role="alert"
                    className="text-center font-sans text-xs leading-relaxed"
                    style={{ color: "var(--color-coral-light)" }}
                  >
                    {errorMsg}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
