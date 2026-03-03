"use client";

/**
 * EditorRuler — a horizontal ruler aligned to the document surface.
 *
 * Purely decorative chrome — it shows the document width with centimetre tick
 * marks so users can gauge margins. The inner strip is capped at the same
 * 794px max-width as the editor surface.
 *
 * Rendered conditionally by ContractEditor when `showRuler` is true.
 */

export function EditorRuler() {
  return (
    <div
      className="editor-ruler w-full"
      role="presentation"
      aria-hidden
    >
      {/*
       * Inner strip capped at editor-max-width so the ticks align with the
       * document surface below. The outer div provides the full-width muted
       * background; the inner div centres the tick marks.
       */}
      <div
        className="mx-auto"
        style={{ maxWidth: "var(--editor-max-width)" }}
      />
    </div>
  );
}
