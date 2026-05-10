/**
 * POST /api/founding-users — record a founding-user signup from the landing page.
 *
 * Public endpoint (added to middleware PUBLIC_PREFIXES).
 *
 * Accepts: { email: string, role?: string }
 * Returns 200 with one of three shapes:
 *   { ok: true,  alreadyRegistered: false, spotsRemaining: number }   — new signup
 *   { ok: true,  alreadyRegistered: true,  spotsRemaining: number }   — duplicate email
 *   { ok: false, full: true,               spotsRemaining: 0      }   — quota hit, no insert
 *   400 on invalid input
 *   500 on unexpected error
 *
 * Race note: between the count check and the insert, another request can fill
 * the last spot. We accept 1-2 over-quota signups in flight for a 50-spot
 * launch — the unique-email constraint still prevents double-counting a user.
 *
 * Why we DO surface alreadyRegistered=true (vs. waitlist's silent dedupe):
 *   This is a deliberate cohort with a paid year promised. Users need to
 *   know if their submission counted, especially since the landing flips to
 *   waitlist mode at quota — they'd otherwise refresh and think they missed
 *   the spot.
 */

import { NextRequest, NextResponse } from "next/server";
import { db, foundingUsers } from "@pact/db";
import { z } from "zod";
import { getSpotsRemaining } from "@/lib/founding-users";

const FoundingUsersSchema = z.object({
  email: z.string().email("Enter a valid email address.").max(254),
  role: z
    .string()
    .max(100, "Role is too long.")
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = FoundingUsersSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase();
  const role = parsed.data.role;

  try {
    const spotsBefore = await getSpotsRemaining();
    if (spotsBefore <= 0) {
      // Quota is exhausted — caller should switch to waitlist mode in the UI.
      return NextResponse.json(
        { ok: false, full: true, spotsRemaining: 0 },
        { status: 200 }
      );
    }

    // onConflictDoNothing returns the inserted row(s); when the email already
    // existed, returning() yields an empty array, which we use as our
    // "already registered" signal without a second query.
    const inserted = await db
      .insert(foundingUsers)
      .values({ email, role: role ?? null })
      .onConflictDoNothing({ target: foundingUsers.email })
      .returning({ id: foundingUsers.id });

    const alreadyRegistered = inserted.length === 0;

    // Re-read remaining after insert so the response carries the live count
    // (the UI uses it to update the eyebrow and helper line in place).
    const spotsRemaining = await getSpotsRemaining();

    return NextResponse.json(
      { ok: true, alreadyRegistered, spotsRemaining },
      { status: 200 }
    );
  } catch (err) {
    console.error("[founding-users] insert failed:", err);
    return NextResponse.json(
      { error: "Something went wrong on our end. Try again in a moment." },
      { status: 500 }
    );
  }
}
