/**
 * GET /api/founding-users/spots — public count of remaining founding spots.
 *
 * Returns: { spotsRemaining: number }
 *
 * The landing-page CTA reads this on mount to render the eyebrow ("FOUNDING
 * USERS · {N} SPOTS LEFT") and the helper line. Cached for 60s at the CDN to
 * absorb load on launch — a stale count is fine (worst case the user sees a
 * spot count that's off by a few; the POST route returns the live count
 * along with each successful submission).
 */

import { NextResponse } from "next/server";
import { getSpotsRemaining } from "@/lib/founding-users";

export async function GET() {
  try {
    const spotsRemaining = await getSpotsRemaining();
    return NextResponse.json(
      { spotsRemaining },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      }
    );
  } catch (err) {
    console.error("[founding-users/spots] count failed:", err);
    // Don't leak the count to a 500. The form reads "—" and stays usable.
    return NextResponse.json(
      { error: "Could not load spots." },
      { status: 500 }
    );
  }
}
