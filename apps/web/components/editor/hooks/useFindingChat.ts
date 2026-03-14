/**
 * useFindingChat — manages the chat inside AI analysis bubbles.
 *
 * Provides:
 *   - messages: full conversation history
 *   - sendMessage(text): send a user message and stream the AI response
 *   - status: idle | loading | error
 *   - streamingText: partial text during streaming (raw JSON being assembled)
 *   - error: error message (if any)
 *   - currentSuggestion: the latest refined suggestion (null if unchanged)
 *   - revisionHistory: all suggestion revisions for restore capability
 *   - restoreRevision(index): restore a previous suggestion version
 *   - reset(): clear all state and abort in-flight requests
 *
 * The AI returns JSON { message, suggestion }. When suggestion is non-null,
 * it means the user asked for a refinement and the suggested language should
 * update in-place. The revision history tracks all versions for undo.
 *
 * Conversations are ephemeral — React state only, no DB persistence.
 *
 * ⚠️ BACKLOG: Version restore + subsequent refinement mismatch.
 * If the user restores an earlier suggestion version via the revision
 * history dropdown (e.g., v3 → v1) and then asks the AI to refine it
 * further, the model will refine its last proposed version (v3, visible
 * in conversation history) rather than the restored version (v1). The
 * model doesn't know the user switched back. Fix: inject a system-like
 * user message when restoreRevision is called, e.g., "I've reverted to
 * the original suggestion: [text]. Please refine from this version."
 */

import { useState, useCallback, useRef } from "react";
import type { ReviewFinding } from "./useAiAnalysis";

// ─── Types ──────────────────────────────────────────────────────────────────

export type FindingChatStatus = "idle" | "loading" | "error";

export interface FindingChatMessage {
  id: string;
  role: "user" | "assistant";
  /** Display content (for assistant messages, this is the parsed `message` field). */
  content: string;
  /** Full JSON response from the API (assistant messages only). Used for conversation history. */
  rawContent?: string;
}

export interface SuggestionRevision {
  /** The revised suggestion text. */
  text: string;
  /** Short label describing the change (extracted from the AI's message). */
  label: string;
}

export interface UseFindingChatReturn {
  messages: FindingChatMessage[];
  status: FindingChatStatus;
  streamingText: string;
  error: string | null;
  /** The latest suggestion — starts as finding.suggestedLanguage, updated by refinements. */
  currentSuggestion: string | null;
  /** All suggestion revisions, including the original. */
  revisionHistory: SuggestionRevision[];
  /** Restore a previous suggestion version by index. */
  restoreRevision: (index: number) => void;
  /** Send a message and stream the AI response. */
  sendMessage: (text: string) => Promise<void>;
  /** Clear all state (messages, revisions, errors). */
  reset: () => void;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Parse the AI's JSON response. Tolerant of minor formatting issues.
 * Returns { message, suggestion } or null if parsing fails.
 */
function parseAiResponse(raw: string): { message: string; suggestion: string | null } | null {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.message === "string") {
      return {
        message: parsed.message,
        suggestion: typeof parsed.suggestion === "string" ? parsed.suggestion : null,
      };
    }
    return null;
  } catch {
    // Try to extract JSON from surrounding text (e.g. markdown fences).
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.message === "string") {
          return {
            message: parsed.message,
            suggestion: typeof parsed.suggestion === "string" ? parsed.suggestion : null,
          };
        }
      } catch {
        // Give up.
      }
    }
    return null;
  }
}

/**
 * Extract a short label from the AI's message for the revision history.
 * Takes the first sentence (up to 60 chars) as the label.
 */
function extractRevisionLabel(message: string): string {
  // Take first sentence or first 60 chars, whichever is shorter.
  const firstSentence = message.split(/[.!?]\s/)[0] ?? message;
  if (firstSentence.length <= 60) return firstSentence;
  return firstSentence.slice(0, 57) + "...";
}

// ─── Hook ───────────────────────────────────────────────────────────────────

export function useFindingChat(
  contractId: string,
  finding: ReviewFinding,
  contractType: string | null,
  userPartyName: string | null,
  counterpartyName: string | null,
): UseFindingChatReturn {
  const [messages, setMessages] = useState<FindingChatMessage[]>([]);
  const [status, setStatus] = useState<FindingChatStatus>("idle");
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Revision history — starts with the original suggestion (if any).
  const [revisionHistory, setRevisionHistory] = useState<SuggestionRevision[]>(() => {
    if (finding.suggestedLanguage) {
      return [{ text: finding.suggestedLanguage, label: "Original suggestion" }];
    }
    return [];
  });

  // Current suggestion — the latest version (last item in revisionHistory,
  // or finding.suggestedLanguage if no refinements yet).
  const [currentSuggestion, setCurrentSuggestion] = useState<string | null>(
    finding.suggestedLanguage,
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // Abort any in-flight request.
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      // Append user message immediately.
      const userMessage: FindingChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
      };

      setMessages((prev) => [...prev, userMessage]);
      setStatus("loading");
      setStreamingText("");
      setError(null);

      try {
        // Build history for the API (exclude the message we just appended —
        // it goes as newMessage, not in the history array).
        // For assistant messages, use rawContent (full JSON) so the model
        // sees its prior responses in the same JSON format it produced.
        const history = messages.map((m) => ({
          role: m.role,
          content: m.rawContent ?? m.content,
        }));

        const res = await fetch(
          `/api/contracts/${contractId}/ai/finding-chat`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              finding,
              currentSuggestion,
              messages: history,
              newMessage: trimmed,
              contractType,
              userPartyName,
              counterpartyName,
            }),
            signal: controller.signal,
          },
        );

        // Non-streaming error response.
        const contentType = res.headers.get("Content-Type") ?? "";
        if (contentType.includes("application/json")) {
          const data = await res.json();
          setStatus("error");
          setError(data.error ?? `Failed (${res.status})`);
          return;
        }

        if (!res.body) {
          setStatus("error");
          setError("No response body");
          return;
        }

        // Stream SSE chunks — accumulate the raw JSON string.
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulated = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // Process complete SSE events (each ends with \n\n).
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";

          for (const event of events) {
            const line = event.trim();
            if (!line.startsWith("data: ")) continue;

            const jsonStr = line.slice(6);
            let parsed: { type: string; text?: string; error?: string };
            try {
              parsed = JSON.parse(jsonStr);
            } catch {
              continue;
            }

            if (parsed.type === "chunk" && parsed.text) {
              accumulated += parsed.text;
              setStreamingText(accumulated);
            } else if (parsed.type === "done") {
              // Parse the accumulated JSON response.
              // The assistant prefill starts with `{`, so prepend it to the
              // streamed text (the model continues from after the prefill).
              const fullJson = "{" + accumulated;
              const aiResponse = parseAiResponse(fullJson);

              if (aiResponse) {
                // Append the message portion to chat thread.
                // Store rawContent (full JSON) so multi-turn history
                // sends the model its own prior JSON responses.
                const assistantMessage: FindingChatMessage = {
                  id: crypto.randomUUID(),
                  role: "assistant",
                  content: aiResponse.message,
                  rawContent: fullJson,
                };
                setMessages((prev) => [...prev, assistantMessage]);

                // If the AI proposed a revision, update suggestion + history.
                if (aiResponse.suggestion) {
                  const label = extractRevisionLabel(aiResponse.message);
                  setCurrentSuggestion(aiResponse.suggestion);
                  setRevisionHistory((prev) => [
                    ...prev,
                    { text: aiResponse.suggestion!, label },
                  ]);
                }
              } else {
                // Failed to parse — show raw text as the message.
                const assistantMessage: FindingChatMessage = {
                  id: crypto.randomUUID(),
                  role: "assistant",
                  content: accumulated,
                };
                setMessages((prev) => [...prev, assistantMessage]);
              }

              setStreamingText("");
              setStatus("idle");
            } else if (parsed.type === "error") {
              setStatus("error");
              setError(parsed.error ?? "Unknown error");
            }
          }
        }

        // If stream ended without a done/error event, treat as error.
        setStatus((current) => {
          if (current === "loading") return "error";
          return current;
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setStatus("error");
        setError(err instanceof Error ? err.message : "Unknown error");
      }
    },
    [contractId, finding, currentSuggestion, contractType, userPartyName, counterpartyName, messages],
  );

  const restoreRevision = useCallback(
    (index: number) => {
      if (index < 0 || index >= revisionHistory.length) return;
      setCurrentSuggestion(revisionHistory[index]!.text);
    },
    [revisionHistory],
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setStatus("idle");
    setStreamingText("");
    setError(null);
    setCurrentSuggestion(finding.suggestedLanguage);
    setRevisionHistory(
      finding.suggestedLanguage
        ? [{ text: finding.suggestedLanguage, label: "Original suggestion" }]
        : [],
    );
  }, [finding.suggestedLanguage]);

  return {
    messages,
    status,
    streamingText,
    error,
    currentSuggestion,
    revisionHistory,
    restoreRevision,
    sendMessage,
    reset,
  };
}
