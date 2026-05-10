"use client";

/**
 * FounderStoryModal — long-form "why I built this" modal.
 *
 * Built on the shared Radix Dialog primitive (`components/ui/dialog`) so we get:
 * - Focus trap + restore for free
 * - ESC + outside-click close
 * - aria-modal + aria-labelledby wiring (DialogTitle assigns the id)
 * - 200ms scale-95 → 1 + fade enter/exit (defined on DialogContent)
 *
 * DESIGN.md alignment:
 * - Backdrop: bg-black/40 backdrop-blur-[2px] (DialogOverlay default)
 * - Dialog: bg-white rounded-2xl shadow-warm-xl, sized to 560px for body content
 * - Lora 28px title, Inter 16px body at text-secondary, 1.7 line-height
 * - X close in top-right (provided by DialogContent), no other CTAs needed
 */

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

interface FounderStoryModalProps {
  open: boolean;
  onClose: () => void;
}

export function FounderStoryModal({ open, onClose }: FounderStoryModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        // p-8 for body content; default is p-6. Matches modal spec for long-form reads.
        className="sm:max-w-[560px] p-8"
      >
        <DialogTitle
          className="font-serif text-[28px] font-medium leading-[1.2] tracking-[-0.01em] mb-4 pr-8"
          style={{ color: "var(--text-primary)" }}
        >
          Why I built Pact
        </DialogTitle>

        <DialogDescription className="sr-only">
          Founder story explaining why Pact was built.
        </DialogDescription>

        <div
          className="font-sans text-base leading-[1.7] space-y-4"
          style={{ color: "var(--text-secondary)" }}
        >
          <p>
            I&rsquo;ve led 40+ contract negotiations with companies like BlackRock and Google, and I&rsquo;ve tried most of the tools out there. I still ended up doing most of the review manually.
          </p>
          <p>
            ChatGPT feels useless on contracts. Not because the answers are wrong, but because by the time you&rsquo;ve copy-pasted the third clause into a new tab, you&rsquo;ve lost the thread. It can&rsquo;t tell which redlines from the counterparty actually matter, or whether something quietly changed between versions. So you go clause by clause through the whole document, every time.
          </p>
          <p>
            I built Pact to fix this for myself. ChatGPT inside the contract &mdash; comparing versions, reading open and resolved comments, knowing what the team decided last time. I review faster because I&rsquo;m looking at the 20% that actually matters, and suggesting changes inline without opening any tabs.
          </p>
          <p>
            Pact is free while I&rsquo;m building it. The first 20 people who use it on a real contract and give me 20 minutes of feedback get a free year, and I&rsquo;ll build features for their workflow.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
