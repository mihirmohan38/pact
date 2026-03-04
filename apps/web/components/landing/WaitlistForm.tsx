"use client";

/**
 * WaitlistForm — email capture for early access.
 *
 * Client component: manages local submission state and calls POST /api/waitlist.
 * Renders inline (no modal) so it can be embedded in both the Hero and footer CTA sections.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SubmitState = "idle" | "loading" | "success" | "error";

export function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SubmitState>("idle");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email.trim()) return;

    setState("loading");
    setErrorMsg("");

    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setErrorMsg(data.error ?? "Something went wrong. Please try again.");
        setState("error");
        return;
      }

      setState("success");
    } catch {
      setErrorMsg("Network error. Please try again.");
      setState("error");
    }
  }

  if (state === "success") {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-border bg-white px-5 py-4">
        <span className="text-xl text-primary">✓</span>
        <div>
          <p className="text-sm font-semibold text-foreground">You&apos;re on the list.</p>
          <p className="text-sm text-muted-foreground">
            We&apos;ll reach out as soon as early access opens.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full max-w-md flex-col gap-3 sm:flex-row">
      <Input
        type="email"
        placeholder="you@company.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        disabled={state === "loading"}
        className="h-11 flex-1 bg-white text-sm"
        aria-label="Work email address"
      />
      <Button
        type="submit"
        disabled={state === "loading"}
        className="h-11 shrink-0 bg-primary px-6 text-sm font-medium text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.98]"
      >
        {state === "loading" ? "Submitting…" : "Get early access"}
      </Button>
      {state === "error" && (
        <p className="col-span-full text-sm text-destructive">{errorMsg}</p>
      )}
    </form>
  );
}
