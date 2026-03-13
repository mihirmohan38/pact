"use client";

/**
 * useContractImport — shared hook for creating a contract and importing a .docx file.
 *
 * Used by both GlobalDropZone (drag-drop anywhere on dashboard) and
 * NewContractDialog (click-to-upload / start blank).
 *
 * Flow: create contract record (title from filename) → upload .docx →
 * store Tiptap JSON in sessionStorage → redirect to editor.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

type ImportState = "idle" | "creating" | "importing" | "done";

/** Strip .docx extension and replace underscores/hyphens with spaces. */
function titleFromFilename(filename: string): string {
  return filename
    .replace(/\.docx$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

export function useContractImport(orgId: string) {
  const router = useRouter();
  const [state, setState] = useState<ImportState>("idle");
  const [error, setError] = useState<string | null>(null);

  const isImporting = state === "creating" || state === "importing";

  const label =
    state === "creating"
      ? "Creating…"
      : state === "importing"
        ? "Importing…"
        : null;

  // ── Create contract (server handles title dedup) ───────────────────────────

  const createContract = useCallback(
    async (title?: string): Promise<string | null> => {
      setState("creating");
      setError(null);

      const res = await fetch(`/api/orgs/${orgId}/contracts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title || undefined }),
      });

      if (!res.ok) {
        const body = await res
          .json()
          .catch(() => ({ error: "Unknown error" }));
        setError(body.error ?? "Failed to create contract");
        setState("idle");
        return null;
      }

      const { contract } = await res.json();
      return contract.id;
    },
    [orgId]
  );

  // ── Import a .docx file ────────────────────────────────────────────────────

  const importFile = useCallback(
    async (file: File) => {
      const title = titleFromFilename(file.name);

      // 1. Create the contract record with the extracted title.
      const contractId = await createContract(title);
      if (!contractId) return;

      // 2. Upload the .docx file.
      setState("importing");
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`/api/contracts/${contractId}/import`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const body = await res
          .json()
          .catch(() => ({ error: "Unknown error" }));
        setError(
          `Import failed: ${body.error ?? "Unknown error"}. Continuing with blank editor.`
        );
        setState("done");
        router.push(`/contracts/${contractId}`);
        return;
      }

      // Store the Tiptap JSON in sessionStorage so the editor can apply it
      // on first connect without a separate fetch.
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

      // Signal editor to show party confirmation card immediately.
      try {
        sessionStorage.setItem(`pact-quickscan-pending-${contractId}`, "1");
      } catch {
        // Non-critical.
      }

      setState("done");
      router.push(`/contracts/${contractId}`);
    },
    [createContract, router]
  );

  // ── Start blank ────────────────────────────────────────────────────────────

  const startBlank = useCallback(async () => {
    const contractId = await createContract();
    if (!contractId) return;

    setState("done");
    router.push(`/contracts/${contractId}`);
  }, [createContract, router]);

  // ── Reset (for dialog close / retry) ───────────────────────────────────────

  const reset = useCallback(() => {
    setState("idle");
    setError(null);
  }, []);

  return { importFile, startBlank, isImporting, label, error, reset, state };
}
