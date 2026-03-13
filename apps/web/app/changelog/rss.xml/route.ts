/**
 * RSS feed for the changelog.
 *
 * Generates a valid RSS 2.0 XML feed from all changelog posts.
 * Available at /changelog/rss.xml
 */

import { getAllPosts } from "@/lib/changelog";

const SITE_URL = process.env.NEXT_PUBLIC_AUTH_URL ?? "https://pact.dev";

export function GET() {
  const posts = getAllPosts();

  const items = posts
    .map(
      (post) => `    <item>
      <title><![CDATA[${post.title}]]></title>
      <link>${SITE_URL}/changelog/${post.slug}</link>
      <guid isPermaLink="true">${SITE_URL}/changelog/${post.slug}</guid>
      <pubDate>${new Date(post.date + "T00:00:00").toUTCString()}</pubDate>
      <description><![CDATA[${post.summary}]]></description>
      <category>${post.category}</category>
    </item>`
    )
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Pact Changelog</title>
    <link>${SITE_URL}/changelog</link>
    <description>Follow our journey building the future of contract negotiation.</description>
    <language>en-us</language>
    <atom:link href="${SITE_URL}/changelog/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
