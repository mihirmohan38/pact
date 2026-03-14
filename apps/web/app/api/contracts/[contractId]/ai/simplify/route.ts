/**
 * POST /api/contracts/[contractId]/ai/simplify
 *
 * Simplify (Plain English Translation) endpoint.
 *
 * Accepts a selected text range and returns a streaming plain English
 * translation using Haiku 4.5. Results are cached by text hash so
 * repeated selections of the same clause are instant.
 *
 * Request body:
 *   { text: string, contractType?: string }
 *
 * Response:
 *   - Cache hit: JSON { result, cached: true }
 *   - Cache miss: SSE stream of text chunks, then final JSON result
 *
 * Streaming format (text/event-stream):
 *   data: {"type":"chunk","text":"partial text..."}
 *   data: {"type":"done","result":{...},"inputTokens":N,"outputTokens":N}
 *   data: {"type":"error","error":"message"}
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { resolveContractAccess } from "@/lib/contract-access";
import { createChildLogger } from "@pact/logger";
import { getCachedAnalyses, cacheAnalysis } from "@/lib/ai/cache";
import { AI_MODELS, AI_MAX_TOKENS } from "@/lib/ai/config";
import { extractDefinedTerms } from "@/lib/ai/party-detection";
import {
  validateSimplifyInput,
  computeSimplifyHash,
  buildSimplifyPrompt,
  parseSimplifyResponse,
} from "@/lib/ai/simplify";

type Params = { params: Promise<{ contractId: string }> };

// ─── Request Schema ──────────────────────────────────────────────────────────

const simplifyRequestSchema = z.object({
  text: z.string(),
  contractType: z.string().nullable().optional(),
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

  const parsed = simplifyRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { text, contractType } = parsed.data;

  // Validate text length.
  const validation = validateSimplifyInput(text);
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error },
      { status: 422 },
    );
  }

  const callerParty = context.party;
  const textHash = computeSimplifyHash(text, contractType ?? null);

  // ── Cache check ──────────────────────────────────────────────────────────
  // Use textHash as docVersion so the same text = cache hit regardless of
  // which document version the user is viewing.

  const cached = await getCachedAnalyses(
    contractId,
    textHash, // text hash as docVersion
    ["translation"],
    callerParty,
  );

  const cacheHit = cached.get("translation");
  if (cacheHit && !cacheHit.stale) {
    log.info({
      event: "ai.simplify.cache_hit",
      textHash,
    });
    return NextResponse.json({
      result: cacheHit.result,
      cached: true,
    });
  }

  // ── Stream from Haiku ──────────────────────────────────────────────────
  // Return an SSE stream so the popover can show text as it arrives.

  // Inject party names from the contract row (set during import or party confirmation).
  const partyNames =
    context.contract.userPartyName && context.contract.counterpartyName
      ? { userPartyName: context.contract.userPartyName, counterpartyName: context.contract.counterpartyName }
      : null;

  // Extract defined terms from quick scan (e.g. "Client" / "Provider").
  const definedTerms = extractDefinedTerms(context.contract.quickScan);

  const prompt = buildSimplifyPrompt(
    validation.trimmedText!,
    contractType ?? null,
    partyNames,
    definedTerms,
  );
  const model = AI_MODELS.translation;
  const maxTokens = AI_MAX_TOKENS.translation;

  log.info({
    event: "ai.simplify.start",
    textHash,
    textLength: validation.trimmedText!.length,
    model,
  });

  const startTime = Date.now();

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const client = getClient();
        const messageStream = client.messages.stream({
          model,
          max_tokens: maxTokens,
          system: prompt.system,
          messages: [{ role: "user", content: prompt.user }],
        });

        let fullText = "";

        messageStream.on("text", (chunk) => {
          fullText += chunk;

          // Stream readable text to the client. Filter out the "---"
          // separator so the user only sees the plain English text.
          // We'll parse the separator server-side after completion.
          const chunkToSend = chunk.replace(/\n?---\n?/g, "\n");
          if (chunkToSend) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: "chunk", text: chunkToSend })}\n\n`)
            );
          }
        });

        const finalMessage = await messageStream.finalMessage();
        const durationMs = Date.now() - startTime;

        // Parse the plain-text response into structured fields.
        const parsedResult = parseSimplifyResponse(
          fullText,
          validation.trimmedText!,
        );

        // Send final result event.
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              type: "done",
              result: parsedResult,
              inputTokens: finalMessage.usage.input_tokens,
              outputTokens: finalMessage.usage.output_tokens,
            })}\n\n`
          )
        );

        // Cache the result (fire-and-forget — don't delay the stream close).
        cacheAnalysis(contractId, textHash, callerParty, {
          feature: "translation",
          result: parsedResult,
          model: finalMessage.model,
          inputTokens: finalMessage.usage.input_tokens,
          outputTokens: finalMessage.usage.output_tokens,
          durationMs,
          triggeredBy: context.session.user.id,
          textHash,
        }).catch((err) => {
          log.error({
            event: "ai.simplify.cache_write_failed",
            error: err instanceof Error ? err.message : "Unknown error",
          });
        });

        log.info({
          event: "ai.simplify.complete",
          textHash,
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
          event: "ai.simplify.error",
          error: errorMsg,
        });

        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "error", error: errorMsg })}\n\n`
          )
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
