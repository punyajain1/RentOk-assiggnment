import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { createApp } from "../src/app.ts";
import { MODEL } from "../src/config.ts";
import { createGroqClient, UpstreamError } from "../src/groq.ts";
import type { Generate } from "../src/groq.ts";

const databaseUrl = process.env.TEST_DATABASE_URL;
assert.ok(databaseUrl, "Set TEST_DATABASE_URL to a local PostgreSQL test database.");
process.env.NODE_ENV = "test";

const schema = `rentok_test_${randomUUID().replaceAll("-", "")}`;
const migrationUrl = new URL(databaseUrl);
migrationUrl.searchParams.set("schema", schema);
const connectionUrl = new URL(databaseUrl);
connectionUrl.searchParams.delete("schema");
const options = connectionUrl.searchParams.get("options") ?? "";
connectionUrl.searchParams.set("options", `${options} -c search_path=${schema}`.trim());
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: connectionUrl.href, connectionTimeoutMillis: 5_000 }, { schema }),
});

before(async () => {
  const prisma = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
  await promisify(execFile)(process.execPath, [prisma, "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: migrationUrl.href },
    timeout: 30_000,
  });
});

after(async () => {
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

const reply = { inputTokens: 80, outputTokens: 20, content: "Hello!", finishReason: "stop" };
const messages = [{ role: "user", content: "Say hello." }];
const estimatedCost = "0.000020800";

async function startGateway(t: TestContext, generate: Generate, enableDevBudgetReset = false) {
  const server = createApp({
    db,
    generate,
    enableDevBudgetReset,
    prices: { input: 170n, output: 360n },
    logger: { info() {}, warn() {}, error() {} },
  }).listen(0, "127.0.0.1");
  t.after(() => {
    if (!server.listening) return;
    return new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function request(path: string, { method = "GET", key, body }: {
    method?: string;
    key?: string;
    body?: object;
  } = {}) {
    const headers = new Headers({ Accept: "application/json" });
    if (key) headers.set("Authorization", `Bearer ${key}`);
    if (body) headers.set("Content-Type", "application/json");
    const response = await fetch(`${baseUrl}${path}`, {
      method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5_000),
    });
    return { status: response.status, body: await response.json() };
  }

  async function issueKey(label: string, requestBudget?: number): Promise<string> {
    const { status, body } = await request("/keys", {
      method: "POST", body: { label, request_budget: requestBudget },
    });
    assert.equal(status, 201);
    assert.equal(body.label, label);
    assert.equal(body.request_budget, requestBudget ?? 10);
    assert.match(body.key, /^rgw_[A-Za-z0-9_-]{43}$/);
    return body.key;
  }

  return {
    request,
    issueKey,
    chat: (key: string) => request("/v1/chat/completions", { method: "POST", key, body: { messages } }),
    usage: (key?: string) => request("/usage", { key }),
    reset: (key: string) => request("/usage/reset", { method: "POST", key }),
  };
}

test("the key endpoint applies the default budget, stores hashes, and protects usage", async (t) => {
  const gateway = await startGateway(t, async () => reply);
  const key = await gateway.issueKey("default-budget");
  const otherKey = await gateway.issueKey("custom-budget", 3);
  assert.notEqual(key, otherKey);
  const stored = await db.gatewayKey.findUniqueOrThrow({
    where: { secretHash: createHash("sha256").update(key).digest("hex") },
  });
  assert.equal(stored.requestBudget, 10);

  const invalid = await gateway.request("/keys", { method: "POST", body: { label: "bad", request_budget: 0 } });
  assert.equal(invalid.status, 400);
  assert.equal((await gateway.usage()).status, 401);
  const unknownKey = await gateway.usage(`rgw_${"A".repeat(43)}`);
  assert.equal(unknownKey.status, 401);
  assert.equal(unknownKey.body.error.code, "invalid_api_key");
  assert.equal((await gateway.reset(key)).status, 404);
});

test("completed chats persist token spend and usage totals are isolated per key", async (t) => {
  const gateway = await startGateway(t, async () => reply);
  const key = await gateway.issueKey("spend", 2);
  const otherKey = await gateway.issueKey("separate-spend");
  const invalid = await gateway.request("/v1/chat/completions", {
    method: "POST", key, body: { messages, stream: true },
  });
  assert.equal(invalid.status, 400);

  const completion = await gateway.chat(key);
  assert.equal(completion.status, 200);
  assert.equal(completion.body.choices[0].message.content, reply.content);
  assert.deepEqual(completion.body.usage, {
    prompt_tokens: 80, completion_tokens: 20, total_tokens: 100, estimated_cost_usd: estimatedCost,
  });

  const log = await db.usageLog.findUniqueOrThrow({ where: { id: completion.body.id }, include: { key: true } });
  assert.equal(log.key.label, "spend");
  assert.equal(log.model, MODEL);
  assert.equal(log.status, "COMPLETED");
  assert.equal(log.inputTokens, 80);
  assert.equal(log.outputTokens, 20);
  assert.equal(log.costNanodollars, 20_800n);
  assert.ok(log.createdAt instanceof Date);
  assert.ok(log.settledAt instanceof Date);

  const usage = await gateway.usage(key);
  assert.equal(usage.status, 200);
  assert.deepEqual(usage.body, {
    key: "spend", request_budget: 2, used_requests: 1, reserved_requests: 0, available_requests: 1,
    disabled: false, completed_requests: 1, input_tokens: 80, output_tokens: 20,
    estimated_cost_usd: estimatedCost, dev_reset_available: false,
  });
  const separateUsage = await gateway.usage(otherKey);
  assert.equal(separateUsage.body.completed_requests, 0);
  assert.equal(separateUsage.body.estimated_cost_usd, "0.000000000");
});

test("two overlapping chats use at most the last slot and reach Groq only once", async (t) => {
  const providerStarted = Promise.withResolvers<void>();
  const providerReply = Promise.withResolvers<typeof reply>();
  let calls = 0;
  const gateway = await startGateway(t, async () => {
    calls++;
    providerStarted.resolve();
    return calls === 1 ? providerReply.promise : reply;
  });
  const key = await gateway.issueKey("last-slot", 1);
  const chats = [gateway.chat(key), gateway.chat(key)];
  try {
    const denied = await Promise.race(chats);
    assert.equal(denied.status, 429);
    assert.equal(denied.body.error.code, "request_budget_exceeded");
    await Promise.race([
      providerStarted.promise,
      Promise.all(chats).then(() => assert.fail("Neither chat reached the provider")),
    ]);
    assert.equal(calls, 1);
    const pending = await gateway.usage(key);
    assert.equal(pending.body.reserved_requests, 1);
    assert.equal(pending.body.available_requests, 0);
  } finally {
    providerReply.resolve(reply);
    await Promise.allSettled(chats);
  }
  assert.deepEqual((await Promise.all(chats)).map(({ status }) => status).sort(), [200, 429]);
  const settled = await gateway.usage(key);
  assert.equal(settled.body.used_requests, 1);
  assert.equal(settled.body.reserved_requests, 0);
  assert.equal(settled.body.completed_requests, 1);
});

test("upstream throttling releases the slot for the next chat", async (t) => {
  let calls = 0;
  const generate = createGroqClient("test-provider-key", async () => {
    calls++;
    if (calls === 1) return new Response(null, { status: 429 });
    return Response.json({
      choices: [{ message: { content: reply.content }, finish_reason: reply.finishReason }],
      usage: { prompt_tokens: reply.inputTokens, completion_tokens: reply.outputTokens },
    });
  });
  const gateway = await startGateway(t, generate);
  const key = await gateway.issueKey("upstream-throttling", 1);

  const rejected = await gateway.chat(key);
  assert.equal(rejected.status, 503);
  assert.equal(rejected.body.error.code, "provider_rate_limited");
  assert.equal(calls, 1);
  const usage = await gateway.usage(key);
  assert.equal(usage.body.available_requests, 1);
  assert.equal(usage.body.reserved_requests, 0);
  const log = await db.usageLog.findFirstOrThrow({ where: { key: { label: "upstream-throttling" } } });
  assert.equal(log.status, "REJECTED");
  assert.equal(log.errorCode, "provider_rate_limited");
  assert.equal((await gateway.chat(key)).status, 200);
});

test("an ambiguous provider timeout consumes the slot and records unknown usage", async (t) => {
  let calls = 0;
  const gateway = await startGateway(t, async () => {
    calls++;
    throw new UpstreamError("provider_timeout", 504, "The provider timed out.", true);
  });
  const key = await gateway.issueKey("upstream-timeout", 1);
  const timedOut = await gateway.chat(key);
  assert.equal(timedOut.status, 504);
  assert.equal(timedOut.body.error.code, "provider_timeout");

  const log = await db.usageLog.findFirstOrThrow({ where: { key: { label: "upstream-timeout" } } });
  assert.equal(log.status, "UNKNOWN");
  assert.equal(log.inputTokens, null);
  assert.equal(log.outputTokens, null);
  assert.equal(log.costNanodollars, null);
  const usage = await gateway.usage(key);
  assert.equal(usage.body.available_requests, 0);
  assert.equal(usage.body.used_requests, 1);
  assert.equal(usage.body.completed_requests, 0);
  assert.equal((await gateway.chat(key)).status, 429);
  assert.equal(calls, 1);
});

test("a development reset restores the request allowance and preserves lifetime spend", async (t) => {
  const gateway = await startGateway(t, async () => reply, true);
  const key = await gateway.issueKey("development-reset", 1);
  assert.equal((await gateway.chat(key)).status, 200);
  assert.equal((await gateway.chat(key)).status, 429);

  const reset = await gateway.reset(key);
  assert.equal(reset.status, 200);
  assert.equal(reset.body.available_requests, 1);
  assert.equal(reset.body.used_requests, 0);
  assert.equal(reset.body.completed_requests, 1);
  assert.equal(reset.body.estimated_cost_usd, estimatedCost);
});
