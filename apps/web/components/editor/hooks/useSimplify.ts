/**
 * useSimplify — manages the Simplify (Plain English Translation) feature.
 *
 * Provides:
 *   - simplify(text): trigger a simplification of selected text
 *   - result: the parsed translation result (or null)
 *   - status: idle | loading | success | error
 *   - streamedText: partial text for streaming display
 *   - error: error message (if any)
 *   - reset(): clear state
 *
 * Streams the Haiku response for real-time text display in the popover.
 * Handles cache hits (instant JSON response) and cache misses (SSE stream).
 */

import { useState, useCallback, useRef } from "react";
import type { TranslationResult } from "@/lib/ai/schemas";

export type SimplifyStatus = "idle" | "loading" | "success" | "error";

export interface UseSimplifyReturn {
  /** Current status */
  status: SimplifyStatus;
  /** The final parsed translation result */
  result: TranslationResult | null;
  /** Partial streamed text (for live display during loading) */
  streamedText: string;
  /** Error message if status is "error" */
  error: string | null;
  /** Whether the result came from cache (instant, no streaming) */
  cached: boolean;
  /** Trigger a simplification of the given text */
  simplify: (text: string) => Promise<void>;
  /** Reset to idle state */
  reset: () => void;
}

export function useSimplify(contractId: string, contractType: string | null): UseSimplifyReturn {
  const [status, setStatus] = useState<SimplifyStatus>("idle");
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [streamedText, setStreamedText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cached, setCached] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const simplify = useCallback(async (text: string) => {
    // Abort any in-flight request.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStatus("loading");
    setResult(null);
    setStreamedText("");
    setError(null);
    setCached(false);

    try {
      const res = await fetch(`/api/contracts/${contractId}/ai/simplify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, contractType }),
        signal: controller.signal,
      });

      // Non-streaming response (cache hit or error).
      const contentType = res.headers.get("Content-Type") ?? "";
      if (contentType.includes("application/json")) {
        const data = await res.json();
        if (!res.ok) {
          setStatus("error");
          setError(data.error ?? `Failed (${res.status})`);
          return;
        }
        // Cache hit — instant result.
        setResult(data.result as TranslationResult);
        setStreamedText((data.result as TranslationResult).plainEnglish);
        setCached(true);
        setStatus("success");
        return;
      }

      // SSE stream (cache miss — streaming from Haiku).
      if (!res.body) {
        setStatus("error");
        setError("No response body");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Process complete SSE events (each ends with \n\n).
        const events = buffer.split("\n\n");
        // Keep the last incomplete chunk in the buffer.
        buffer = events.pop() ?? "";

        for (const event of events) {
          const line = event.trim();
          if (!line.startsWith("data: ")) continue;

          const jsonStr = line.slice(6); // Remove "data: " prefix
          let parsed: { type: string; text?: string; result?: unknown; error?: string };
          try {
            parsed = JSON.parse(jsonStr);
          } catch {
            continue; // Skip malformed events.
          }

          if (parsed.type === "chunk" && parsed.text) {
            setStreamedText((prev) => prev + parsed.text);
          } else if (parsed.type === "done" && parsed.result) {
            setResult(parsed.result as TranslationResult);
            setStatus("success");
          } else if (parsed.type === "error") {
            setStatus("error");
            setError(parsed.error ?? "Unknown error");
          }
        }
      }

      // If we finished reading but never got a "done" or "error" event,
      // check if we at least have streamed text and treat it as success.
      setStatus((current) => {
        if (current === "loading") {
          return "error";
        }
        return current;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setStatus("error");
      setError(err instanceof Error ? err.message : "Unknown error");
    }
  }, [contractId, contractType]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setStatus("idle");
    setResult(null);
    setStreamedText("");
    setError(null);
    setCached(false);
  }, []);

  return {
    status,
    result,
    streamedText,
    error,
    cached,
    simplify,
    reset,
  };
}
