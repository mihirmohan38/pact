/**
 * Auth layout — split-screen shell for all unauthenticated pages.
 *
 * Desktop: green brand panel on the left (480px fixed), white form panel on the right.
 * Mobile:  brand panel hidden; form panel fills the full screen.
 *
 * Pages in the (auth) group (login, signup, onboarding) render only their
 * form content — this layout supplies the outer chrome and centering.
 *
 * Left panel structure:
 *   - Absolutely positioned ghost contract text (aria-hidden, text-primary-foreground/[0.08])
 *     adds editorial depth without distracting from the tagline. On-brand: the app
 *     is a contract editor, so ghost contract language is the natural depth layer.
 *   - Three explicit sections (top / flex-1 middle / bottom) so padding is unambiguous.
 *
 * DESIGN.md rules applied:
 *   - font-serif (Lora) on the tagline — matches the brand voice
 *   - text-primary-foreground for primary copy, /30 for secondary and copyright
 *   - No opacity soup: only /30 as the secondary level on the green panel
 *   - animate-fade-in-up on the form panel for a polished entrance
 */

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[480px_1fr]">

      {/* ── Left: brand panel ── desktop only ── */}
      <div className="relative hidden lg:flex lg:flex-col bg-primary overflow-hidden">

        {/*
         * Ghost contract text — an ultra-faint excerpt of real MSA language
         * floats behind the tagline, creating editorial depth. aria-hidden so
         * screen readers don't read decorative contract text.
         */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-end overflow-hidden px-14 pb-28 select-none"
        >
          <div className="font-serif text-[11px] leading-[1.85] text-primary-foreground/[0.08]">
            <p className="mb-1 font-semibold">§ 4. Indemnification</p>
            <p>
              Vendor shall indemnify and hold harmless Client from and against
              any third-party claims, damages, losses, and expenses (including
              reasonable attorneys&rsquo; fees) arising out of or related to
              Vendor&rsquo;s material breach of this Agreement or Vendor&rsquo;s
              gross negligence or wilful misconduct.
            </p>
            <p className="mb-1 mt-3 font-semibold">§ 5. Limitation of Liability</p>
            <p>
              In no event shall either party be liable for any indirect,
              incidental, special, exemplary, or consequential damages of any
              kind, including loss of profits, data, or goodwill, arising out of
              or related to this Agreement, even if advised of the possibility
              of such damages.
            </p>
          </div>
        </div>

        {/* Top — logo */}
        <div className="relative px-14 pt-14">
          <Link href="/" className="inline-flex items-center">
            <Image src="/logo-white.png" alt="Pact" width={67} height={26} className="h-[26px] w-auto" priority />
          </Link>
        </div>

        {/* Middle — tagline, vertically centered */}
        <div className="relative flex flex-1 flex-col justify-center px-14">
          {/* font-serif + semibold matches brand voice; Feature H3 scale at display size */}
          <p className="font-serif text-[1.625rem] font-semibold leading-[1.15] tracking-[-0.02em] text-primary-foreground">
            Contract negotiation<br />
            with institutional memory.
          </p>
          <p className="mt-5 font-sans text-sm leading-relaxed text-primary-foreground/30">
            Built for in-house legal teams who<br />
            negotiate the same deals, over and over.
          </p>
        </div>

        {/* Bottom — copyright */}
        <div className="relative px-14 pb-12">
          <p className="font-sans text-xs text-primary-foreground/30">© 2026 Pact</p>
        </div>

      </div>

      {/* ── Right: form panel ── */}
      <div className="flex min-h-screen items-center justify-center bg-white px-8 py-16 lg:min-h-0">
        {/* animate-fade-in-up: defined in globals.css — fires on page load */}
        <div className="animate-fade-in-up w-full max-w-[360px]">

          {/* Mobile-only logo */}
          <Link href="/" className="mb-10 inline-flex items-center lg:hidden">
            <Image src="/logo-black.png" alt="Pact" width={56} height={23} className="h-[23px] w-auto" priority />
          </Link>

          {children}
        </div>
      </div>

    </div>
  );
}
