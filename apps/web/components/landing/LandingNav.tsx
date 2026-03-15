/**
 * LandingNav — sticky top navigation for the public landing page.
 *
 * DESIGN.md rules applied:
 * - Logo: existing /logo-black.png image
 * - Nav items: font-sans text-sm, text-secondary — 4-tier text hierarchy
 * - One primary CTA button (green fill) with action verb per voice guide
 * - Ghost "Sign in" link
 * - Sticky with backdrop-blur and paper background at 95% opacity
 * - Warm bottom shadow on scroll (via JS scroll listener)
 * - Height: h-16 for breathing room
 * - Transitions: 150ms ease-out per design system
 */

"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";

const NAV_LINKS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "For Legal", href: "#for-legal" },
  { label: "For Teams", href: "#for-teams" },
  { label: "FAQ", href: "#faq" },
];

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 8);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur-sm transition-shadow duration-150 ease-out"
      style={{
        boxShadow: scrolled
          ? "0 4px 12px rgba(120, 100, 80, 0.10)"
          : "none",
      }}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">

        {/* Logo */}
        <Link href="/" className="flex items-center">
          <Image
            src="/logo-black.png"
            alt="Pact"
            width={56}
            height={23}
            className="h-[23px] w-auto"
            priority
          />
        </Link>

        {/* Desktop nav links */}
        <nav className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map(({ label, href }) => (
            <a
              key={label}
              href={href}
              className="font-sans text-sm transition-colors duration-150 ease-out hover:text-foreground"
              style={{ color: "var(--text-secondary)" }}
            >
              {label}
            </a>
          ))}

          {/* Changelog with green activity dot */}
          <Link
            href="/changelog"
            className="relative font-sans text-sm transition-colors duration-150 ease-out hover:text-foreground"
            style={{ color: "var(--text-secondary)" }}
          >
            Changelog
            <span
              className="absolute -right-2 -top-0.5 h-1.5 w-1.5 rounded-full bg-primary"
              style={{ animation: "changelog-pulse 3s ease-in-out infinite" }}
            />
          </Link>
        </nav>

        {/* Right side: Sign in (ghost) + primary CTA */}
        <div className="flex items-center gap-4">
          <Link
            href="/login"
            className="hidden font-sans text-sm transition-colors duration-150 ease-out hover:text-foreground hover:underline md:block"
            style={{ color: "var(--text-secondary)" }}
          >
            Sign in
          </Link>
          <Button
            asChild
            size="sm"
            className="bg-primary font-sans text-sm font-medium text-primary-foreground transition-all duration-150 ease-out hover:bg-primary/90 active:scale-[0.98]"
            style={{ animation: "cta-attention 2s ease-out 2s 1 both" }}
          >
            <Link href="/login">Review your first contract</Link>
          </Button>
        </div>

      </div>
    </header>
  );
}
