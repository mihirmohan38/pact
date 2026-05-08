/**
 * POST /api/contracts/[contractId]/ai/finding-chat
 *
 * Finding-level chat endpoint. Accepts a finding's context, conversation
 * history, the current suggestion (which may have been refined in earlier
 * turns), and a new user message. Returns an SSE stream of JSON chunks
 * from Haiku 4.5.
 *
 * Intent detection is handled by the LLM — no mode toggle. The response
 * always contains { message, suggestion } where suggestion is null for
 * clarifications and a full revised clause for refinements.
 *
 * No caching — conversations are ephemeral (React state only).
 *
 * Request body:
 *   {
 *     finding: ReviewFinding,
 *     currentSuggestion: string | null,
 *     messages: { role, content }[],
 *     newMessage: string,
 *     contractType?: string,
 *     userPartyName?: string,
 *     counterpartyName?: string,
 *   }
 *
 * Streaming format (text/event-stream):
 *   data: {"type":"chunk","text":"partial JSON text..."}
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
  CLAUSE_CHAT_MAX_MESSAGES,
  CLAUSE_CHAT_MAX_MESSAGE_LENGTH,
} from "@/lib/ai/clause-chat";
import {
  buildFindingChatSystemPrompt,
  buildFindingChatMessages,
} from "@/lib/ai/prompts/finding-chat";

type Params = { params: Promise<{ contractId: string }> };

// ─── Request Schema ──────────────────────────────────────────────────────────

const findingSchema = z.object({
  anchorId: z.string(),
  clause: z.string(),
  severity: z.enum(["critical", "notable", "informational"]),
  category: z.enum(["risk", "one_sided", "missing", "vague", "consistency", "delete"]),
  finding: z.string(),
  rationale: z.string(),
  negotiability: z.enum(["high", "medium", "low", "none"]),
  customerData: z.boolean(),
  escalateTo: z.array(z.enum(["legal", "privacy", "compliance", "fincrime", "finance", "engineering", "security", "commercial"])),
  currentLanguage: z.string().nullable(),
  suggestedLanguage: z.string().nullable(),
  insertAfter: z.string().nullable(),
  linkedMarkId: z.string().nullable().default(null),
});

const findingChatRequestSchema = z.object({
  finding: findingSchema,
  currentSuggestion: z.string().nullable(),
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

  const parsed = findingChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { finding, currentSuggestion, messages, newMessage } = parsed.data;

  // Basic validation — message not empty (Zod handles min(1)) and under limit.
  if (messages.length >= CLAUSE_CHAT_MAX_MESSAGES) {
    return NextResponse.json(
      { error: `Conversation limit reached (${CLAUSE_CHAT_MAX_MESSAGES} messages). Close and start a new chat.` },
      { status: 422 },
    );
  }

  // Build prompt with contract metadata from the DB row.
  const contractType = parsed.data.contractType ?? null;
  const userPartyName =
    context.contract.userPartyName ?? parsed.data.userPartyName ?? null;
  const counterpartyName =
    context.contract.counterpartyName ?? parsed.data.counterpartyName ?? null;

  // Extract defined terms from quick scan (e.g. "Client" / "Provider").
  const definedTerms = extractDefinedTerms(context.contract.quickScan);

  const promptInput = {
    finding,
    currentSuggestion,
    contractType,
    userPartyName,
    counterpartyName,
    definedTerms,
  };

  const systemPrompt = buildFindingChatSystemPrompt(promptInput);
  const apiMessages = buildFindingChatMessages(promptInput, messages, newMessage);

  log.info({
    event: "ai.finding_chat.start",
    findingCategory: finding.category,
    findingSeverity: finding.severity,
    anchorId: finding.anchorId,
    messageCount: messages.length + 1,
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
          event: "ai.finding_chat.complete",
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
          event: "ai.finding_chat.error",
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
