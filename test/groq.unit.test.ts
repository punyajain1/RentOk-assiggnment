import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_OUTPUT_TOKENS, MODEL, UPSTREAM_TIMEOUT_MS } from "../src/config.ts";
import { createGroqClient } from "../src/groq.ts";
import type { ChatMessage } from "../src/tokens.ts";

const messages: ChatMessage[] = [{ role: "user", content: "Say hello." }];

test("Groq receives a bounded, non-streaming chat and returns its actual usage", async () => {
  const generate = createGroqClient("test-provider-key", async (url, init) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-provider-key");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, MODEL);
    assert.equal(body.stream, false);
    assert.equal(body.max_completion_tokens, MAX_OUTPUT_TOKENS);
    assert.deepEqual(body.messages, messages);
    return Response.json({
      choices: [{ message: { content: "Hello!" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 81, completion_tokens: 5 },
    });
  });

  assert.deepEqual(await generate(messages), {
    inputTokens: 81,
    outputTokens: 5,
    content: "Hello!",
    finishReason: "stop",
  });
});

test("Groq throttling produces a single attempt and a 503 with known rejection", async () => {
  let attempts = 0;
  const generate = createGroqClient("test-provider-key", async () => {
    attempts++;
    return Response.json({ error: { message: "UPSTREAM_DETAILS" } }, { status: 429 });
  });

  await assert.rejects(generate(messages), {
    status: 503,
    code: "provider_rate_limited",
    usageUnknown: false,
    message: "The provider is temporarily rate limited.",
  });
  assert.equal(attempts, 1);
});

test("the adapter treats missing provider usage and upstream failures as unknown usage", async () => {
  const incomplete = Response.json({ choices: [{ message: { content: "Hello!" }, finish_reason: "stop" }] });
  const failed = new Response(null, { status: 500 });

  await assert.rejects(createGroqClient("test-provider-key", async () => incomplete)(messages), {
    status: 502, code: "provider_invalid_response", usageUnknown: true,
  });
  await assert.rejects(createGroqClient("test-provider-key", async () => failed)(messages), {
    status: 502, code: "provider_error", usageUnknown: true,
  });
});

test("the Groq deadline returns a 504 and marks usage as unknown", async (t) => {
  const timeout = t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  const generate = createGroqClient("test-provider-key", async (_url, init) => {
    assert.ok(init?.signal);
    init.signal.throwIfAborted();
    return Response.json({});
  });

  await assert.rejects(generate(messages), {
    status: 504, code: "provider_timeout", usageUnknown: true,
  });
  assert.equal(timeout.mock.callCount(), 1);
  assert.deepEqual(timeout.mock.calls[0].arguments, [UPSTREAM_TIMEOUT_MS]);
});
