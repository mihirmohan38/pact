import { describe, it, expect } from "vitest";
import { hasFeature, enableFeature, disableFeature } from "@/lib/feature-flags";

describe("hasFeature", () => {
  it("returns false when features is null", () => {
    expect(hasFeature(null, "comments")).toBe(false);
  });

  it("returns false when features is undefined", () => {
    expect(hasFeature(undefined, "comments")).toBe(false);
  });

  it("returns false when features is empty object", () => {
    expect(hasFeature({}, "comments")).toBe(false);
  });

  it("returns false when flag is explicitly false", () => {
    expect(hasFeature({ comments: false }, "comments")).toBe(false);
  });

  it("returns true when flag is explicitly true", () => {
    expect(hasFeature({ comments: true }, "comments")).toBe(true);
  });

  it("returns false for a different flag that is enabled", () => {
    expect(hasFeature({ redlines: true }, "comments")).toBe(false);
  });

  it("is not affected by other enabled flags", () => {
    const features = { sharing: true, comments: true, redlines: false };
    expect(hasFeature(features, "redlines")).toBe(false);
    expect(hasFeature(features, "comments")).toBe(true);
  });
});

describe("enableFeature", () => {
  it("enables a flag on an empty features object", () => {
    expect(enableFeature({}, "comments")).toEqual({ comments: true });
  });

  it("does not mutate the original object", () => {
    const original = { sharing: true };
    const updated = enableFeature(original, "comments");
    expect(original).toEqual({ sharing: true });
    expect(updated).toEqual({ sharing: true, comments: true });
  });
});

describe("disableFeature", () => {
  it("disables a currently enabled flag", () => {
    expect(disableFeature({ comments: true }, "comments")).toEqual({ comments: false });
  });

  it("does not mutate the original object", () => {
    const original = { comments: true };
    const updated = disableFeature(original, "comments");
    expect(original).toEqual({ comments: true });
    expect(updated).toEqual({ comments: false });
  });
});
