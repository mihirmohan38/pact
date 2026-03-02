"use client";

/**
 * OnboardingForm — org creation form for new users.
 *
 * Flow:
 *   1. User enters their organization name.
 *   2. We derive a URL-safe slug from the name + short random suffix
 *      (suffix prevents collisions if two orgs have the same name).
 *   3. Call better-auth's organization.create({ name, slug }).
 *   4. Call organization.setActive({ organizationId }) to write
 *      the new org ID into the session cookie.
 *   5. router.push('/dashboard') — the dashboard server component now
 *      sees activeOrganizationId and renders normally.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { organization } from "@/lib/auth-client";

// ─── Slug helper ──────────────────────────────────────────────────────────────

/**
 * Derives a URL-safe slug from a human-readable org name.
 * Appends a 4-char random suffix to prevent collisions when
 * two organisations share the same name (e.g. both called "Legal").
 *
 * Examples:
 *   "Acme Corp"  → "acme-corp-a3f7"
 *   "My Org!"    → "my-org-b91c"
 */
function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-") // non-alphanumeric → hyphen
    .replace(/^-+|-+$/g, "")     // strip leading/trailing hyphens
    .slice(0, 44);               // cap length so total ≤ 50 chars

  const suffix = Math.random().toString(36).slice(2, 6); // e.g. "a3f7"
  return `${base}-${suffix}`;
}

// ─── OnboardingForm ───────────────────────────────────────────────────────────

export function OnboardingForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Organization name is required.");
      setLoading(false);
      return;
    }

    // Step 1: Create the organisation.
    const createResult = await organization.create({
      name: trimmedName,
      slug: slugify(trimmedName),
    });

    if (createResult.error) {
      setError(createResult.error.message ?? "Failed to create organization.");
      setLoading(false);
      return;
    }

    // Step 2: Set the new org as the active org in the session.
    // This writes activeOrganizationId into the session cookie so that all
    // subsequent server-component renders see the correct org context.
    const setActiveResult = await organization.setActive({
      organizationId: createResult.data.id,
    });

    if (setActiveResult.error) {
      setError(
        setActiveResult.error.message ?? "Created org but failed to activate it."
      );
      setLoading(false);
      return;
    }

    // Step 3: Navigate to the dashboard. The server component will now see
    // activeOrganizationId and render the full dashboard.
    router.push("/dashboard");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="org-name"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          Organization name
        </label>
        <input
          id="org-name"
          type="text"
          required
          placeholder="e.g. Acme Legal"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={loading}
          autoFocus
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900 disabled:opacity-50"
        />
        <p className="mt-1 text-xs text-gray-400">
          This is typically your company name. You can rename it later.
        </p>
      </div>

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading || name.trim().length === 0}
        className="w-full rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-50"
      >
        {loading ? "Setting up…" : "Continue"}
      </button>
    </form>
  );
}
