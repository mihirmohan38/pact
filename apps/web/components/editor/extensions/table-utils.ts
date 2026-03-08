/**
 * Shared utilities for custom table cell/header extensions.
 *
 * These helpers convert OOXML border metadata (stored as JSON in Tiptap node
 * attributes during .docx import) into CSS border declarations for rendering.
 */

/** Map OOXML border style names to CSS border-style values. */
export function mapBorderStyle(ooxmlStyle: string): string {
  const map: Record<string, string> = {
    single: "solid",
    double: "double",
    dashed: "dashed",
    dotted: "dotted",
    none: "none",
    nil: "none",
    thick: "solid",
    dashSmallGap: "dashed",
    dotDash: "dashed",
    dotDotDash: "dotted",
    triple: "double",
    wave: "solid",
  };
  return map[ooxmlStyle] ?? "solid";
}

/** Parse borderData JSON attr and convert to CSS border declarations. */
export function borderDataToStyle(borderDataJson: string): string {
  try {
    const borders = JSON.parse(borderDataJson) as Record<
      string,
      { style: string; width: number; color: string }
    >;
    return Object.entries(borders)
      .map(
        ([side, b]) =>
          `border-${side}: ${b.width}pt ${mapBorderStyle(b.style)} ${b.color}`
      )
      .join("; ");
  } catch {
    return "";
  }
}
