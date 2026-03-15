"use client";

/**
 * GlowCard — card with cursor-following radial glow effect.
 *
 * Tracks mouse position within the card and renders a radial gradient
 * glow that follows the cursor. Glow color is configurable via the
 * `glowColor` prop to match Pact's personality colors.
 *
 * Uses CSS custom properties for the mouse position — no re-renders
 * on mouse move, just style updates via ref.
 */

import { useRef, useCallback, type ReactNode } from "react";

interface GlowCardProps {
  children: ReactNode;
  /** CSS color for the glow gradient (e.g., "var(--color-lavender)") */
  glowColor?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function GlowCard({
  children,
  glowColor = "var(--primary)",
  className = "",
  style,
}: GlowCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const card = cardRef.current;
      const glow = glowRef.current;
      if (!card || !glow) return;

      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      glow.style.opacity = "1";
      glow.style.background = `radial-gradient(400px circle at ${x}px ${y}px, ${glowColor}20, transparent 60%)`;
    },
    [glowColor]
  );

  const handleMouseLeave = useCallback(() => {
    const glow = glowRef.current;
    if (glow) {
      glow.style.opacity = "0";
    }
  }, []);

  return (
    <div
      ref={cardRef}
      className={`relative overflow-hidden ${className}`}
      style={style}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* Glow layer — sits behind content */}
      <div
        ref={glowRef}
        className="pointer-events-none absolute inset-0 z-0 opacity-0 transition-opacity duration-300"
        aria-hidden="true"
      />
      {/* Content */}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
