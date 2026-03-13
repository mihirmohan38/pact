/**
 * TranslateIcon — composite icon combining the Languages (A/文) translation
 * symbol with a small sparkle accent. Inspired by Google Translate's icon
 * but with an AI-magic twist.
 *
 * Usage: <TranslateIcon size={16} />
 */

import { Languages, Sparkle } from "lucide-react";

interface TranslateIconProps {
  /** Overall icon size in px (default 16) */
  size?: number;
  className?: string;
}

export function TranslateIcon({ size = 16, className }: TranslateIconProps) {
  return (
    <span className={`relative inline-flex items-center justify-center ${className ?? ""}`}>
      <Languages size={size} />
      <Sparkle
        size={size * 0.45}
        className="absolute -right-[2px] -top-[2px] fill-current"
      />
    </span>
  );
}
