"use client";

/**
 * FAQSection — accordion of common questions.
 *
 * DESIGN.md rules applied:
 * - bg-background section (warm paper)
 * - No border container wrapping the whole accordion — items have bottom-border separators only
 * - Question: font-sans text-sm font-semibold text-foreground
 * - Answer: font-sans text-sm leading-relaxed text-muted-foreground
 * - Toggle icon: "+" rotated 45deg to become "×" — no extra libraries
 * - max-w-3xl centered for readability
 */

import { useState } from "react";

const FAQS = [
  {
    q: "What is Pact?",
    a: "Pact is a contract lifecycle management (CLM) tool built for in-house legal teams at growth-stage companies. It replaces the Google Docs + email attachment workflow with a single canonical document where internal comments are scoped, redlines are tracked, and every negotiation decision becomes institutional memory the AI can reference on future deals.",
  },
  {
    q: "How is Pact different from Google Docs with comments?",
    a: "Google Docs has no concept of internal vs. external comments — one slip and your internal discussion reaches the counterparty. It has no redline tracking with acceptance/rejection, no audit trail of negotiation decisions, and no memory across contracts. Pact enforces visibility at the API layer (not a UI toggle), tracks every redline with full history, and builds a searchable negotiation dataset over time.",
  },
  {
    q: "What does \"institutional memory\" mean?",
    a: "When your team resolves a redline — accepts, rejects, or modifies a clause — Pact stores the clause type, the proposed language, your internal discussion, the final outcome, and who decided. On the next contract with a similar clause, Pact surfaces that history: \"You rejected this mutual indemnity clause 5 times and replaced it with limited-form language.\" No more starting each negotiation from scratch.",
  },
  {
    q: "Can my counterparty ever see my internal comments?",
    a: "No. Internal comment visibility is enforced at the API layer — not a checkbox in the UI. When an external user accesses a share link, the server strips all internal-scoped content before the response is sent. The data is never present in the payload, not merely hidden from the view.",
  },
  {
    q: "What file formats are supported?",
    a: "Currently: .docx import and .docx export. PDF export is on the roadmap. You can also draft contracts from scratch directly in the editor.",
  },
  {
    q: "Does Pact support real-time collaboration?",
    a: "Real-time collaboration (live cursors, presence, simultaneous editing) is on the near-term roadmap. The editor is built on Tiptap + Hocuspocus, which supports real-time CRDT sync — the infrastructure is in place.",
  },
  {
    q: "How is my contract data protected?",
    a: "All data is stored in a dedicated PostgreSQL database with organization-scoped access controls. Internal comment payloads are filtered server-side before any external delivery. We are working toward SOC 2 compliance for teams that require it.",
  },
  {
    q: "When can I get access?",
    a: "Pact is in private early access. We're onboarding a small cohort of in-house legal teams to validate the product before opening broadly. Join the waitlist — we'll reach out directly when your spot is ready.",
  },
  {
    q: "What size legal team is Pact designed for?",
    a: "Primarily in-house legal teams at Series A–C companies with 1–5 person legal functions. We intentionally did not design for law firms or Fortune 500 enterprises in v1. If you're a lean legal team signing a high volume of partner, vendor, or customer agreements, Pact is for you.",
  },
];

export function FAQSection() {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section id="faq" className="bg-background py-[120px] px-6">
      <div className="mx-auto max-w-3xl">

        {/* Header */}
        <div className="mb-16 text-center">
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            FAQ
          </p>
          <h2 className="font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            Common questions
          </h2>
        </div>

        {/* Accordion — no surrounding border, items divided by border-b only */}
        <div>
          {FAQS.map((faq, i) => (
            <div key={i} className="border-b border-border">
              <button
                onClick={() => setOpen(open === i ? null : i)}
                className="flex w-full items-start justify-between gap-6 py-5 text-left"
                aria-expanded={open === i}
              >
                <span className="font-sans text-sm font-semibold text-foreground">
                  {faq.q}
                </span>
                <span
                  className={`mt-0.5 shrink-0 font-sans text-lg font-light text-muted-foreground transition-transform duration-200 ${
                    open === i ? "rotate-45" : ""
                  }`}
                >
                  +
                </span>
              </button>
              <div
                className={`overflow-hidden transition-all duration-300 ease-in-out ${
                  open === i ? "max-h-64 opacity-100" : "max-h-0 opacity-0"
                }`}
              >
                <div className="pb-5">
                  <p className="font-sans text-sm leading-relaxed text-muted-foreground">
                    {faq.a}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
