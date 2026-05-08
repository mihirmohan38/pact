"use client";

/**
 * useContractImport — shared hook for creating a contract and importing a .docx file.
 *
 * Used by both GlobalDropZone (drag-drop anywhere on dashboard) and
 * NewContractDialog (click-to-upload / start blank).
 *
 * Flow: create contract record (title from filename) → upload .docx →
 * store Tiptap JSON in sessionStorage → show onboarding flow (if needed) →
 * redirect to editor.
 *
 * The "onboarding" state is entered when the import contains tracked changes
 * or authors that need classification. The parent component renders the
 * ImportOnboardingFlow overlay using `onboardingData`.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

// ─── Types ──────────────────────────────────────────────────────────────────────

type ImportState = "idle" | "creating" | "importing" | "onboarding" | "done";

/** Serialized change data from the import API response. */
export interface ImportedChangeData {
  authorName: string;
  createdAt: string | null;
  type: "redline" | "comment";
}

/** Data needed to render the ImportOnboardingFlow. */
export interface OnboardingData {
  contractId: string;
  authors: string[];
  orgMemberNames: string[];
  redlineCount: number;
  commentCount: number;
  changes: ImportedChangeData[];
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

/** Strip .docx extension and replace underscores/hyphens with spaces. */
function titleFromFilename(filename: string): string {
  return filename
    .replace(/\.docx$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

/** Check whether the import result warrants showing the onboarding flow. */
function needsOnboarding(
  authors: string[],
  redlineCount: number,
  commentCount: number,
): boolean {
  const hasTrackedChanges = redlineCount > 0 || commentCount > 0;
  // Show if tracked changes exist (either party classification or review intent)
  return hasTrackedChanges;
}

// ─── Hook ───────────────────────────────────────────────────────────────────────

export function useContractImport(orgId: string) {
  const router = useRouter();
  const [state, setState] = useState<ImportState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [onboardingData, setOnboardingData] = useState<OnboardingData | null>(null);

  const isImporting = state === "creating" || state === "importing";

  const label =
    state === "creating"
      ? "Creating\u2026"
      : state === "importing"
        ? "Importing\u2026"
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
      let authors: string[] = [];
      let orgMemberNames: string[] = [];
      let redlineCount = 0;
      let commentCount = 0;
      let changes: ImportedChangeData[] = [];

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
        authors = body.authors ?? [];
        orgMemberNames = body.orgMemberNames ?? [];
        redlineCount = body.redlineCount ?? 0;
        commentCount = body.commentCount ?? 0;
        changes = body.changes ?? [];
      } catch {
        // sessionStorage write failure — editor will open blank.
      }

      // Signal editor to show party confirmation card immediately.
      try {
        sessionStorage.setItem(`pact-quickscan-pending-${contractId}`, "1");
      } catch {
        // Non-critical.
      }

      // 3. Check whether the onboarding flow should be shown.
      if (needsOnboarding(authors, redlineCount, commentCount)) {
        setOnboardingData({
          contractId,
          authors,
          orgMemberNames,
          redlineCount,
          commentCount,
          changes,
        });
        setState("onboarding");
        return;
      }

      // No onboarding needed — go straight to the editor.
      setState("done");
      router.push(`/contracts/${contractId}`);
    },
    [createContract, router]
  );

  // ── Complete onboarding and navigate to editor ──────────────────────────────

  const completeOnboarding = useCallback(() => {
    if (!onboardingData) return;
    const { contractId } = onboardingData;
    setOnboardingData(null);
    setState("done");
    router.push(`/contracts/${contractId}`);
  }, [onboardingData, router]);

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
    setOnboardingData(null);
  }, []);

  return {
    importFile,
    startBlank,
    isImporting,
    label,
    error,
    reset,
    state,
    onboardingData,
    completeOnboarding,
  };
}
