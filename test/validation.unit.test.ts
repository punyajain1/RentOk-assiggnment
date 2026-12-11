import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_INPUT_TOKENS, MODEL } from "../src/config.ts";
import { MAX_REQUEST_BUDGET, parseKeyDetails } from "../src/keys.ts";
import { estimateInputTokens, exceedsInputLimit, parseChat } from "../src/tokens.ts";
import type { ChatMessage } from "../src/tokens.ts";

test("key validation preserves the default and accepts an explicit request limit", () => {
  assert.deepEqual(parseKeyDetails(" demo ", undefined), { label: "demo" });
  assert.deepEqual(parseKeyDetails("demo", MAX_REQUEST_BUDGET), {
    label: "demo", requestBudget: MAX_REQUEST_BUDGET,
  });
  for (const limit of [0, -1, 1.5, "10", null, MAX_REQUEST_BUDGET + 1]) {
    assert.equal(parseKeyDetails("demo", limit), null);
  }
  assert.equal(parseKeyDetails(" ", 10), null);
});

test("chat validation accepts text history ending in a user message", () => {
  const messages = [
    { role: "system", content: "Use plain text." },
    { role: "user", content: "Hello" },
    { role: "assistant", content: "Hi!" },
    { role: "user", content: "How are you?" },
  ];
  assert.deepEqual(parseChat({ model: MODEL, stream: false, messages }), { messages });
  assert.equal(parseChat({ messages, stream: true }), null);
  assert.equal(parseChat({ messages, model: "unsupported-model" }), null);
  assert.equal(parseChat({ messages: messages.slice(0, 3) }), null);
  assert.equal(parseChat({ messages: [{ role: "user", content: [{ type: "text", text: "Hello" }] }] }), null);
});

test("the input limit includes chat overhead and accepts its boundary", () => {
  const user: ChatMessage = { role: "user", content: "Hello" };
  const system: ChatMessage = { role: "system", content: "Use plain text." };
  assert.ok(estimateInputTokens([user]) > 1);
  assert.ok(estimateInputTokens([system, user]) > estimateInputTokens([user]));
  assert.equal(exceedsInputLimit(MAX_INPUT_TOKENS), false);
  assert.equal(exceedsInputLimit(estimateInputTokens([{ ...user, content: " hello".repeat(1_100) }])), true);
});
