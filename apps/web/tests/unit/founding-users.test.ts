/**
 * Unit tests for founding-users helpers.
 *
 * Pure functions only — no DB. The DB-backed `getSpotsRemaining()` is
 * exercised in tests/integration/founding-users.test.ts.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { getMaxFoundingSpots } from "@/lib/founding-users";

describe("getMaxFoundingSpots", () => {
  const ORIGINAL = process.env.MAX_FOUNDING_SPOTS;

  beforeEach(() => {
    delete process.env.MAX_FOUNDING_SPOTS;
  });

  afterEach(() => {
    if (ORIGINAL === undefined) {
      delete process.env.MAX_FOUNDING_SPOTS;
    } else {
      process.env.MAX_FOUNDING_SPOTS = ORIGINAL;
    }
  });

  it("falls back to 20 when the env var is unset", () => {
    expect(getMaxFoundingSpots()).toBe(20);
  });

  it("parses a positive integer from the env var", () => {
    process.env.MAX_FOUNDING_SPOTS = "75";
    expect(getMaxFoundingSpots()).toBe(75);
  });

  it("falls back to 20 when the env var is a non-numeric string", () => {
    process.env.MAX_FOUNDING_SPOTS = "twenty";
    expect(getMaxFoundingSpots()).toBe(20);
  });

  it("falls back to 20 when the env var is zero or negative", () => {
    process.env.MAX_FOUNDING_SPOTS = "0";
    expect(getMaxFoundingSpots()).toBe(20);
    process.env.MAX_FOUNDING_SPOTS = "-5";
    expect(getMaxFoundingSpots()).toBe(20);
  });

  it("falls back to 20 when the env var is an empty string", () => {
    process.env.MAX_FOUNDING_SPOTS = "";
    expect(getMaxFoundingSpots()).toBe(20);
  });

  it("truncates a decimal to its integer part (parseInt behavior)", () => {
    process.env.MAX_FOUNDING_SPOTS = "12.7";
    expect(getMaxFoundingSpots()).toBe(12);
  });
});
