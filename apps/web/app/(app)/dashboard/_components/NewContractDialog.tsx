"use client";

/**
 * NewContractDialog — modal for creating a new contract.
 *
 * Three paths:
 *   "Upload .docx" (click or drag-drop) → create contract → import → onboarding (if needed) → editor
 *   "Start blank"                       → create contract ("Untitled") → editor
 *
 * When an imported .docx contains tracked changes (redlines or comments),
 * the dialog transitions to the ImportOnboardingFlow overlay which asks
 * the user to classify authors and choose a review mode. Once the
 * onboarding flow completes (or is skipped), the user is redirected
 * to the editor.
 *
 * Title deduplication is handled server-side (appends (1), (2), etc.).
 * Party detection happens silently during import (regex sets names on
 * the contract row). The Haiku quick scan runs in the background and
 * the party confirmation dialog appears in the editor once results land.
 *
 * Import logic is shared with GlobalDropZone via useContractImport hook.
 */

import { useRef, useState, useCallback } from "react";
import { Plus, Upload, FileText } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useContractImport } from "./useContractImport";
import { ImportOnboardingFlow } from "@/components/onboarding/ImportOnboardingFlow";

// ─── Types ────────────────────────────────────────────────────────────────────

interface NewContractDialogProps {
  orgId: string;
}

// ─── NewContractDialog ────────────────────────────────────────────────────────

export function NewContractDialog({ orgId }: NewContractDialogProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const {
    importFile,
    startBlank,
    isImporting,
    label,
    error,
    reset,
    state,
    onboardingData,
    completeOnboarding,
  } = useContractImport(orgId);

  const [isOpen, setIsOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // ── File input handler (click-to-upload path) ─────────────────────────────

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      // Reset so the same file can be re-selected if retried.
      e.target.value = "";
      importFile(file);
    },
    [importFile]
  );

  // ── Drag-and-drop handlers (within the dialog) ─────────────────────────────

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isImporting) setIsDragOver(true);
    },
    [isImporting]
  );

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      if (isImporting) return;

      const file = e.dataTransfer.files?.[0];
      if (!file) return;

      // Validate file type.
      if (
        !file.name.toLowerCase().endsWith(".docx") &&
        file.type !==
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ) {
        return;
      }

      importFile(file);
    },
    [isImporting, importFile]
  );

  // ── Open/close ────────────────────────────────────────────────────────────

  const handleOpen = () => {
    reset();
    setIsDragOver(false);
    setIsOpen(true);
  };

  const handleClose = () => {
    if (isImporting || state === "onboarding") return; // prevent closing mid-flow
    setIsOpen(false);
    reset();
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      <Button onClick={handleOpen} className="gap-1.5 shadow-[var(--shadow-warm-sm)] hover:shadow-[var(--shadow-warm-md)] hover:scale-[1.01] active:scale-[0.98]">
        <Plus className="h-4 w-4" />
        New contract
      </Button>

      {/* Onboarding overlay — rendered outside the Dialog so it can be full-screen */}
      {state === "onboarding" && onboardingData && (
        <ImportOnboardingFlow
          contractId={onboardingData.contractId}
          authors={onboardingData.authors}
          orgMemberNames={onboardingData.orgMemberNames}
          redlineCount={onboardingData.redlineCount}
          commentCount={onboardingData.commentCount}
          changes={onboardingData.changes}
          onComplete={() => {
            setIsOpen(false);
            completeOnboarding();
          }}
          onSkip={() => {
            setIsOpen(false);
            completeOnboarding();
          }}
        />
      )}

      <Dialog
        open={isOpen && state !== "onboarding"}
        onOpenChange={(open) => {
          if (!open) handleClose();
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <DialogHeader>
            <DialogTitle>New contract</DialogTitle>
          </DialogHeader>

          <div className="py-4">
            {/* Loading state */}
            {isImporting && (
              <div className="flex items-center justify-center py-8">
                <p className="text-sm text-[var(--text-secondary)]">{label}</p>
              </div>
            )}

            {/* Ready state — buttons + drop zone */}
            {!isImporting && (
              <div
                className={`
                  flex flex-col items-center gap-5 rounded-xl border-2 border-dashed
                  px-6 py-8 transition-colors
                  ${isDragOver ? "border-primary/30 bg-[var(--bg-surface)]" : "border-[var(--border-default)]"}
                `}
              >
                <div className="flex flex-col items-center gap-1.5 text-center">
                  <FileText
                    className="h-8 w-8 text-[var(--text-tertiary)]"
                    strokeWidth={1.5}
                  />
                  <p className="text-sm text-[var(--text-secondary)]">
                    Drop a .docx here, or
                  </p>
                </div>

                <div className="flex gap-3">
                  <Button
                    variant="outline"
                    onClick={handleUploadClick}
                    className="gap-2 border-[1.5px] border-primary text-primary hover:bg-primary hover:text-white rounded-lg active:scale-[0.98]"
                  >
                    <Upload className="h-3.5 w-3.5" strokeWidth={2.5} />
                    Upload .docx
                  </Button>
                  <Button onClick={startBlank} className="hover:scale-[1.01] active:scale-[0.98]">Start blank</Button>
                </div>
              </div>
            )}

            {/* Error message */}
            {error && (
              <p className="mt-3 text-sm text-[var(--color-coral)]" role="alert">
                {error}
              </p>
            )}
          </div>

          {/* Hidden file input — inside DialogContent to avoid Radix inert blocking. */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleFileChange}
            className="hidden"
            aria-hidden
            tabIndex={-1}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
