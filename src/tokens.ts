import { countTokens } from "gpt-tokenizer/encoding/o200k_harmony";
import { MAX_INPUT_TOKENS, MAX_OUTPUT_TOKENS, MODEL } from "./config.ts";

// Calibrated against Groq GPT-OSS 20B with the gateway's text-only request format.
const GROQ_PROMPT_ALLOWANCE = 72;
const MESSAGE_ALLOWANCE = 6;
const MAX_MESSAGES = 16;
const TEXT_ROLES = ["system", "user", "assistant"] as const;
type TextRole = (typeof TEXT_ROLES)[number];
export type ChatMessage = { role: TextRole; content: string };

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object" || !("role" in value) || !("content" in value)) return false;
  const { role, content } = value;
  return TEXT_ROLES.some((allowed) => allowed === role)
    && typeof content === "string" && content.trim().length > 0;
}

export function parseChat(body: unknown) {
  if (!body || typeof body !== "object" || !("messages" in body)) return null;
  const { messages } = body;
  const outputLimit = "max_completion_tokens" in body ? body.max_completion_tokens : MAX_OUTPUT_TOKENS;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return null;
  if (typeof outputLimit !== "number" || !Number.isInteger(outputLimit)
    || outputLimit < 1 || outputLimit > MAX_OUTPUT_TOKENS) return null;
  if ("stream" in body && body.stream !== undefined && body.stream !== false) return null;
  if ("model" in body && body.model !== undefined && body.model !== MODEL) return null;
  if (!messages.every(isChatMessage) || messages.at(-1)?.role !== "user") return null;

  return {
    messages: messages.map(({ role, content }) => ({ role, content })),
    outputLimit,
  };
}

export function estimateInputTokens(messages: readonly ChatMessage[]) {
  return messages.reduce((count, { content }) => count + MESSAGE_ALLOWANCE
    + countTokens(content, { disallowedSpecial: new Set() }), GROQ_PROMPT_ALLOWANCE);
}

export function exceedsInputLimit(inputTokens: number) {
  return inputTokens > MAX_INPUT_TOKENS;
}
