"use client";

/**
 * NewContractDialog — modal for creating a new contract.
 *
 * Two paths, no form fields:
 *   "Upload .docx" (click or drag-drop) → create contract (title from filename) → import → editor
 *   "Start blank"                       → create contract ("Untitled") → editor
 *
 * Title deduplication is handled server-side (appends (1), (2), etc.).
 * Party detection happens silently during import (regex sets names on
 * the contract row). The Haiku quick scan runs in the background and
 * the party confirmation dialog appears in the editor once results land.
 */

import { useRef, useState, useCallback } from "react";
import { Plus, Upload, FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// ─── Types ────────────────────────────────────────────────────────────────────

type DialogState =
  | { step: "idle" }
  | { step: "ready" }
  | { step: "creating" }
  | { step: "importing" }
  | { step: "done" };

interface NewContractDialogProps {
  orgId: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Strip .docx extension and replace underscores/hyphens with spaces. */
function titleFromFilename(filename: string): string {
  return filename
    .replace(/\.docx$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

// ─── NewContractDialog ────────────────────────────────────────────────────────

export function NewContractDialog({ orgId }: NewContractDialogProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [state, setState] = useState<DialogState>({ step: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const isOpen = state.step !== "idle" && state.step !== "done";
  const isLoading = state.step === "creating" || state.step === "importing";

  // ── Create contract (server handles title dedup) ──────────────────────────

  const createContract = useCallback(
    async (title?: string): Promise<string | null> => {
      setState({ step: "creating" });
      setError(null);

      const res = await fetch(`/api/orgs/${orgId}/contracts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title || undefined,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        setError(body.error ?? "Failed to create contract");
        setState({ step: "ready" });
        return null;
      }

      const { contract } = await res.json();
      return contract.id;
    },
    [orgId]
  );

  // ── Start blank ───────────────────────────────────────────────────────────

  const handleStartBlank = useCallback(async () => {
    const contractId = await createContract();
    if (!contractId) return;

    setState({ step: "done" });
    router.push(`/contracts/${contractId}`);
  }, [createContract, router]);

  // ── Import a file (from click or drag-drop) ───────────────────────────────

  const importFile = useCallback(
    async (file: File) => {
      const title = titleFromFilename(file.name);

      // 1. Create the contract record with the extracted title.
      const contractId = await createContract(title);
      if (!contractId) return;

      // 2. Upload the .docx file.
      setState({ step: "importing" });
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`/api/contracts/${contractId}/import`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        setError(
          `Import failed: ${body.error ?? "Unknown error"}. Continuing with blank editor.`
        );
        setState({ step: "done" });
        router.push(`/contracts/${contractId}`);
        return;
      }

      // Store the Tiptap JSON in sessionStorage so the editor can apply it
      // on first connect. The editor reads this key on the first "connected"
      // event and calls setContent() if the doc is empty.
      try {
        const body = await res.json();
        if (body.json) {
          sessionStorage.setItem(
            `pact-import-${contractId}`,
            JSON.stringify({
              json: body.json,
              docDefaultFont: body.docDefaultFont ?? null,
              pageSetup: body.pageSetup ?? null,
            })
          );
        }
      } catch {
        // sessionStorage write failure — editor will open blank.
      }

      // Signal editor to show party confirmation card immediately
      // (quick scan is still running in background).
      try {
        sessionStorage.setItem(`pact-quickscan-pending-${contractId}`, "1");
      } catch {
        // Non-critical — card will still appear on returning visit via DB check.
      }

      setState({ step: "done" });
      router.push(`/contracts/${contractId}`);
    },
    [createContract, router]
  );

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

  // ── Drag-and-drop handlers ────────────────────────────────────────────────

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isLoading) setIsDragOver(true);
    },
    [isLoading]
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

      if (isLoading) return;

      const file = e.dataTransfer.files?.[0];
      if (!file) return;

      // Validate file type.
      if (
        !file.name.toLowerCase().endsWith(".docx") &&
        file.type !==
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ) {
        setError("Only .docx files are supported.");
        return;
      }

      importFile(file);
    },
    [isLoading, importFile]
  );

  // ── Open/close ────────────────────────────────────────────────────────────

  const handleOpen = () => {
    setError(null);
    setIsDragOver(false);
    setState({ step: "ready" });
  };

  const handleClose = () => {
    if (isLoading) return; // prevent closing mid-request
    setState({ step: "idle" });
  };

  // ── Loading label ─────────────────────────────────────────────────────────

  const loadingLabel =
    state.step === "creating"
      ? "Creating…"
      : state.step === "importing"
        ? "Importing…"
        : null;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      <Button onClick={handleOpen} className="gap-1.5">
        <Plus className="h-4 w-4" />
        New contract
      </Button>

      <Dialog
        open={isOpen}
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
            {isLoading && (
              <div className="flex items-center justify-center py-8">
                <p className="text-sm text-muted-foreground">{loadingLabel}</p>
              </div>
            )}

            {/* Ready state — buttons + drop zone */}
            {!isLoading && (
              <div
                className={`
                  flex flex-col items-center gap-5 rounded-xl border-2 border-dashed
                  px-6 py-8 transition-colors
                  ${isDragOver ? "border-primary bg-primary/5" : "border-border"}
                `}
              >
                <div className="flex flex-col items-center gap-1.5 text-center">
                  <FileText
                    className="h-8 w-8 text-muted-foreground/60"
                    strokeWidth={1.5}
                  />
                  <p className="text-sm text-muted-foreground">
                    Drop a .docx here, or
                  </p>
                </div>

                <div className="flex gap-3">
                  <Button
                    variant="outline"
                    onClick={handleUploadClick}
                    className="gap-2 border-border/80 bg-white hover:bg-muted active:scale-[0.98]"
                  >
                    <Upload className="h-3.5 w-3.5" strokeWidth={2.5} />
                    Upload .docx
                  </Button>
                  <Button onClick={handleStartBlank}>Start blank</Button>
                </div>
              </div>
            )}

            {/* Error message */}
            {error && (
              <p className="mt-3 text-sm text-red-600" role="alert">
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
