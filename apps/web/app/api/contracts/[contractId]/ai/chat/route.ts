/**
 * POST /api/contracts/[contractId]/ai/chat
 *
 * Clause-level chat endpoint. Accepts a selected clause, conversation
 * history, and a new user message. Returns an SSE stream of text chunks
 * from Haiku 4.5.
 *
 * No caching — conversations are ephemeral (React state only).
 *
 * Request body:
 *   { selectedText, messages[], newMessage, contractType?, userPartyName?, counterpartyName? }
 *
 * Streaming format (text/event-stream):
 *   data: {"type":"chunk","text":"partial text..."}
 *   data: {"type":"done"}
 *   data: {"type":"error","error":"message"}
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { resolveContractAccess } from "@/lib/contract-access";
import { createChildLogger } from "@pact/logger";
import { CLAUSE_CHAT_MODEL, CLAUSE_CHAT_MAX_TOKENS } from "@/lib/ai/config";
import { extractDefinedTerms } from "@/lib/ai/party-detection";
import {
  CLAUSE_CHAT_MAX_CHARS,
  CLAUSE_CHAT_MAX_MESSAGES,
  CLAUSE_CHAT_MAX_MESSAGE_LENGTH,
  validateClauseChatInput,
} from "@/lib/ai/clause-chat";
import {
  buildClauseChatSystemPrompt,
  buildClauseChatMessages,
} from "@/lib/ai/prompts/clause-chat";

type Params = { params: Promise<{ contractId: string }> };

// ─── Request Schema ──────────────────────────────────────────────────────────

const chatRequestSchema = z.object({
  selectedText: z.string().min(1).max(CLAUSE_CHAT_MAX_CHARS),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(CLAUSE_CHAT_MAX_MESSAGE_LENGTH),
      }),
    )
    .max(CLAUSE_CHAT_MAX_MESSAGES)
    .default([]),
  newMessage: z.string().min(1).max(CLAUSE_CHAT_MAX_MESSAGE_LENGTH),
  contractType: z.string().nullable().optional(),
  userPartyName: z.string().nullable().optional(),
  counterpartyName: z.string().nullable().optional(),
});

// ─── Anthropic Client ────────────────────────────────────────────────────────

let _anthropic: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_anthropic) {
    _anthropic = new Anthropic();
  }
  return _anthropic;
}

// ─── POST ────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  // Parse request body.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { selectedText, messages, newMessage } = parsed.data;

  // Validate input.
  const validation = validateClauseChatInput(selectedText, messages, newMessage);
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error },
      { status: 422 },
    );
  }

  // Build prompt with contract metadata from the DB row (same as simplify route).
  const contractType =
    parsed.data.contractType ?? null;
  const userPartyName =
    context.contract.userPartyName ?? parsed.data.userPartyName ?? null;
  const counterpartyName =
    context.contract.counterpartyName ?? parsed.data.counterpartyName ?? null;

  // Extract defined terms from quick scan (e.g. "Client" / "Provider").
  const definedTerms = extractDefinedTerms(context.contract.quickScan);

  const promptInput = {
    selectedText,
    contractType,
    userPartyName,
    counterpartyName,
    definedTerms,
  };

  const systemPrompt = buildClauseChatSystemPrompt(promptInput);
  const apiMessages = buildClauseChatMessages(promptInput, messages, newMessage);

  log.info({
    event: "ai.clause_chat.start",
    messageCount: messages.length + 1,
    textLength: selectedText.length,
  });

  const startTime = Date.now();

  // ── Stream from Haiku ──────────────────────────────────────────────────

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const client = getClient();
        const messageStream = client.messages.stream({
          model: CLAUSE_CHAT_MODEL,
          max_tokens: CLAUSE_CHAT_MAX_TOKENS,
          system: systemPrompt,
          messages: apiMessages,
        });

        messageStream.on("text", (chunk) => {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "chunk", text: chunk })}\n\n`,
            ),
          );
        });

        const finalMessage = await messageStream.finalMessage();
        const durationMs = Date.now() - startTime;

        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`),
        );

        log.info({
          event: "ai.clause_chat.complete",
          durationMs,
          inputTokens: finalMessage.usage.input_tokens,
          outputTokens: finalMessage.usage.output_tokens,
        });

        controller.close();
      } catch (err) {
        const errorMsg =
          err instanceof Anthropic.RateLimitError
            ? "Rate limited — please try again shortly."
            : err instanceof Anthropic.APIError
              ? `AI service error: ${err.message}`
              : err instanceof Error
                ? err.message
                : "Unknown error";

        log.error({
          event: "ai.clause_chat.error",
          error: errorMsg,
        });

        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "error", error: errorMsg })}\n\n`,
          ),
        );
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
