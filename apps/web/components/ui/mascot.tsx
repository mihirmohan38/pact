/**
 * Mascot — Pact's contract character in 5 states.
 *
 * A simple document with a face, used in empty states, loading screens,
 * onboarding, and error pages. Never inside the editor or data tables.
 *
 * States:
 *   default   — standing, gentle smile, holding a green pen
 *   searching — leaning right, magnifying glass
 *   thinking  — looking up, lavender thought bubble (AI processing)
 *   success   — squinting happy eyes, green checkmark badge
 *   empty     — arms out (shrug), raised eyebrows, questioning expression
 *
 * Sizes (per DESIGN.md):
 *   sm  = 48px   (inline usage)
 *   md  = 80px   (standard empty states)
 *   lg  = 120px  (product UI max)
 *   xl  = 200px  (landing page max)
 */

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type MascotState =
  | "default"
  | "searching"
  | "thinking"
  | "success"
  | "empty";

export type MascotSize = "sm" | "md" | "lg" | "xl";

const SIZE_MAP: Record<MascotSize, number> = {
  sm: 48,
  md: 80,
  lg: 120,
  xl: 200,
};

interface MascotProps {
  state?: MascotState;
  size?: MascotSize;
  className?: string;
  "aria-hidden"?: boolean;
}

// ── SVG State Renderers ─────────────────────────────────────────────────────

function DefaultState() {
  return (
    <>
      {/* Page body */}
      <path
        d="M8 4 H60 L72 16 V92 C72 94.2 70.2 96 68 96 H12 C9.8 96 8 94.2 8 92 V8 C8 5.8 9.8 4 12 4Z"
        fill="white"
        stroke="#1C1917"
        strokeWidth="1.5"
      />
      {/* Folded corner */}
      <path
        d="M60 4 V12 C60 14.2 61.8 16 64 16 H72"
        fill="#F4F0EB"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Eyes */}
      <circle cx="30" cy="38" r="3" fill="#1C1917" />
      <circle cx="50" cy="38" r="3" fill="#1C1917" />
      {/* Smile */}
      <path
        d="M33 52 Q40 58 47 52"
        stroke="#1C1917"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
      {/* Pen (held at bottom-right) */}
      <line
        x1="62"
        y1="70"
        x2="74"
        y2="58"
        stroke="#1B4332"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="74" cy="58" r="2" fill="#1B4332" />
      {/* Pen tip */}
      <line
        x1="62"
        y1="70"
        x2="60"
        y2="74"
        stroke="#1B4332"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Small arm holding pen */}
      <line
        x1="72"
        y1="60"
        x2="66"
        y2="60"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </>
  );
}

function SearchingState() {
  return (
    <>
      {/* Page body (leaning right) */}
      <g transform="rotate(4, 40, 50)">
        <path
          d="M8 4 H60 L72 16 V92 C72 94.2 70.2 96 68 96 H12 C9.8 96 8 94.2 8 92 V8 C8 5.8 9.8 4 12 4Z"
          fill="white"
          stroke="#1C1917"
          strokeWidth="1.5"
        />
        <path
          d="M60 4 V12 C60 14.2 61.8 16 64 16 H72"
          fill="#F4F0EB"
          stroke="#1C1917"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Eyes (looking right) */}
        <circle cx="32" cy="38" r="3" fill="#1C1917" />
        <circle cx="52" cy="38" r="3" fill="#1C1917" />
        {/* Neutral curious mouth */}
        <path
          d="M34 52 Q40 55 46 52"
          stroke="#1C1917"
          strokeWidth="1.5"
          fill="none"
          strokeLinecap="round"
        />
      </g>
      {/* Magnifying glass */}
      <circle
        cx="68"
        cy="30"
        r="9"
        stroke="#1B4332"
        strokeWidth="2"
        fill="none"
      />
      <line
        x1="63"
        y1="37"
        x2="58"
        y2="44"
        stroke="#1B4332"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </>
  );
}

function ThinkingState() {
  return (
    <>
      {/* Page body */}
      <path
        d="M8 8 H60 L72 20 V92 C72 94.2 70.2 96 68 96 H12 C9.8 96 8 94.2 8 92 V12 C8 9.8 9.8 8 12 8Z"
        fill="white"
        stroke="#1C1917"
        strokeWidth="1.5"
      />
      <path
        d="M60 8 V16 C60 18.2 61.8 20 64 20 H72"
        fill="#F4F0EB"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Eyes (looking up — highlight dots) */}
      <circle cx="30" cy="40" r="2.5" fill="#1C1917" />
      <circle cx="30" cy="37" r="1" fill="white" />
      <circle cx="50" cy="40" r="2.5" fill="#1C1917" />
      <circle cx="50" cy="37" r="1" fill="white" />
      {/* Neutral thinking mouth */}
      <path
        d="M35 56 Q40 54 45 56"
        stroke="#1C1917"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
      {/* Thought bubble (lavender) */}
      <ellipse
        cx="66"
        cy="10"
        rx="12"
        ry="8"
        fill="#EEEDF7"
        stroke="#9B97D4"
        strokeWidth="1"
      />
      {/* Sparkles in bubble */}
      <text x="58" y="13" fontSize="8" fill="#9B97D4">
        {"✨✨✨"}
      </text>
      {/* Small connecting circles */}
      <circle
        cx="58"
        cy="22"
        r="2.5"
        fill="#EEEDF7"
        stroke="#9B97D4"
        strokeWidth="0.8"
      />
      <circle
        cx="54"
        cy="28"
        r="1.5"
        fill="#EEEDF7"
        stroke="#9B97D4"
        strokeWidth="0.8"
      />
    </>
  );
}

function SuccessState() {
  return (
    <>
      {/* Page body */}
      <path
        d="M8 4 H60 L72 16 V92 C72 94.2 70.2 96 68 96 H12 C9.8 96 8 94.2 8 92 V8 C8 5.8 9.8 4 12 4Z"
        fill="white"
        stroke="#1C1917"
        strokeWidth="1.5"
      />
      <path
        d="M60 4 V12 C60 14.2 61.8 16 64 16 H72"
        fill="#F4F0EB"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Happy eyes (slight squint) */}
      <path
        d="M27 37 Q30 34 33 37"
        stroke="#1C1917"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M47 37 Q50 34 53 37"
        stroke="#1C1917"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      {/* Bigger smile */}
      <path
        d="M31 50 Q40 60 49 50"
        stroke="#1C1917"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
      {/* Green checkmark badge */}
      <circle cx="66" cy="10" r="9" fill="#1B4332" />
      <path
        d="M61 10 L64 13 L71 7"
        stroke="white"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  );
}

function EmptyState() {
  return (
    <>
      {/* Page body (centred, arms extend beyond) */}
      <path
        d="M14 4 H54 L66 16 V92 C66 94.2 64.2 96 62 96 H18 C15.8 96 14 94.2 14 92 V8 C14 5.8 15.8 4 18 4Z"
        fill="white"
        stroke="#1C1917"
        strokeWidth="1.5"
      />
      <path
        d="M54 4 V12 C54 14.2 55.8 16 58 16 H66"
        fill="#F4F0EB"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Eyes */}
      <circle cx="32" cy="38" r="3" fill="#1C1917" />
      <circle cx="48" cy="38" r="3" fill="#1C1917" />
      {/* Raised eyebrow dots */}
      <circle cx="32" cy="30" r="1.2" fill="#1C1917" />
      <circle cx="48" cy="30" r="1.2" fill="#1C1917" />
      {/* Slight frown */}
      <path
        d="M35 54 Q40 50 45 54"
        stroke="#1C1917"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
      />
      {/* Arms out (shrug) */}
      <line
        x1="14"
        y1="55"
        x2="4"
        y2="48"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="4"
        y1="48"
        x2="2"
        y2="44"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="66"
        y1="55"
        x2="76"
        y2="48"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="76"
        y1="48"
        x2="78"
        y2="44"
        stroke="#1C1917"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </>
  );
}

// ── State → renderer map ────────────────────────────────────────────────────

const STATE_RENDERERS: Record<MascotState, () => ReactNode> = {
  default: DefaultState,
  searching: SearchingState,
  thinking: ThinkingState,
  success: SuccessState,
  empty: EmptyState,
};

// ── Component ───────────────────────────────────────────────────────────────

export function Mascot({
  state = "default",
  size = "md",
  className,
  "aria-hidden": ariaHidden = true,
}: MascotProps) {
  const px = SIZE_MAP[size];
  const Renderer = STATE_RENDERERS[state];

  return (
    <svg
      width={px}
      height={px * 1.25}
      viewBox="0 0 80 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={ariaHidden}
      className={cn("shrink-0", className)}
    >
      <Renderer />
    </svg>
  );
}
