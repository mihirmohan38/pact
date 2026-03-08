"use client";

/**
 * VisibilitySegmentedControl — two-segment toggle for internal / shared visibility.
 *
 * Used in the comment composer and reply inputs. Selected segment fills with
 * the appropriate color (blue for internal, amber for shared).
 */

import { Lock, Globe } from "lucide-react";
import { cn } from "@/lib/utils";

interface VisibilitySegmentedControlProps {
  value: "internal" | "external";
  onChange: (value: "internal" | "external") => void;
  className?: string;
}

export function VisibilitySegmentedControl({
  value,
  onChange,
  className,
}: VisibilitySegmentedControlProps) {
  return (
    <div
      className={cn(
        "flex rounded-lg border border-border bg-background p-0.5",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onChange("internal")}
        className={cn(
          "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-medium transition-colors duration-150",
          value === "internal"
            ? "bg-[oklch(0.95_0.04_250)] text-[oklch(0.35_0.15_250)]"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Lock size={10} strokeWidth={2.5} />
        Internal
      </button>
      <button
        type="button"
        onClick={() => onChange("external")}
        className={cn(
          "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-medium transition-colors duration-150",
          value === "external"
            ? "bg-[oklch(0.95_0.04_70)] text-[oklch(0.35_0.15_70)]"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Globe size={10} strokeWidth={2.5} />
        Shared
      </button>
    </div>
  );
}
