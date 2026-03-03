/**
 * Auth layout — split-screen shell for all unauthenticated pages.
 *
 * Desktop: green brand panel on the left (480px fixed), white form panel on the right.
 * Mobile:  brand panel hidden; form panel fills the full screen.
 *
 * Pages in the (auth) group (login, signup, onboarding) render only their
 * form content — this layout supplies the outer chrome and centering.
 *
 * Left panel uses three explicit sections (top / flex-1 middle / bottom) rather
 * than a single padded container so padding is never ambiguous.
 */

import type { ReactNode } from "react";
import Link from "next/link";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[480px_1fr]">

      {/* ── Left: brand panel ── desktop only ── */}
      <div className="hidden lg:flex lg:flex-col bg-primary">

        {/* Top — wordmark */}
        <div className="px-14 pt-14">
          <Link
            href="/"
            className="font-serif text-2xl font-semibold italic text-primary-foreground"
          >
            Pact
          </Link>
        </div>

        {/* Middle — tagline, vertically centered */}
        <div className="flex flex-1 flex-col justify-center px-14">
          <p className="text-[1.625rem] font-light leading-snug tracking-tight text-primary-foreground/90">
            Contract negotiation<br />
            with institutional memory.
          </p>
          <p className="mt-5 text-sm leading-relaxed text-primary-foreground/45">
            Built for in-house legal teams who<br />
            negotiate the same deals, over and over.
          </p>
        </div>

        {/* Bottom — copyright */}
        <div className="px-14 pb-12">
          <p className="text-xs text-primary-foreground/20">© 2026 Pact</p>
        </div>

      </div>

      {/* ── Right: form panel ── */}
      <div className="flex min-h-screen items-center justify-center bg-white px-8 py-16 lg:min-h-0">
        <div className="w-full max-w-[360px]">

          {/* Mobile-only logo */}
          <Link
            href="/"
            className="mb-10 block font-serif text-xl font-semibold italic text-primary lg:hidden"
          >
            Pact
          </Link>

          {children}
        </div>
      </div>

    </div>
  );
}
