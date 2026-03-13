/**
 * Changelog index page — vertical timeline of product updates.
 *
 * DESIGN.md rules applied:
 * - bg-background (warm paper) base
 * - Lora (font-serif) for page heading + post titles
 * - Inter (font-sans) for body, dates, tags
 * - Three text levels only: text-foreground, text-muted-foreground, text-foreground/30
 * - Category badges: eyebrow label style (text-primary, uppercase, tracking-[0.1em])
 * - Timeline line: border-l border-border — no decorative connector lines
 * - No card-everything — posts breathe on the background
 * - Section spacing: py-[120px], max-w-6xl mx-auto px-6
 */

import type { Metadata } from "next";
import Link from "next/link";
import { LandingNav } from "@/components/landing/LandingNav";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { getPostsGroupedByMonth } from "@/lib/changelog";

export const metadata: Metadata = {
  title: "Changelog — Pact",
  description:
    "Follow our journey building the future of contract negotiation. Feature updates, improvements, and what we're working on.",
  openGraph: {
    title: "Changelog — Pact",
    description:
      "Follow our journey building the future of contract negotiation.",
    type: "website",
  },
};

const CATEGORY_LABELS: Record<string, string> = {
  feature: "Feature",
  improvement: "Improvement",
  infrastructure: "Infrastructure",
};

function formatDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export default function ChangelogPage() {
  const groups = getPostsGroupedByMonth();

  return (
    <div className="min-h-screen bg-background">
      <LandingNav />

      <main className="mx-auto max-w-4xl px-6 py-[120px]">
        {/* Page header */}
        <header className="mb-16">
          <p className="mb-3 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            Changelog
          </p>
          <h1 className="font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            What we&apos;re building
          </h1>
          <p className="mt-6 max-w-xl font-sans text-base leading-[1.7] text-muted-foreground">
            Follow our journey building the future of contract negotiation. Every feature, every
            improvement, documented as we ship.
          </p>
        </header>

        {/* Timeline */}
        {groups.length === 0 ? (
          <p className="font-sans text-sm text-muted-foreground">
            No updates yet. Check back soon.
          </p>
        ) : (
          <div className="space-y-16">
            {groups.map((group) => (
              <section key={group.label}>
                {/* Month label */}
                <h2 className="mb-8 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
                  {group.label}
                </h2>

                {/* Posts in this month */}
                <div className="border-l border-border pl-8 space-y-10">
                  {group.posts.map((post) => (
                    <article key={post.slug} className="relative">
                      {/* Timeline dot */}
                      <div className="absolute -left-[calc(2rem+4.5px)] top-[6px] h-[9px] w-[9px] rounded-full border-2 border-border bg-background" />

                      {/* Date + category */}
                      <div className="mb-2 flex items-center gap-3">
                        <time
                          dateTime={post.date}
                          className="font-sans text-sm text-foreground/30"
                        >
                          {formatDate(post.date)}
                        </time>
                        <span className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
                          {CATEGORY_LABELS[post.category] ?? post.category}
                        </span>
                      </div>

                      {/* Title */}
                      <Link
                        href={`/changelog/${post.slug}`}
                        className="group block"
                      >
                        <h3 className="font-serif text-[22px] font-semibold leading-[1.3] tracking-[-0.01em] text-foreground transition-colors group-hover:text-primary">
                          {post.title}
                        </h3>
                      </Link>

                      {/* Summary */}
                      {post.summary && (
                        <p className="mt-2 max-w-lg font-sans text-sm leading-relaxed text-muted-foreground">
                          {post.summary}
                        </p>
                      )}

                      {/* Read more link */}
                      <Link
                        href={`/changelog/${post.slug}`}
                        className="mt-3 inline-block font-sans text-sm text-muted-foreground transition-colors hover:text-foreground"
                      >
                        Read more &rarr;
                      </Link>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      <LandingFooter />
    </div>
  );
}
