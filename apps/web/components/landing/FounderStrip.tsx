"use client";

/**
 * FounderStrip — single-row founder credibility strip.
 *
 * No card. No border. Just a typography row on bg-surface that carries
 * the founder's face, name, credentials, and a link to the long-form story.
 *
 * Layout (left → right):
 *   1. 64px avatar (initials fallback — no founder photo in /public yet)
 *   2. Text block: line-1 name + title (14px primary), line-2 credentials (13px secondary)
 *   3. Right-aligned ghost button "Why I built this →" — opens FounderStoryModal
 *
 * DESIGN.md alignment:
 * - bg-surface section, py-12, max-w-4xl container
 * - 4-tier text hierarchy → primary + secondary + tertiary (only the link uses tertiary)
 * - Warm shadows only (no shadow on this strip — it's flat by design)
 * - ScrollReveal entrance, matching the rest of the landing page
 */

import { useState } from "react";
import { ScrollReveal } from "@/components/landing/ScrollReveal";
import { FounderStoryModal } from "@/components/landing/FounderStoryModal";

export function FounderStrip() {
  const [open, setOpen] = useState(false);

  return (
    <section
      className="px-6 py-12"
      style={{ backgroundColor: "var(--bg-surface)" }}
    >
      <ScrollReveal className="mx-auto max-w-4xl">
        <div
          className="reveal-item flex flex-row items-center gap-6 flex-wrap"
          style={{ animationDelay: "0ms" }}
        >
          {/* Avatar — initials fallback. Swap to next/image when /founder.jpg lands. */}
          <div
            aria-hidden="true"
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: "var(--color-sage-light)",
              color: "var(--text-primary)",
              fontFamily: "var(--font-inter), sans-serif",
              fontSize: "22px",
              fontWeight: 500,
              letterSpacing: "0.01em",
            }}
          >
            M
          </div>

          {/* Text block — name + credentials stacked */}
          <div className="flex-1 min-w-[200px]">
            <p
              className="font-sans text-sm font-medium"
              style={{ color: "var(--text-primary)" }}
            >
              Mihir, founder
            </p>
            <p
              className="font-sans text-[13px] leading-[1.7] mt-0.5"
              style={{ color: "var(--text-secondary)" }}
            >
              Led 40+ contract negotiations with companies like BlackRock and Google. Still did most of the review by hand.
            </p>
          </div>

          {/* Ghost link — opens modal. <button> because it's a UI trigger, not a navigation. */}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="font-sans text-[13px] text-[var(--text-tertiary)] underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:underline"
          >
            Why I built this →
          </button>
        </div>
      </ScrollReveal>

      <FounderStoryModal open={open} onClose={() => setOpen(false)} />
    </section>
  );
}
