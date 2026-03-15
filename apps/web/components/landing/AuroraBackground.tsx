"use client";

/**
 * AuroraBackground — slowly morphing mesh gradient for the hero section.
 *
 * Uses CSS-only animated radial gradients with Pact's warm design tokens:
 * forest green, sage, warm paper tones. Muted and professional — not candy.
 *
 * Three gradient blobs drift on independent timing loops, creating an organic
 * living surface that feels crafted, not decorative.
 */

export function AuroraBackground() {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden="true"
    >
      {/* Blob 1: deep forest green — anchored top-right */}
      <div
        className="aurora-blob absolute h-[600px] w-[600px] rounded-full opacity-[0.07] blur-[100px]"
        style={{
          background:
            "radial-gradient(circle, var(--primary) 0%, transparent 70%)",
          animation: "aurora-drift-1 18s ease-in-out infinite",
          top: "-10%",
          right: "-5%",
        }}
      />

      {/* Blob 2: sage — anchored center-left */}
      <div
        className="aurora-blob absolute h-[500px] w-[500px] rounded-full opacity-[0.09] blur-[90px]"
        style={{
          background:
            "radial-gradient(circle, var(--color-sage) 0%, transparent 70%)",
          animation: "aurora-drift-2 22s ease-in-out infinite",
          top: "20%",
          left: "-8%",
        }}
      />

      {/* Blob 3: warm stone — anchored bottom-center */}
      <div
        className="aurora-blob absolute h-[450px] w-[450px] rounded-full opacity-[0.06] blur-[80px]"
        style={{
          background:
            "radial-gradient(circle, oklch(0.85 0.03 85) 0%, transparent 70%)",
          animation: "aurora-drift-3 25s ease-in-out infinite",
          bottom: "-5%",
          left: "30%",
        }}
      />
    </div>
  );
}
