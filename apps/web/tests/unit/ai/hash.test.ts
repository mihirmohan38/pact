// apps/web/tests/unit/ai/hash.test.ts
//
// Unit tests for content hash determinism.
// Critical property: same inputs MUST always produce the same hash,
// and different inputs MUST produce different hashes.

import { describe, it, expect } from "vitest";
import { computeDocVersion } from "../../../lib/ai/hash";
import type { JSONContent } from "@tiptap/core";

const sampleDoc: JSONContent = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "Hello world" }],
    },
  ],
};

const sampleRedlines = [
  { id: "aaa-111", status: "pending" },
  { id: "bbb-222", status: "accepted" },
];

describe("computeDocVersion", () => {
  it("returns a 16-character hex string", () => {
    const hash = computeDocVersion(sampleDoc, sampleRedlines);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hash.length).toBe(16);
  });

  it("is deterministic — same inputs produce same hash", () => {
    const hash1 = computeDocVersion(sampleDoc, sampleRedlines);
    const hash2 = computeDocVersion(sampleDoc, sampleRedlines);
    expect(hash1).toBe(hash2);
  });

  it("is deterministic regardless of redline array order", () => {
    const reversed = [...sampleRedlines].reverse();
    const hash1 = computeDocVersion(sampleDoc, sampleRedlines);
    const hash2 = computeDocVersion(sampleDoc, reversed);
    expect(hash1).toBe(hash2);
  });

  it("changes when document content changes", () => {
    const modifiedDoc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Hello world modified" }],
        },
      ],
    };
    const hash1 = computeDocVersion(sampleDoc, sampleRedlines);
    const hash2 = computeDocVersion(modifiedDoc, sampleRedlines);
    expect(hash1).not.toBe(hash2);
  });

  it("changes when a redline status changes", () => {
    const modifiedRedlines = [
      { id: "aaa-111", status: "pending" },
      { id: "bbb-222", status: "rejected" },
    ];
    const hash1 = computeDocVersion(sampleDoc, sampleRedlines);
    const hash2 = computeDocVersion(sampleDoc, modifiedRedlines);
    expect(hash1).not.toBe(hash2);
  });

  it("changes when a redline is added", () => {
    const moreRedlines = [
      ...sampleRedlines,
      { id: "ccc-333", status: "pending" },
    ];
    const hash1 = computeDocVersion(sampleDoc, sampleRedlines);
    const hash2 = computeDocVersion(sampleDoc, moreRedlines);
    expect(hash1).not.toBe(hash2);
  });

  it("handles empty redlines array", () => {
    const hash = computeDocVersion(sampleDoc, []);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("handles minimal document", () => {
    const minDoc: JSONContent = { type: "doc" };
    const hash = computeDocVersion(minDoc, []);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("different documents with same redlines produce different hashes", () => {
    const doc2: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Different content" }],
        },
      ],
    };
    const hash1 = computeDocVersion(sampleDoc, sampleRedlines);
    const hash2 = computeDocVersion(doc2, sampleRedlines);
    expect(hash1).not.toBe(hash2);
  });
});
