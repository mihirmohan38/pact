"use client";

/**
 * FAQSection — clean accordion with scale-in staggered entrance.
 *
 * Motion enhancements:
 * - Accordion items stagger in with scale-fade (not uniform fade-up)
 * - Chevron rotates with spring easing on open/close
 * - Answer content slides in with decelerate easing
 *
 * DESIGN.md rules applied:
 * - bg-background section (warm paper)
 * - Eyebrow: 11px uppercase text-primary
 * - H2: Lora 48px, text-primary
 * - max-w-3xl centered
 * - Accordion items: border-b border-stone-200/60
 * - Question: Inter 15px font-semibold text-primary
 * - Answer: Inter 14px text-secondary leading-relaxed
 * - Toggle: chevron SVG rotating 180deg
 * - Transition: 300ms grid-rows
 * - py-[120px]
 */

import { useState } from "react";
import { ScrollReveal } from "@/components/landing/ScrollReveal";

const FAQS = [
  {
    q: "What is Pact?",
    a: "Pact is where your team negotiates contracts. Drop in a .docx, get AI clause-by-clause review, collaborate with internal comments your counterparty never sees, share a link for redlines, and build a negotiation memory that makes every future deal faster.",
  },
  {
    q: "I already use ChatGPT to review contracts. How is this different?",
    a: "ChatGPT gives you a disconnected list of red flags you have to mentally map back to a 40-page contract. Pact\u2019s findings are anchored to the exact clause \u2014 you see the risk right where the text is. It explains each clause in plain English, suggests specific replacement language, and lets you apply changes as tracked redlines in one click. Plus it remembers how your team handled similar clauses across all your past contracts.",
  },
  {
    q: "Can my counterparty ever see my internal comments?",
    a: "No. This is enforced at the server, not a UI toggle. When a counterparty accesses a shared contract, the server strips all internal-scoped content before the response is sent. The data is physically absent from the payload \u2014 not hidden in the UI, absent from the API response entirely.",
  },
  {
    q: "I\u2019m not a lawyer. Can I still use Pact?",
    a: "Pact is built for exactly this. Commercial teams, partnerships leads, founders \u2014 anyone who deals with contracts but doesn\u2019t speak legalese. The AI explains every clause in plain English, flags the risks that matter to your business, and tells you what\u2019s normal vs. what\u2019s unusual. You still make the decisions; Pact gives you the confidence to make them.",
  },
  {
    q: "We only have 1\u20132 people on our legal team. Is this overkill?",
    a: "It\u2019s the opposite \u2014 Pact is specifically designed for teams of 1\u20135. When you don\u2019t have a 30-person legal department, every hour counts. The AI does a first-pass review before you open the contract. Internal stakeholders get notified on the specific clauses they need to review. Your playbook builds itself instead of living in someone\u2019s head.",
  },
  {
    q: "What about security and data privacy?",
    a: "All data is stored in a dedicated PostgreSQL database with organization-scoped access controls. Internal comments are filtered server-side before any external delivery. Contract data is used for your AI review only \u2014 never for model training. We are working toward SOC 2 compliance.",
  },
  {
    q: "What does it cost?",
    a: "Pact is free while we\u2019re building in public. We\u2019re working closely with early teams to get the product right before introducing pricing. If you\u2019re using it now, you\u2019re shaping what it becomes.",
  },
];

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      className="shrink-0"
      style={{
        color: "var(--text-tertiary)",
        transform: open ? "rotate(180deg)" : "rotate(0deg)",
        transition: "transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1)",
      }}
      aria-hidden="true"
    >
      <path
        d="M5 7.5L10 12.5L15 7.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FAQSection() {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section id="faq" className="bg-background px-6 py-[120px]">
      <ScrollReveal className="mx-auto max-w-3xl">
        {/* Header */}
        <div className="mb-16 text-center">
          <p
            className="reveal-item mb-3 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary"
            style={{ animationDelay: "0ms" }}
          >
            FAQ
          </p>
          <h2
            className="reveal-item font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-[var(--text-primary)]"
            style={{ animationDelay: "80ms" }}
          >
            Common questions
          </h2>
        </div>

        {/* Accordion — scale-in stagger */}
        <div>
          {FAQS.map((faq, i) => {
            const isOpen = open === i;
            return (
              <div
                key={i}
                className="reveal-scale border-b border-stone-200/60"
                style={{ animationDelay: `${160 + i * 60}ms` }}
              >
                <button
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="-mx-3 flex w-[calc(100%+24px)] items-center justify-between gap-6 rounded-lg px-3 py-5 text-left transition-colors duration-150 hover:bg-white/60"
                  aria-expanded={isOpen}
                >
                  <span className="font-sans text-[15px] font-semibold text-[var(--text-primary)]">
                    {faq.q}
                  </span>
                  <ChevronIcon open={isOpen} />
                </button>
                <div
                  className="grid transition-all duration-300"
                  style={{
                    gridTemplateRows: isOpen ? "1fr" : "0fr",
                    opacity: isOpen ? 1 : 0,
                    transitionTimingFunction:
                      "cubic-bezier(0.16, 1, 0.3, 1)",
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="px-3 pb-5">
                      <p className="font-sans text-sm leading-relaxed text-[var(--text-secondary)]">
                        {faq.a}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </ScrollReveal>
    </section>
  );
}
