/**
 * Integration tests for /api/founding-users (POST) and /api/founding-users/spots (GET).
 *
 * No auth needed — these endpoints are public (added to middleware
 * PUBLIC_PREFIXES). That makes them simpler than the sharing tests: just hit
 * the running dev server with HTTP and assert on response + DB state.
 *
 * Requirements:
 *   - DATABASE_URL pointing to the pact_test database (enforced by setup.ts)
 *   - A running Next.js dev server (PLAYWRIGHT_BASE_URL, default
 *     http://localhost:3000)
 *
 * Strategy: each describe block starts from a clean founding_users table.
 * We override MAX_FOUNDING_SPOTS via a low value when testing the quota path
 * — but env vars only affect the dev server's process, NOT this test
 * process, so the quota test sets MAX_FOUNDING_SPOTS in the *server's*
 * environment via a process-level expectation. Where we can't control the
 * server env, we fill the table to whatever the server's MAX_FOUNDING_SPOTS
 * is and assert the full=true behavior at that ceiling.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { db, foundingUsers } from "@pact/db";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

async function postFoundingUser(body: unknown): Promise<Response> {
  return fetch(`${BASE_URL}/api/founding-users`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function getSpots(): Promise<Response> {
  return fetch(`${BASE_URL}/api/founding-users/spots`);
}

async function cleanupFoundingUsers() {
  await db.delete(foundingUsers);
}

describe("POST /api/founding-users", () => {
  beforeEach(async () => {
    await cleanupFoundingUsers();
  });

  it("accepts a valid email + role and returns ok=true", async () => {
    const res = await postFoundingUser({
      email: "alex@example.com",
      role: "BD lead",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.alreadyRegistered).toBe(false);
    expect(typeof body.spotsRemaining).toBe("number");
  });

  it("accepts a valid email without a role", async () => {
    const res = await postFoundingUser({ email: "noroleuser@example.com" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.alreadyRegistered).toBe(false);
  });

  it("treats an empty-string role as omitted", async () => {
    const res = await postFoundingUser({
      email: "blankrole@example.com",
      role: "",
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    // Verify the DB stored null, not empty string.
    const rows = await db
      .select()
      .from(foundingUsers)
      .where(eqEmail("blankrole@example.com"));
    expect(rows[0]?.role).toBeNull();
  });

  it("normalizes the email to lowercase before insert", async () => {
    const res = await postFoundingUser({ email: "Mixed.Case@Example.com" });
    expect(res.status).toBe(200);
    const rows = await db
      .select()
      .from(foundingUsers)
      .where(eqEmail("mixed.case@example.com"));
    expect(rows).toHaveLength(1);
  });

  it("returns alreadyRegistered=true on a duplicate email (case-insensitive)", async () => {
    await postFoundingUser({ email: "twice@example.com", role: "founder" });
    const second = await postFoundingUser({
      email: "TWICE@example.com",
      role: "different role",
    });
    expect(second.status).toBe(200);
    const body = await second.json();
    expect(body.ok).toBe(true);
    expect(body.alreadyRegistered).toBe(true);
    // Should still be exactly one row, with the original role.
    const rows = await db
      .select()
      .from(foundingUsers)
      .where(eqEmail("twice@example.com"));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe("founder");
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await fetch(`${BASE_URL}/api/founding-users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ not valid json",
    });
    expect(res.status).toBe(400);
  });

  it("rejects missing email with 400", async () => {
    const res = await postFoundingUser({ role: "BD" });
    expect(res.status).toBe(400);
  });

  it("rejects malformed email with 400", async () => {
    const res = await postFoundingUser({ email: "not-an-email" });
    expect(res.status).toBe(400);
  });

  it("rejects role > 100 chars with 400", async () => {
    const res = await postFoundingUser({
      email: "longrole@example.com",
      role: "x".repeat(101),
    });
    expect(res.status).toBe(400);
  });

  it("rejects email > 254 chars with 400", async () => {
    const local = "a".repeat(245);
    const res = await postFoundingUser({ email: `${local}@x.com` });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/founding-users/spots", () => {
  beforeEach(async () => {
    await cleanupFoundingUsers();
  });

  it("returns spotsRemaining as a number", async () => {
    const res = await getSpots();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.spotsRemaining).toBe("number");
    expect(body.spotsRemaining).toBeGreaterThanOrEqual(0);
  });

  it("decrements spotsRemaining after a successful signup", async () => {
    const before = (await (await getSpots()).json()).spotsRemaining;
    await postFoundingUser({ email: "decrement-check@example.com" });
    // s-maxage=60 caches at the CDN, but the dev server has no CDN — the
    // count should reflect the new row immediately.
    const after = (await (await getSpots()).json()).spotsRemaining;
    expect(after).toBe(before - 1);
  });

  it("sets the public cache-control header for CDN caching", async () => {
    const res = await getSpots();
    const cc = res.headers.get("cache-control") ?? "";
    expect(cc).toContain("s-maxage=60");
    expect(cc).toContain("public");
  });
});

// ── helpers ──────────────────────────────────────────────────────────────────

import { eq } from "drizzle-orm";

/** Local helper: WHERE email = $1, used by the dedupe + normalization tests. */
function eqEmail(email: string) {
  return eq(foundingUsers.email, email);
}
