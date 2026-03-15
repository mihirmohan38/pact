"use client";

/**
 * TextReveal — word-by-word headline reveal with blur dissolve.
 *
 * Splits text into words, each animating up from below with a blur fade.
 * Uses motion's InView to trigger only when visible.
 *
 * Props:
 * - text: the string to split and animate
 * - className: styling for the container (font, color, etc.)
 * - staggerDelay: ms between each word (default 60ms)
 * - as: wrapper element ("h1", "h2", "p", etc.)
 */

import { useRef, useState, useEffect } from "react";

interface TextRevealProps {
  text: string;
  className?: string;
  staggerDelay?: number;
  as?: "h1" | "h2" | "h3" | "p" | "span";
  style?: React.CSSProperties;
  /** Render function for specific words (e.g., wrap "contract review" in a span) */
  renderWord?: (word: string, index: number) => React.ReactNode;
}

export function TextReveal({
  text,
  className = "",
  staggerDelay = 60,
  as: Tag = "h1",
  style,
  renderWord,
}: TextRevealProps) {
  const ref = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const words = text.split(" ");

  return (
    <Tag
      ref={ref as React.RefObject<HTMLHeadingElement & HTMLParagraphElement>}
      className={className}
      style={style}
    >
      {words.map((word, i) => (
        <span key={i} className="inline-block overflow-hidden">
          <span
            className="inline-block transition-all"
            style={{
              opacity: inView ? 1 : 0,
              transform: inView ? "translateY(0)" : "translateY(100%)",
              filter: inView ? "blur(0px)" : "blur(4px)",
              transitionProperty: "opacity, transform, filter",
              transitionDuration: "600ms",
              transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
              transitionDelay: `${i * staggerDelay}ms`,
            }}
          >
            {renderWord ? renderWord(word, i) : word}
          </span>
          {/* Preserve word spacing */}
          {i < words.length - 1 && "\u00A0"}
        </span>
      ))}
    </Tag>
  );
}
