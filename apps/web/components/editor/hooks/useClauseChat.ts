/**
 * useClauseChat — manages the Ask AI (Clause-Level Chat) feature.
 *
 * Provides:
 *   - messages: full conversation history
 *   - sendMessage(text): send a user message and stream the AI response
 *   - status: idle | loading | error
 *   - streamingText: partial text during streaming
 *   - error: error message (if any)
 *   - reset(): clear all state and abort in-flight requests
 *
 * Streams the Haiku response via SSE for real-time display.
 * Based on useSimplify but manages a multi-turn message array.
 */

import { useState, useCallback, useRef } from "react";

export type ClauseChatStatus = "idle" | "loading" | "error";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface UseClauseChatReturn {
  messages: ChatMessage[];
  status: ClauseChatStatus;
  streamingText: string;
  error: string | null;
  sendMessage: (text: string) => Promise<void>;
  reset: () => void;
}

export function useClauseChat(
  contractId: string,
  selectedText: string,
  contractType: string | null,
  userPartyName: string | null,
  counterpartyName: string | null,
): UseClauseChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<ClauseChatStatus>("idle");
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // Abort any in-flight request.
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      // Append user message immediately.
      const userMessage: ChatMessage = {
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
        const history = messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await fetch(
          `/api/contracts/${contractId}/ai/chat`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              selectedText,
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

        // Stream SSE chunks.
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
              // Append assistant message with accumulated text.
              const assistantMessage: ChatMessage = {
                id: crypto.randomUUID(),
                role: "assistant",
                content: accumulated,
              };
              setMessages((prev) => [...prev, assistantMessage]);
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
    [contractId, selectedText, contractType, userPartyName, counterpartyName, messages],
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setStatus("idle");
    setStreamingText("");
    setError(null);
  }, []);

  return {
    messages,
    status,
    streamingText,
    error,
    sendMessage,
    reset,
  };
}
