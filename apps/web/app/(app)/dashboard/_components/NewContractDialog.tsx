"use client";

/**
 * NewContractDialog — modal for creating a new contract.
 *
 * State machine:
 *   idle      → dialog closed
 *   entering  → user filling in title + type
 *   creating  → POST to /api/orgs/[orgId]/contracts
 *   importing → POST to /api/contracts/[id]/import (only on .docx path)
 *   done      → navigates to /contracts/[id]
 *
 * Two primary paths:
 *   "Start blank" → create contract → navigate to editor
 *   "Import .docx" → create contract → upload .docx → navigate to editor
 */

import { useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// ─── Types ────────────────────────────────────────────────────────────────────

type DialogState =
  | { step: "idle" }
  | { step: "entering" }
  | { step: "creating" }
  | { step: "importing"; contractId: string }
  | { step: "done"; contractId: string };

interface NewContractDialogProps {
  orgId: string;
}

// ─── Common contract types ────────────────────────────────────────────────────

const CONTRACT_TYPE_OPTIONS = [
  { value: "MSA", label: "MSA — Master Services Agreement" },
  { value: "NDA", label: "NDA — Non-Disclosure Agreement" },
  { value: "SOW", label: "SOW — Statement of Work" },
  { value: "SLA", label: "SLA — Service Level Agreement" },
  { value: "Employment", label: "Employment Agreement" },
  { value: "Vendor", label: "Vendor Agreement" },
  { value: "Other", label: "Other" },
];

// ─── NewContractDialog ────────────────────────────────────────────────────────

export function NewContractDialog({ orgId }: NewContractDialogProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [state, setState] = useState<DialogState>({ step: "idle" });
  const [title, setTitle] = useState("");
  const [contractType, setContractType] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isOpen = state.step !== "idle" && state.step !== "done";
  const isLoading = state.step === "creating" || state.step === "importing";

  // ── Create contract ─────────────────────────────────────────────────────────

  const createContract = useCallback(async (): Promise<string | null> => {
    setState({ step: "creating" });
    setError(null);

    const res = await fetch(`/api/orgs/${orgId}/contracts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        contractType: contractType || undefined,
      }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: "Unknown error" }));
      setError(body.error ?? "Failed to create contract");
      setState({ step: "entering" });
      return null;
    }

    const { contract } = await res.json();
    return contract.id;
  }, [orgId, title, contractType]);

  // ── Start blank ─────────────────────────────────────────────────────────────

  const handleStartBlank = useCallback(async () => {
    const contractId = await createContract();
    if (!contractId) return;

    setState({ step: "done", contractId });
    router.push(`/contracts/${contractId}`);
  }, [createContract, router]);

  // ── Import .docx ────────────────────────────────────────────────────────────

  const handleImportClick = useCallback(async () => {
    const contractId = await createContract();
    if (!contractId) return;

    // Contract created — now open the file picker.
    setState({ step: "importing", contractId });
    fileInputRef.current?.click();
  }, [createContract]);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (state.step !== "importing") return;
      const { contractId } = state;

      if (!file) {
        // User cancelled the file picker — navigate to blank editor anyway.
        router.push(`/contracts/${contractId}`);
        return;
      }

      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`/api/contracts/${contractId}/import`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        setError(`Import failed: ${body.error ?? "Unknown error"}. Continuing with blank editor.`);
      }

      // Navigate regardless of import success — the editor handles the content.
      router.push(`/contracts/${contractId}`);
    },
    [state, router]
  );

  // ── Form validation ─────────────────────────────────────────────────────────

  const canSubmit = title.trim().length > 0 && !isLoading;

  // ── Open/close ──────────────────────────────────────────────────────────────

  const handleOpen = () => {
    setTitle("");
    setContractType("");
    setError(null);
    setState({ step: "entering" });
  };

  const handleClose = () => {
    if (isLoading) return; // prevent closing mid-request
    setState({ step: "idle" });
  };

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <>
      <Button onClick={handleOpen} className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
        New contract
      </Button>

      <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New contract</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Title */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-title">Title</Label>
              <Input
                id="contract-title"
                placeholder="e.g. Acme Corp MSA"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isLoading}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canSubmit) handleStartBlank();
                }}
              />
            </div>

            {/* Contract type */}
            <div className="space-y-1.5">
              <Label htmlFor="contract-type">
                Type{" "}
                <span className="text-gray-400 font-normal">(optional)</span>
              </Label>
              <Select
                value={contractType}
                onValueChange={setContractType}
                disabled={isLoading}
              >
                <SelectTrigger id="contract-type">
                  <SelectValue placeholder="Select a contract type…" />
                </SelectTrigger>
                <SelectContent>
                  {CONTRACT_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Error message */}
            {error && (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={handleImportClick}
              disabled={!canSubmit}
            >
              {state.step === "importing" ? "Uploading…" : "Import .docx"}
            </Button>
            <Button
              onClick={handleStartBlank}
              disabled={!canSubmit}
            >
              {state.step === "creating" ? "Creating…" : "Start blank"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hidden file input for .docx import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden
      />
    </>
  );
}
