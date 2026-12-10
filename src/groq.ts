import { MODEL, UPSTREAM_TIMEOUT_MS } from "./config.ts";
import type { ChatMessage } from "./tokens.ts";

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const PRE_GENERATION_REJECTIONS = new Set([400, 401, 403, 404, 413, 422, 429]);

type GroqResponse = {
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
};

export type Generate = (messages: ChatMessage[], maxOutput: number) => Promise<{
  inputTokens: number;
  outputTokens: number;
  content: string;
  finishReason: string;
}>;

export class UpstreamError extends Error {
  readonly code: string;
  readonly status: number;
  readonly usageUnknown: boolean;

  constructor(code: string, status: number, message: string, usageUnknown: boolean) {
    super(message);
    this.code = code;
    this.status = status;
    this.usageUnknown = usageUnknown;
  }
}

function isTokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 131_072;
}

export function createGroqClient(apiKey: string | undefined, request: typeof fetch = fetch): Generate {
  if (!apiKey) throw new Error("GROQ_API_KEY is required");

  return async function generate(messages, maxOutput) {
    const signal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
    let body: GroqResponse | null;
    try {
      const response = await request(GROQ_CHAT_URL, {
        method: "POST",
        redirect: "error",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          messages,
          max_completion_tokens: maxOutput,
          reasoning_effort: "low",
          include_reasoning: false,
          stream: false,
        }),
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 429) {
          throw new UpstreamError("provider_rate_limited", 503, "The provider is temporarily rate limited.", false);
        }
        throw new UpstreamError(
          "provider_error", 502, "The provider could not complete the request.",
          !PRE_GENERATION_REJECTIONS.has(response.status),
        );
      }
      body = await response.json();
    } catch (error) {
      if (error instanceof UpstreamError) throw error;
      if (signal.aborted) {
        throw new UpstreamError("provider_timeout", 504, "The provider timed out.", true);
      }
      throw new UpstreamError("provider_error", 502, "The provider response was unavailable.", true);
    }

    const inputTokens = body?.usage?.prompt_tokens;
    const outputTokens = body?.usage?.completion_tokens;
    const choice = body?.choices?.[0];
    if (!isTokenCount(inputTokens) || !isTokenCount(outputTokens)
      || !choice || !choice.message || typeof choice.finish_reason !== "string") {
      throw new UpstreamError("provider_invalid_response", 502, "The provider returned an incomplete response.", true);
    }

    return {
      inputTokens,
      outputTokens,
      content: typeof choice.message.content === "string" ? choice.message.content : "",
      finishReason: choice.finish_reason,
    };
  };
}
