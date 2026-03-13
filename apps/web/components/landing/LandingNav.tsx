/**
 * LandingNav — sticky top navigation for the public landing page.
 *
 * DESIGN.md rules applied:
 * - Logo: font-serif italic, text-primary only
 * - Nav items: font-sans text-sm, text-muted-foreground — no opacity shortcuts
 * - One primary CTA button (green fill)
 * - Transparent until scroll — border-b visible always (not shown on scroll)
 * - No extra decorative elements
 */

import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function LandingNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">

        {/* Logo */}
        <Link href="/" className="flex items-center">
          <Image src="/logo-black.png" alt="Pact" width={56} height={23} className="h-[23px] w-auto" priority />
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-8 md:flex">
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
            className="relative font-sans text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Changelog
            <span className="absolute -right-2 -top-0.5 h-1.5 w-1.5 rounded-full bg-primary" />
          </Link>
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-4">
          <Link
            href="/login"
            className="hidden font-sans text-sm text-muted-foreground transition-colors hover:text-foreground md:block"
          >
            Sign in
          </Link>
          <Button
            asChild
            size="sm"
            className="bg-primary font-sans text-sm font-medium text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.98]"
          >
            <a href="#waitlist">Get early access</a>
          </Button>
        </div>

      </div>
    </header>
  );
}
