/**
 * LandingFooter — minimal footer.
 *
 * DESIGN.md rules applied:
 * - bg-background (warm paper) — consistent with the page base
 * - border-t border-border only separator
 * - Wordmark: font-serif italic text-primary
 * - All links: text-muted-foreground hover:text-foreground — no green on links
 * - Copyright: text-foreground/30
 * - No social icons, no newsletter, no extra decoration
 */

import Image from "next/image";
import Link from "next/link";

export function LandingFooter() {
  return (
    <footer className="border-t border-border bg-background px-6 py-14">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-10 md:flex-row md:items-start md:justify-between">

          {/* Wordmark + tagline */}
          <div>
            <Link href="/" className="inline-flex items-center">
              <Image src="/logo-black.png" alt="Pact" width={56} height={23} className="h-[23px] w-auto" />
            </Link>
            <p className="mt-2 font-sans text-sm text-muted-foreground">
              Contract negotiation with institutional memory.
            </p>
          </div>

          {/* Navigation */}
          <nav className="flex flex-wrap gap-x-10 gap-y-3">
            {[
              { label: "Features", href: "#features" },
              { label: "FAQ", href: "#faq" },
            ].map(({ label, href }) => (
              <a
                key={label}
                href={href}
                className="font-sans text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </a>
            ))}
            <Link
              href="/changelog"
              className="font-sans text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Changelog
            </Link>
            <Link
              href="/login"
              className="font-sans text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Sign in
            </Link>
          </nav>

        </div>

        {/* Bottom bar */}
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-border pt-8 md:flex-row md:items-center">
          <p className="font-sans text-xs text-foreground/30">
            © {new Date().getFullYear()} Pact. All rights reserved.
          </p>
          <div className="flex gap-8">
            {["Privacy Policy", "Terms of Service"].map((label) => (
              <a
                key={label}
                href="#"
                className="font-sans text-xs text-foreground/30 transition-colors hover:text-foreground/60"
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
