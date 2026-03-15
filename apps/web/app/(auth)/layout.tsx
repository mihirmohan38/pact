/**
 * Auth layout — cinematic split-screen shell for login/signup.
 *
 * Desktop: animated brand panel on the left (480px), form panel on the right.
 * Mobile:  brand panel hidden; form panel fills screen with warm paper bg.
 *
 * Left panel enhancements:
 *   - Aurora gradient mesh (forest green + sage blobs drifting) over base green
 *   - Ghost contract text scrolling upward slowly (infinite, subtle)
 *   - Mascot with spring entrance + floating animation
 *   - Shimmer sweep across tagline on load
 *   - Paper grain texture
 *
 * Right panel enhancements:
 *   - Staggered spring entrance for form content
 *   - Paper grain texture (subtle, desktop only)
 *
 * DESIGN.md rules applied:
 *   - font-serif (Lora) on the tagline
 *   - Mascot allowed in auth context (personality framework)
 *   - Warm paper background on mobile
 *   - Warm shadows only
 */

"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Mascot } from "@/components/ui/mascot";

export default function AuthLayout({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // Trigger entrance animations after mount
    const t = setTimeout(() => setMounted(true), 50);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[480px_1fr]">

      {/* ── Left: brand panel ── desktop only ── */}
      <div className="relative hidden overflow-hidden bg-primary lg:flex lg:flex-col">

        {/* Aurora gradient mesh — forest green + sage drifting */}
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div
            className="absolute h-[500px] w-[500px] rounded-full opacity-[0.12] blur-[100px]"
            style={{
              background: "radial-gradient(circle, var(--color-sage) 0%, transparent 70%)",
              animation: "aurora-drift-1 18s ease-in-out infinite",
              top: "-10%",
              right: "-15%",
            }}
          />
          <div
            className="absolute h-[400px] w-[400px] rounded-full opacity-[0.08] blur-[80px]"
            style={{
              background: "radial-gradient(circle, rgba(163, 177, 138, 0.5) 0%, transparent 70%)",
              animation: "aurora-drift-2 22s ease-in-out infinite",
              bottom: "10%",
              left: "-10%",
            }}
          />
          <div
            className="absolute h-[300px] w-[300px] rounded-full opacity-[0.06] blur-[70px]"
            style={{
              background: "radial-gradient(circle, rgba(255, 255, 255, 0.3) 0%, transparent 70%)",
              animation: "aurora-drift-3 25s ease-in-out infinite",
              top: "40%",
              left: "20%",
            }}
          />
        </div>

        {/* Paper/grain texture overlay */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/></filter><rect width='200' height='200' filter='url(%23n)' opacity='0.05'/></svg>")`,
          }}
        />

        {/* Ghost contract text — scrolling upward slowly */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 select-none overflow-hidden"
        >
          <div
            className="px-14"
            style={{
              animation: "auth-text-scroll 60s linear infinite",
            }}
          >
            {/* Repeat twice for seamless loop */}
            {[0, 1].map((i) => (
              <div
                key={i}
                className="font-serif text-[11px] leading-[1.85] text-primary-foreground/[0.04]"
                style={{ paddingTop: i === 0 ? "100vh" : "80px" }}
              >
                <p className="mb-1 font-semibold">&sect; 1. Definitions</p>
                <p className="mb-4">
                  &ldquo;Agreement&rdquo; means this Master Services Agreement together
                  with all Schedules, Exhibits, and amendments.
                  &ldquo;Confidential Information&rdquo; means all non-public information
                  disclosed by either party.
                </p>
                <p className="mb-1 font-semibold">&sect; 2. Services</p>
                <p className="mb-4">
                  Provider shall perform the Services described in each Statement of
                  Work in accordance with the terms of this Agreement and applicable law.
                </p>
                <p className="mb-1 font-semibold">&sect; 3. Payment Terms</p>
                <p className="mb-4">
                  Client shall remit all fees within thirty (30) business days of
                  invoice date. Late payments accrue interest at 1.5% per month.
                </p>
                <p className="mb-1 font-semibold">&sect; 4. Indemnification</p>
                <p className="mb-4">
                  Vendor shall indemnify and hold harmless Client from and against
                  any third-party claims, damages, losses, and expenses arising out of
                  Vendor&rsquo;s material breach or gross negligence.
                </p>
                <p className="mb-1 font-semibold">&sect; 5. Limitation of Liability</p>
                <p className="mb-4">
                  In no event shall either party be liable for any indirect,
                  incidental, special, exemplary, or consequential damages of any kind.
                </p>
                <p className="mb-1 font-semibold">&sect; 6. Term and Termination</p>
                <p className="mb-4">
                  This Agreement shall commence on the Effective Date and continue for
                  twenty-four (24) months unless earlier terminated.
                </p>
                <p className="mb-1 font-semibold">&sect; 7. Governing Law</p>
                <p>
                  This Agreement shall be governed by and construed in accordance with
                  the laws of the jurisdiction specified in the applicable SOW.
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Top — logo with fade-in */}
        <div
          className="relative px-14 pt-14 transition-all duration-700"
          style={{
            opacity: mounted ? 1 : 0,
            transform: mounted ? "translateY(0)" : "translateY(-8px)",
            transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          <Link href="/" className="inline-flex items-center">
            <Image src="/logo-white.png" alt="Pact" width={67} height={26} className="h-[26px] w-auto" priority />
          </Link>
        </div>

        {/* Middle — tagline + mascot, vertically centered */}
        <div className="relative flex flex-1 flex-col justify-center px-14">
          {/* Tagline with shimmer sweep */}
          <div className="relative overflow-hidden">
            <p
              className="font-serif text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-primary-foreground transition-all duration-800"
              style={{
                opacity: mounted ? 1 : 0,
                transform: mounted ? "translateY(0)" : "translateY(16px)",
                filter: mounted ? "blur(0px)" : "blur(3px)",
                transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
                transitionDuration: "800ms",
                transitionDelay: "200ms",
              }}
            >
              Contract negotiation<br />
              with institutional memory.
            </p>
            {/* Shimmer sweep across tagline */}
            <div
              className="pointer-events-none absolute inset-0"
              aria-hidden="true"
              style={{ overflow: "hidden" }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background:
                    "linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.15) 50%, transparent 60%)",
                  animation: "shimmer-sweep 2.5s ease-out 1s 1 both",
                }}
              />
            </div>
          </div>

          {/* Subtitle */}
          <p
            className="mt-5 font-sans text-sm leading-relaxed text-primary-foreground/[0.40] transition-all"
            style={{
              opacity: mounted ? 1 : 0,
              transform: mounted ? "translateY(0)" : "translateY(12px)",
              transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
              transitionDuration: "700ms",
              transitionDelay: "400ms",
            }}
          >
            Stop dreading contracts. Start closing deals.
          </p>

          {/* Contract mascot — spring entrance + float */}
          <div
            className="mt-8 transition-all"
            aria-hidden="true"
            style={{
              opacity: mounted ? 0.25 : 0,
              transform: mounted ? "translateY(0) scale(1)" : "translateY(20px) scale(0.9)",
              transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
              transitionDuration: "800ms",
              transitionDelay: "600ms",
            }}
          >
            <div style={{ animation: "mascot-float 3s ease-in-out infinite" }}>
              <Mascot state="default" size="lg" className="text-primary-foreground" />
            </div>
          </div>
        </div>

        {/* Bottom — copyright */}
        <div className="relative px-14 pb-12">
          <p
            className="font-sans text-xs text-primary-foreground/[0.30] transition-all"
            style={{
              opacity: mounted ? 1 : 0,
              transitionDuration: "600ms",
              transitionDelay: "800ms",
            }}
          >
            &copy; 2026 Pact
          </p>
        </div>

      </div>

      {/* ── Right: form panel ── */}
      <div className="relative flex min-h-screen items-center justify-center bg-background px-8 py-16 lg:min-h-0 lg:bg-white">

        {/* Paper texture overlay — desktop only */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden lg:block"
          style={{
            backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/></filter><rect width='200' height='200' filter='url(%23n)' opacity='0.03'/></svg>")`,
          }}
        />

        <div className="relative w-full max-w-[380px]">

          {/* Mobile-only logo */}
          <Link
            href="/"
            className="mb-10 inline-flex items-center lg:hidden"
            style={{
              opacity: 0,
              animation: "fade-in-up 0.65s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both",
            }}
          >
            <Image src="/logo-black.png" alt="Pact" width={56} height={23} className="h-[23px] w-auto" priority />
          </Link>

          {children}
        </div>
      </div>

    </div>
  );
}
