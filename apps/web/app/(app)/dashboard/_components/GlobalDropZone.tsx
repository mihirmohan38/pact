"use client";

/**
 * GlobalDropZone — full-screen drag-and-drop overlay for the dashboard.
 *
 * Listens for file drags at the window level. When a file enters the viewport,
 * a translucent overlay covers the entire screen with a "Drop your .docx here"
 * prompt. On drop, triggers contract creation + import + onboarding (if tracked
 * changes are found) + redirect to the editor.
 *
 * Design decisions (per DESIGN.md):
 *   - Overlay uses bg-background/80 + backdrop-blur — warm paper, not a green tint.
 *   - Centered dashed-border box with Upload icon — minimal, no card-in-card.
 *   - text-foreground for headline, text-muted-foreground for supporting copy.
 *   - During import, the overlay stays visible showing progress ("Creating..." / "Importing...").
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { useContractImport } from "./useContractImport";
import { ImportOnboardingFlow } from "@/components/onboarding/ImportOnboardingFlow";

interface GlobalDropZoneProps {
  orgId: string;
  children: React.ReactNode;
}

export function GlobalDropZone({ orgId, children }: GlobalDropZoneProps) {
  const {
    importFile,
    isImporting,
    label,
    error,
    state,
    onboardingData,
    completeOnboarding,
  } = useContractImport(orgId);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounter = useRef(0);

  // ── Window-level drag listeners ────────────────────────────────────────────
  //
  // dragenter/dragleave bubble from child elements, so we use a counter to
  // track net enter/leave events. The overlay shows when counter > 0.

  useEffect(() => {
    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      // Only react to file drags (ignore text selections, etc.)
      if (!e.dataTransfer?.types.includes("Files")) return;
      dragCounter.current++;
      if (dragCounter.current === 1) {
        setIsDragOver(true);
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current = Math.max(0, dragCounter.current - 1);
      if (dragCounter.current === 0) {
        setIsDragOver(false);
      }
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
    };

    // Safety net: if the file is dropped outside the overlay (shouldn't happen
    // since overlay covers everything, but just in case), reset state.
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter.current = 0;
      setIsDragOver(false);
    };

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("drop", handleDrop);

    return () => {
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("drop", handleDrop);
    };
  }, []);

  // ── Overlay drop handler ───────────────────────────────────────────────────

  const handleOverlayDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
    },
    []
  );

  const handleOverlayDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter.current = 0;
      setIsDragOver(false);

      if (isImporting) return;

      const file = e.dataTransfer.files?.[0];
      if (!file) return;

      if (
        !file.name.toLowerCase().endsWith(".docx") &&
        file.type !==
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ) {
        // Non-.docx file — ignore silently (overlay disappears on drop).
        return;
      }

      importFile(file);
    },
    [isImporting, importFile]
  );

  // Hide drop overlay when onboarding flow is active (it has its own overlay).
  const showOverlay = (isDragOver || isImporting) && state !== "onboarding";

  return (
    <>
      {children}

      {/* Post-import onboarding overlay (party classification + review intent) */}
      {state === "onboarding" && onboardingData && (
        <ImportOnboardingFlow
          contractId={onboardingData.contractId}
          authors={onboardingData.authors}
          orgMemberNames={onboardingData.orgMemberNames}
          redlineCount={onboardingData.redlineCount}
          commentCount={onboardingData.commentCount}
          changes={onboardingData.changes}
          onComplete={() => completeOnboarding()}
          onSkip={() => completeOnboarding()}
        />
      )}

      {/* Full-screen drop overlay */}
      {showOverlay && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm"
          onDragOver={handleOverlayDragOver}
          onDrop={handleOverlayDrop}
        >
          <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-[var(--border-default)] p-16">
            {isImporting ? (
              <p className="text-sm text-[var(--text-secondary)]">{label}</p>
            ) : (
              <>
                <Upload
                  className="h-10 w-10 text-[var(--text-tertiary)]"
                  strokeWidth={1.5}
                />
                <p className="text-lg font-medium text-[var(--text-primary)]">
                  Drop your .docx here
                </p>
                <p className="text-sm text-[var(--text-secondary)]">
                  Release to import and open in the editor
                </p>
              </>
            )}

            {error && (
              <p className="mt-2 text-sm text-[var(--color-coral)]" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
