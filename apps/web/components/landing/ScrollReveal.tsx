"use client";

/**
 * ScrollReveal — triggers CSS reveal animations when element enters viewport.
 *
 * Uses IntersectionObserver. Adds `is-visible` class when element scrolls in.
 * Children with `reveal-item` class + `animation-delay` style get staggered
 * fade-in-up via CSS (defined in globals.css).
 *
 * Fires once — no re-trigger on scroll back up.
 */

import { useRef, useEffect, useState, type ReactNode } from "react";

interface ScrollRevealProps {
  children: ReactNode;
  className?: string;
}

export function ScrollReveal({ children, className = "" }: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -60px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`${className} ${visible ? "is-visible" : ""}`}
    >
      {children}
    </div>
  );
}
