/**
 * POST /api/waitlist — record a waitlist email submission.
 *
 * Public endpoint (no auth required — added to middleware PUBLIC_PREFIXES).
 *
 * Accepts: { email: string }
 * Returns:
 *   201 on success (new email recorded)
 *   200 on duplicate (email already on waitlist — don't reveal this is a dup, same UX)
 *   400 on invalid email
 *   500 on unexpected DB error
 *
 * Uses ON CONFLICT DO NOTHING so duplicate emails are silently ignored,
 * which prevents user enumeration (no way to check if an email is already on the list).
 */

import { NextRequest, NextResponse } from "next/server";
import { db, waitlist } from "@pact/db";
import { sql } from "drizzle-orm";
import { z } from "zod";

const WaitlistSchema = z.object({
  email: z.string().email("Please enter a valid email address.").max(254),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = WaitlistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid email." },
      { status: 400 }
    );
  }

  const { email } = parsed.data;

  try {
    // ON CONFLICT DO NOTHING: if the email is already on the waitlist, no error —
    // just silently succeed. This prevents user enumeration.
    await db
      .insert(waitlist)
      .values({ email: email.toLowerCase() })
      .onConflictDoNothing();

    return NextResponse.json(
      { message: "You're on the waitlist." },
      { status: 201 }
    );
  } catch (err) {
    console.error("[waitlist] DB insert failed:", err);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
