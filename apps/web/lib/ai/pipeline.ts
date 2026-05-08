// apps/web/lib/ai/pipeline.ts
//
// AI analysis pipeline orchestrator.
//
// Runs requested features in parallel via independent Claude API calls.
// Each feature has its own prompt template and Zod schema for validation.
//
// Architecture:
//   1. Caller passes extracted Markdown + list of features to run
//   2. Pipeline launches one Claude API call per feature (all in parallel)
//   3. Each result is validated against its Zod schema
//   4. Results are returned once all parallel calls complete
//
// Delivery model (v1):
//   Simple JSON response — the analyze API route calls analyzeContract()
//   and returns all results in a single JSON response. This keeps the
//   implementation simple while we validate prompt quality and accuracy.
//
// Streaming:
//   All Claude calls use the streaming API internally to avoid the SDK's
//   10-minute timeout on large max_tokens values. The stream is collected
//   server-side into a complete string — the API route still returns a
//   single JSON response to the frontend (no SSE to the client yet).
//
// Future (SSE to client):
//   The pipeline already uses Promise.allSettled for parallel execution.
//   To switch to SSE, wrap analyzeContract() in an async generator that
//   yields results as each promise settles (fastest first). The API route
//   would then use a ReadableStream to send SSE events. Only the route
//   layer changes — the pipeline internals remain the same.
//
// Structured outputs:
//   Features with a JSON schema in aiJsonSchemas use the Claude API's
//   output_config.format for grammar-constrained output. The response is
//   guaranteed to be valid JSON matching the schema — no retry loop needed.
//   Currently uses client.beta.messages (SDK 0.78.0 has output_config in
//   beta only). When the SDK ships GA support, switch to client.messages
//   and use zodOutputFormat() helper. See: structured-outputs docs.
//
// Error handling:
//   - Response truncation: detected via stop_reason === "max_tokens"
//   - Structured output path: no retries (grammar-constrained)
//   - Legacy path: JSON parse failures retry once, Zod failures retry once
//   - Claude API errors: categorized (rate limit, API error, unknown)
//   - Partial results: a failure in one feature doesn't block others

import Anthropic from "@anthropic-ai/sdk";
import { aiResultSchemas, aiJsonSchemas, aiStructuredOutputTransforms, type ChangeSummary } from "./schemas";
import { AI_MODELS, AI_MAX_TOKENS, AI_THINKING_CONFIG, AI_EFFORT_CONFIG } from "./config";
import type { AiFeatureType } from "@pact/db";
import { buildTriagePrompt } from "./prompts/triage";
import { buildReviewPrompt } from "./prompts/review";
import { buildPreSigningPrompt } from "./prompts/pre-signing";

// ─── Types ──────────────────────────────────────────────────────────────────────

export interface AnalysisRequest {
  contractId: string;
  docVersion: string;
  markdown: string;
  metadata: {
    contractType: string | null;
    wordCount: number;
    clauseCount: number;
    redlineCount: number;
    commentCount: number;
  };
  features: AiFeatureType[];
  triggeredBy: string;
  /** Which party the caller represents — needed by review prompt */
  callerParty: "internal" | "counterparty";
  /** Display names for the parties — used in review/triage/pre-signing prompt context */
  partyNames?: {
    internal: string;
    counterparty: string;
  };
  /** Defined terms used in the contract to refer to each party (e.g. "Client" / "Provider") */
  definedTerms?: {
    internal: string;
    counterparty: string;
  };
  /** Whether this is a full analysis or a delta (changes-only) review. Defaults to "full". */
  analysisType?: "full" | "delta";
  /** For delta reviews: only analyze changes after this date */
  baselineDate?: Date;
  /** For delta reviews: scope findings to one party's changes */
  partyFilter?: "counterparty" | "internal";
  /** For delta reviews: summary of what changed since baseline */
  changeSummary?: ChangeSummary;
  /** Maps party display names to their role — used by delta review for party scoping */
  partyMap?: Record<string, "internal" | "counterparty">;
  /** Skip structured output grammar constraint (for A/B testing latency).
   *  When true, falls back to the retry path even for features with JSON schemas.
   *  TODO: Remove once structured output performance is evaluated. */
  skipStructuredOutput?: boolean;
  /** Override thinking budget_tokens for A/B testing. TODO: Remove after tuning. */
  overrideBudgetTokens?: number;
  /** Override effort level for A/B testing. TODO: Remove after tuning. */
  overrideEffort?: string;
  /** Disable thinking entirely for A/B testing. TODO: Remove after tuning. */
  disableThinking?: boolean;
}

export interface FeatureResult {
  feature: AiFeatureType;
  result: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
}

export interface FeatureError {
  feature: AiFeatureType;
  error: string;
  code?: number;
}

// ─── Prompt Router ──────────────────────────────────────────────────────────────

/**
 * Route a feature type to its prompt builder.
 *
 * Only triage is implemented in Phase 7a v1 — other features will be
 * added here as their prompts are built and tested.
 */
function getPrompt(
  feature: AiFeatureType,
  request: AnalysisRequest,
): { system: string; user: string } {
  switch (feature) {
    case "triage":
      return buildTriagePrompt({
        markdown: request.markdown,
        metadata: request.metadata,
        callerParty: request.callerParty,
        ...(request.partyNames ? { partyNames: request.partyNames } : {}),
        ...(request.definedTerms ? { definedTerms: request.definedTerms } : {}),
      });
    case "review":
      return buildReviewPrompt({
        markdown: request.markdown,
        metadata: request.metadata,
        callerParty: request.callerParty,
        ...(request.partyNames ? { partyNames: request.partyNames } : {}),
        ...(request.definedTerms ? { definedTerms: request.definedTerms } : {}),
        // Pass delta config when this is a delta review — adds [DELTA REVIEW
        // INSTRUCTIONS] to the user message while keeping system prompt stable.
        ...(request.analysisType === "delta"
          ? {
              delta: {
                ...(request.partyFilter ? { partyFilter: request.partyFilter } : {}),
                ...(request.baselineDate ? { baselineDate: request.baselineDate } : {}),
                ...(request.partyMap ? { partyMap: request.partyMap } : {}),
              },
            }
          : {}),
      });
    case "pre_signing":
      return buildPreSigningPrompt({
        markdown: request.markdown,
        metadata: request.metadata,
        ...(request.partyNames ? { partyNames: request.partyNames } : {}),
        ...(request.definedTerms ? { definedTerms: request.definedTerms } : {}),
      });
    default:
      throw new Error(
        `Prompt not implemented for feature: ${feature}. ` +
          `Only 'triage', 'review', and 'pre_signing' are available.`
      );
  }
}

// ─── Claude Client ──────────────────────────────────────────────────────────────

// Lazy singleton — only created when first needed. Avoids errors when
// ANTHROPIC_API_KEY is not set (e.g. in test environments).
let _anthropic: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_anthropic) {
    _anthropic = new Anthropic();
  }
  return _anthropic;
}

// ─── Streaming Helper ────────────────────────────────────────────────────────────

/**
 * Call Claude via the streaming API and collect the full response.
 *
 * We use streaming for ALL calls (not just large ones) to avoid the SDK's
 * 10-minute timeout that triggers when max_tokens is high. The stream is
 * fully consumed server-side — the caller gets the same shape as a non-
 * streaming response.
 *
 * When `jsonSchema` is provided, uses the beta API with `output_config.format`
 * for grammar-constrained output. This guarantees the response is valid JSON
 * matching the schema — no retry loop needed for parse/validation failures.
 */
interface StreamedResponse {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  stopReason: string | null;
}

async function callClaude(params: {
  model: string;
  maxTokens: number;
  system: string;
  messages: Anthropic.MessageParam[];
  /** Thinking config (e.g. { type: "enabled", budget_tokens: 5000 }) */
  thinking?: object;
  /** Effort level for reasoning depth (e.g. "medium"). Combined with thinking
   *  to control how aggressively Claude reasons. See config.ts for details. */
  effort?: string;
  /** JSON Schema for structured output. When provided, uses the beta API
   *  with output_config.format to grammar-constrain Claude's response. */
  jsonSchema?: object;
}): Promise<StreamedResponse> {
  const client = getClient();

  // Build output_config — may contain format (structured output) and/or effort.
  const outputConfig: Record<string, unknown> = {};
  if (params.effort) {
    outputConfig.effort = params.effort;
  }

  if (params.jsonSchema) {
    // Use the beta API for grammar-constrained structured output.
    // The response is guaranteed to be valid JSON matching the schema.
    outputConfig.format = {
      type: "json_schema" as const,
      schema: params.jsonSchema,
    };

    const stream = client.beta.messages.stream({
      model: params.model,
      max_tokens: params.maxTokens,
      system: params.system,
      messages: params.messages,
      ...(params.thinking ? { thinking: params.thinking } : {}),
      output_config: outputConfig,
    // Cast needed: output_config.json_schema is a beta API field not yet in SDK types.
    } as any); // eslint-disable-line

    const finalMessage = await stream.finalMessage();

    const textBlocks = finalMessage.content.filter((b) => b.type === "text");
    const text = textBlocks.map((b) => (b as { type: "text"; text: string }).text).join("");

    return {
      text,
      model: finalMessage.model,
      inputTokens: finalMessage.usage.input_tokens,
      outputTokens: finalMessage.usage.output_tokens,
      stopReason: finalMessage.stop_reason,
    };
  }

  // Standard (non-structured) path — used for features without a JSON schema.
  const stream = client.messages.stream({
    model: params.model,
    max_tokens: params.maxTokens,
    system: params.system,
    messages: params.messages,
    ...(params.thinking ? { thinking: params.thinking } : {}),
    ...(Object.keys(outputConfig).length > 0 ? { output_config: outputConfig } : {}),
  } as Parameters<typeof client.messages.stream>[0]);

  const finalMessage = await stream.finalMessage();

  // When thinking is enabled (manual or adaptive), the response may contain
  // both "thinking" and "text" content blocks. Only extract text blocks.
  const textBlocks = finalMessage.content.filter((b) => b.type === "text");
  const text = textBlocks.map((b) => (b as { type: "text"; text: string }).text).join("");

  return {
    text,
    model: finalMessage.model,
    inputTokens: finalMessage.usage.input_tokens,
    outputTokens: finalMessage.usage.output_tokens,
    stopReason: finalMessage.stop_reason,
  };
}

// ─── JSON Extraction ─────────────────────────────────────────────────────────────

/** Strip markdown fences from Claude's response if present. */
function extractJson(rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("```")) {
    return trimmed.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  }
  return trimmed;
}

// ─── Per-Feature Runner ─────────────────────────────────────────────────────────

/**
 * Run a single feature: build prompt → call Claude (streaming) → validate output.
 *
 * Two paths depending on whether a JSON schema is available for structured output:
 *
 * **With structured output** (jsonSchema exists in aiJsonSchemas):
 *   Claude's response is grammar-constrained to match the schema. JSON parse
 *   is guaranteed to succeed. We still validate with Zod as a defense-in-depth
 *   check, but skip the retry loop — if Zod fails here, it's a schema mismatch
 *   bug, not a Claude output quality issue.
 *
 * **Without structured output** (legacy path):
 *   On JSON parse failure, retries once asking Claude to return valid JSON.
 *   On Zod validation failure, retries once with schema error details.
 *
 * Both paths detect truncation (stop_reason === "max_tokens") and throw immediately.
 */
async function runFeature(
  feature: AiFeatureType,
  request: AnalysisRequest
): Promise<FeatureResult> {
  const prompt = getPrompt(feature, request);
  const schema = aiResultSchemas[feature];
  const jsonSchema = request.skipStructuredOutput
    ? undefined
    : aiJsonSchemas[feature as keyof typeof aiJsonSchemas];
  const model = AI_MODELS[feature];
  const maxTokens = AI_MAX_TOKENS[feature];
  const thinkingConfig = request.disableThinking
    ? undefined
    : request.overrideBudgetTokens
      ? { type: "enabled" as const, budget_tokens: request.overrideBudgetTokens }
      : AI_THINKING_CONFIG[feature];
  const effortConfig = request.overrideEffort ?? AI_EFFORT_CONFIG[feature];
  const startTime = Date.now();

  const response = await callClaude({
    model,
    maxTokens,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
    ...(thinkingConfig ? { thinking: thinkingConfig } : {}),
    ...(effortConfig ? { effort: effortConfig } : {}),
    ...(jsonSchema ? { jsonSchema } : {}),
  });

  // Detect truncation — if Claude hit max_tokens, the JSON will be incomplete.
  if (response.stopReason === "max_tokens") {
    throw new Error(
      `AI response was truncated — the document is too complex for a complete analysis. ` +
      `Try accepting or rejecting some tracked changes to simplify it, then re-run.`
    );
  }

  if (!response.text) {
    throw new Error(`Claude returned no text content for feature: ${feature}`);
  }

  // ── Structured output path (grammar-constrained) ───────────────────────────
  // JSON is guaranteed valid by the API. Parse directly, then optionally
  // transform (for features with flat schemas that need reshaping), then
  // validate with the strict Zod schema as defense-in-depth.
  if (jsonSchema) {
    const rawJson = JSON.parse(response.text);

    // Apply transform if one exists (e.g. review: flat → discriminated union).
    // Features without transforms (e.g. triage) pass through unchanged.
    const transform = aiStructuredOutputTransforms[feature as keyof typeof aiStructuredOutputTransforms];
    const json = transform ? transform(rawJson) : rawJson;

    const parseResult = schema.safeParse(json);
    if (!parseResult.success) {
      // This should not happen with grammar-constrained output + correct
      // transform. Log for debugging but still return the raw JSON — the
      // grammar guarantees it matches the JSON Schema even if Zod is stricter.
      console.error(
        `[ai/pipeline] Zod validation failed on structured output for ${feature}. ` +
        `This likely means the Zod schema is stricter than the JSON Schema, ` +
        `or the transform has a bug. ` +
        `Errors: ${parseResult.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ")}`
      );
    }
    return {
      feature,
      result: parseResult.success ? parseResult.data : json,
      model: response.model,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      durationMs: Date.now() - startTime,
    };
  }

  // ── Legacy path (unstructured output with retry) ───────────────────────────
  // Used for features without a JSON schema in aiJsonSchemas.

  const rawText = response.text.trim();
  const jsonText = extractJson(rawText);

  let totalInputTokens = response.inputTokens;
  let totalOutputTokens = response.outputTokens;

  let json: unknown;
  try {
    json = JSON.parse(jsonText);
  } catch {
    // Retry once with error correction
    const retryResponse = await callClaude({
      model,
      maxTokens,
      system: prompt.system,
      messages: [
        { role: "user", content: prompt.user },
        { role: "assistant", content: rawText },
        {
          role: "user",
          content:
            "Your response was not valid JSON. Please respond with ONLY valid JSON, no markdown fences or explanatory text.",
        },
      ],
    });

    totalInputTokens += retryResponse.inputTokens;
    totalOutputTokens += retryResponse.outputTokens;

    if (!retryResponse.text) {
      throw new Error(`Claude retry returned no text for feature: ${feature}`);
    }

    const retryJsonStr = extractJson(retryResponse.text.trim());
    json = JSON.parse(retryJsonStr); // Let it throw if still invalid
  }

  // Validate against Zod schema
  const parseResult = schema.safeParse(json);
  if (!parseResult.success) {
    // Retry once with schema error details
    const retryResponse = await callClaude({
      model,
      maxTokens,
      system: prompt.system,
      messages: [
        { role: "user", content: prompt.user },
        { role: "assistant", content: rawText },
        {
          role: "user",
          content: `Your response did not match the required JSON schema. Errors:\n${parseResult.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n")}\n\nPlease try again with valid JSON matching the exact schema.`,
        },
      ],
    });

    totalInputTokens += retryResponse.inputTokens;
    totalOutputTokens += retryResponse.outputTokens;

    if (!retryResponse.text) {
      throw new Error(
        `Claude schema retry returned no text for feature: ${feature}`
      );
    }

    const retryJsonStr = extractJson(retryResponse.text.trim());
    const retryJson = JSON.parse(retryJsonStr);
    const retryParseResult = schema.safeParse(retryJson);
    if (!retryParseResult.success) {
      throw new Error(
        `Schema validation failed after retry for ${feature}: ${retryParseResult.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ")}`
      );
    }

    return {
      feature,
      result: retryParseResult.data,
      model: response.model,
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      durationMs: Date.now() - startTime,
    };
  }

  return {
    feature,
    result: parseResult.data,
    model: response.model,
    inputTokens: totalInputTokens,
    outputTokens: totalOutputTokens,
    durationMs: Date.now() - startTime,
  };
}

// ─── Public API ─────────────────────────────────────────────────────────────────

/**
 * Run all requested features in parallel.
 *
 * Returns results for successful features and errors for failed ones.
 * A failure in one feature does NOT block others — each is independent.
 *
 * Uses Promise.allSettled so we always get a result (fulfilled or rejected)
 * for every feature, even if some fail.
 */
export async function analyzeContract(request: AnalysisRequest): Promise<{
  results: FeatureResult[];
  errors: FeatureError[];
}> {
  const settled = await Promise.allSettled(
    request.features.map((feature) => runFeature(feature, request))
  );

  const results: FeatureResult[] = [];
  const errors: FeatureError[] = [];

  for (let i = 0; i < settled.length; i++) {
    const outcome = settled[i]!;
    const feature = request.features[i]!;

    if (outcome.status === "fulfilled") {
      results.push(outcome.value);
    } else {
      const error = outcome.reason;
      if (error instanceof Anthropic.RateLimitError) {
        errors.push({
          feature,
          error: "Rate limited by Claude API. Please try again shortly.",
          code: 429,
        });
      } else if (error instanceof Anthropic.APIError) {
        errors.push({
          feature,
          error: `Claude API error: ${error.message}`,
          code: error.status,
        });
      } else {
        errors.push({
          feature,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }
  }

  return { results, errors };
}
