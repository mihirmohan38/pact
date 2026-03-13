/**
 * Individual changelog post page — article layout with MDX rendering.
 *
 * DESIGN.md rules applied:
 * - bg-background (warm paper) base
 * - Lora (font-serif) for title, Inter (font-sans) for body + metadata
 * - max-w-3xl centered for readable line length
 * - Three text levels: text-foreground, text-muted-foreground, text-foreground/30
 * - Category badge: eyebrow label style
 * - Prose styling inherits design system tokens
 * - JSON-LD structured data for SEO (Article + FAQPage if Q&A present)
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import { LandingNav } from "@/components/landing/LandingNav";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { getAllPosts, getPostBySlug } from "@/lib/changelog";

interface PageProps {
  params: Promise<{ slug: string }>;
}

const CATEGORY_LABELS: Record<string, string> = {
  feature: "Feature",
  improvement: "Improvement",
  infrastructure: "Infrastructure",
};

export async function generateStaticParams() {
  const posts = getAllPosts();
  return posts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) return {};

  return {
    title: `${post.title} — Pact Changelog`,
    description: post.summary,
    keywords: post.seoKeywords,
    openGraph: {
      title: post.title,
      description: post.summary,
      type: "article",
      publishedTime: post.date,
    },
  };
}

function formatFullDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default async function ChangelogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = getPostBySlug(slug);
  if (!post) notFound();

  // JSON-LD structured data
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    datePublished: post.date,
    description: post.summary,
    author: {
      "@type": "Organization",
      name: "Pact",
    },
  };

  return (
    <div className="min-h-screen bg-background">
      <LandingNav />

      <main className="mx-auto max-w-3xl px-6 py-[120px]">
        {/* Back link */}
        <Link
          href="/changelog"
          className="mb-10 inline-block font-sans text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          &larr; All updates
        </Link>

        {/* Article header */}
        <header className="mb-12">
          <div className="mb-3 flex items-center gap-3">
            <time
              dateTime={post.date}
              className="font-sans text-sm text-foreground/30"
            >
              {formatFullDate(post.date)}
            </time>
            <span className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
              {CATEGORY_LABELS[post.category] ?? post.category}
            </span>
          </div>

          <h1 className="font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            {post.title}
          </h1>

          {post.summary && (
            <p className="mt-6 font-sans text-base leading-[1.7] text-muted-foreground">
              {post.summary}
            </p>
          )}
        </header>

        {/* MDX content */}
        <article className="changelog-prose">
          <MDXRemote source={post.content} />
        </article>
      </main>

      <LandingFooter />

      {/* Structured data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
    </div>
  );
}
