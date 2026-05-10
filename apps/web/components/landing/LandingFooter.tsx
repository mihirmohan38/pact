/**
 * LandingFooter — clean three-column footer with one Caveat personality moment.
 *
 * Server component — no interactivity needed.
 *
 * DESIGN.md rules applied:
 * - bg-background (warm paper), border-t border-border-default
 * - py-16
 * - Three-column layout: logo+tagline | nav links | personality line
 * - Links: Inter 14px, tertiary text, hover: primary text, 150ms transition
 * - Section headers: Inter 11px uppercase tracked, secondary text, no dots
 * - Bottom bar: copyright left + legal links right
 * - The ONE Caveat moment on the entire page: "Built with coffee and spite for bad contracts"
 * - Caveat line: text-lg, tertiary color, feels like a signature
 * - No mascot SVG, no colored dots before section headers
 */

import Image from "next/image";
import Link from "next/link";

const NAV_SECTIONS = [
  {
    title: "Product",
    links: [
      { label: "What you get", href: "#what-you-get" },
      { label: "For BD teams", href: "#beat-today" },
      { label: "Founding users", href: "#founding-users" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "FAQ", href: "#faq" },
      { label: "Changelog", href: "/changelog", isRoute: true },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Sign in", href: "/login", isRoute: true },
    ],
  },
];

export function LandingFooter() {
  return (
    <footer className="border-t border-[var(--border-default)] bg-background px-6 py-16">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-10 md:flex-row md:items-start md:justify-between">

          {/* Left — Logo + tagline */}
          <div className="shrink-0">
            <Link href="/" className="inline-flex items-center">
              <Image
                src="/logo-black.png"
                alt="Pact"
                width={56}
                height={23}
                className="h-[23px] w-auto"
              />
            </Link>
            <p className="mt-2 font-sans text-sm text-[var(--text-secondary)]">
              Stop dreading contracts.
            </p>
          </div>

          {/* Middle — Navigation */}
          <nav className="flex flex-wrap gap-x-12 gap-y-8">
            {NAV_SECTIONS.map((section) => (
              <div key={section.title}>
                <p className="mb-3 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-secondary)]">
                  {section.title}
                </p>
                <ul className="space-y-2">
                  {section.links.map((link) => (
                    <li key={link.label}>
                      {"isRoute" in link && link.isRoute ? (
                        <Link
                          href={link.href}
                          className="font-sans text-sm text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)]"
                        >
                          {link.label}
                        </Link>
                      ) : (
                        <a
                          href={link.href}
                          className="font-sans text-sm text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)]"
                        >
                          {link.label}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          {/* Right — The ONE Caveat personality moment */}
          <div className="md:text-right">
            <p
              className="text-lg text-[var(--text-tertiary)]"
              style={{ fontFamily: "var(--font-caveat, Caveat, cursive)" }}
            >
              Built with coffee and spite
              <br />
              for bad contracts.
            </p>
          </div>

        </div>

        {/* Bottom bar */}
        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-[var(--border-default)] pt-8 md:flex-row md:items-center">
          <p className="font-sans text-xs text-[var(--text-quaternary)]">
            &copy; {new Date().getFullYear()} Pact. All rights reserved.
          </p>
          <div className="flex gap-8">
            {["Privacy Policy", "Terms of Service"].map((label) => (
              <a
                key={label}
                href="#"
                className="font-sans text-xs text-[var(--text-quaternary)] transition-colors duration-150 hover:text-[var(--text-tertiary)]"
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
