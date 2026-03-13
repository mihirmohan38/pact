/**
 * Changelog content utilities — reads MDX files from content/changelog/,
 * parses frontmatter, and provides sorted/grouped post data.
 *
 * Posts are statically read at build time via Next.js RSC.
 */

import fs from "fs";
import path from "path";
import matter from "gray-matter";

const CONTENT_DIR = path.join(process.cwd(), "content/changelog");

export type ChangelogCategory = "feature" | "improvement" | "infrastructure";

export interface ChangelogPost {
  slug: string;
  title: string;
  date: string; // ISO date string (YYYY-MM-DD)
  category: ChangelogCategory;
  summary: string;
  seoKeywords: string[];
  personas: string[];
  content: string; // raw MDX/markdown body (no frontmatter)
}

export interface ChangelogGroup {
  label: string; // e.g. "March 2026"
  posts: ChangelogPost[];
}

/**
 * Read and parse a single MDX file into a ChangelogPost.
 */
function parsePost(filename: string): ChangelogPost | null {
  const filePath = path.join(CONTENT_DIR, filename);
  const raw = fs.readFileSync(filePath, "utf-8");
  const { data, content } = matter(raw);

  if (!data.title || !data.date || !data.slug) {
    return null;
  }

  return {
    slug: data.slug,
    title: data.title,
    date: data.date instanceof Date ? data.date.toISOString().split("T")[0]! : String(data.date),
    category: data.category ?? "feature",
    summary: data.summary ?? "",
    seoKeywords: data.seoKeywords ?? [],
    personas: data.personas ?? [],
    content: content.trim(),
  };
}

/**
 * Get all changelog posts, sorted newest-first.
 */
export function getAllPosts(): ChangelogPost[] {
  if (!fs.existsSync(CONTENT_DIR)) {
    return [];
  }

  const files = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith(".mdx") || f.endsWith(".md"));

  const posts = files
    .map(parsePost)
    .filter((p): p is ChangelogPost => p !== null)
    .sort((a, b) => b.date.localeCompare(a.date));

  return posts;
}

/**
 * Get a single post by slug.
 */
export function getPostBySlug(slug: string): ChangelogPost | null {
  const posts = getAllPosts();
  return posts.find((p) => p.slug === slug) ?? null;
}

/**
 * Group posts by month for the timeline layout.
 */
export function getPostsGroupedByMonth(): ChangelogGroup[] {
  const posts = getAllPosts();
  const groups: Map<string, ChangelogPost[]> = new Map();

  for (const post of posts) {
    const date = new Date(post.date + "T00:00:00");
    const label = date.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    if (!groups.has(label)) {
      groups.set(label, []);
    }
    groups.get(label)!.push(post);
  }

  return Array.from(groups.entries()).map(([label, posts]) => ({ label, posts }));
}

/**
 * Get the N most recent posts (for nav badge, landing page, etc.).
 */
export function getRecentPosts(count: number): ChangelogPost[] {
  return getAllPosts().slice(0, count);
}
