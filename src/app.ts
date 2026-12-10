import express from "express";
import type { ErrorRequestHandler, Response } from "express";
import swaggerUi from "swagger-ui-express";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "../generated/prisma/client.ts";
import { formatUsd, getUsage, reserve, resetDevelopmentBudget, settle } from "./budget.ts";
import { MODEL, readPrices } from "./config.ts";
import type { TokenPrices } from "./config.ts";
import { UpstreamError } from "./groq.ts";
import type { Generate } from "./groq.ts";
import { authenticate, issueGatewayKey, MAX_REQUEST_BUDGET, parseKeyDetails } from "./keys.ts";
import { estimateInputTokens, exceedsInputLimit, parseChat } from "./tokens.ts";
import openApi from "./openapi.json" with { type: "json" };

type AppOptions = {
  db: PrismaClient;
  generate: Generate;
  prices?: TokenPrices;
  logger?: Pick<Console, "info" | "warn" | "error">;
  enableDevBudgetReset?: boolean;
};
type HttpError = Error & { status?: number; type?: string; code?: string };
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const DEMO_PAGE = fileURLToPath(new URL("../public/index.html", import.meta.url));

function sendError(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ error: { code, message } });
}

export function createApp({
  db, generate, prices = readPrices(), logger = console,
  enableDevBudgetReset = process.env.ENABLE_DEV_BUDGET_RESET === "true",
}: AppOptions) {
  const app = express();
  const requireKey = authenticate(db);
  const devResetEnabled = enableDevBudgetReset && process.env.NODE_ENV !== "production";
  app.disable("x-powered-by");

  app.get("/", (_req, res) => res.sendFile(DEMO_PAGE));
  app.get("/openapi.json", (_req, res) => res.json(openApi));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(null, {
    customSiteTitle: "RentOk Gateway API",
    swaggerOptions: { url: "/openapi.json", persistAuthorization: false, validatorUrl: null },
  }));

  app.get("/health", async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      return res.json({ status: "ok" });
    } catch {
      return sendError(res, 503, "database_unavailable", "The database is unavailable.");
    }
  });

  app.get("/usage", requireKey, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({
      ...await getUsage(db, res.locals.gatewayKeyId),
      dev_reset_available: devResetEnabled && LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? ""),
    });
  });

  app.post("/keys", express.json({ limit: "2kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { label, request_budget: requestBudget } = req.body ?? {};
    const details = parseKeyDetails(label, requestBudget);
    if (!details) {
      return sendError(res, 400, "invalid_key_details",
        `Enter a label of 1–80 characters and, optionally, a whole request budget from 1 to ${MAX_REQUEST_BUDGET}.`);
    }
    return res.status(201).json(await issueGatewayKey(db, details));
  });

  if (devResetEnabled) {
    app.post("/usage/reset", requireKey, async (req, res) => {
      res.set("Cache-Control", "no-store");
      if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? "")) {
        return sendError(res, 404, "not_found", "Endpoint not found.");
      }
      const keyId = res.locals.gatewayKeyId;
      if (!await resetDevelopmentBudget(db, keyId)) {
        return sendError(res, 409, "request_in_progress", "Finish the pending request before resetting the budget.");
      }
      logger.info({ event: "dev_budget_reset", keyId });
      return res.json({ ...await getUsage(db, keyId), dev_reset_available: true });
    });
  }

  app.post("/v1/chat/completions", requireKey, express.json({ limit: "32kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    const chat = parseChat(req.body);
    if (!chat) {
      return sendError(res, 400, "invalid_request", "Use text messages and a supported model.");
    }

    const inputEstimate = estimateInputTokens(chat.messages);
    if (exceedsInputLimit(inputEstimate)) {
      return sendError(res, 400, "input_limit_exceeded", "The prompt exceeds the per-request input limit.");
    }

    const keyId = res.locals.gatewayKeyId;
    const reservation = await reserve(db, keyId);
    if (!reservation) {
      logger.info({ event: "request_budget_exceeded", status: 429, keyId });
      return sendError(res, 429, "request_budget_exceeded", "The key has no requests remaining.");
    }

    let result;
    try {
      result = await generate(chat.messages);
    } catch (error) {
      if (!(error instanceof UpstreamError)) throw error;
      await settle(db, reservation, {
        status: error.usageUnknown ? "UNKNOWN" : "REJECTED",
        errorCode: error.code,
      });
      logger.warn({ event: error.code, requestId: reservation.id, usageUnknown: error.usageUnknown });
      return sendError(res, error.status, error.code, error.message);
    }

    const { inputTokens, outputTokens } = result;
    const usedTokens = inputTokens + outputTokens;
    const costNanodollars = BigInt(inputTokens) * prices.input + BigInt(outputTokens) * prices.output;
    await settle(db, reservation, {
      status: "COMPLETED",
      inputTokens,
      outputTokens,
      costNanodollars,
    });

    return res.json({
      id: reservation.id,
      object: "chat.completion",
      model: MODEL,
      choices: [{
        index: 0,
        message: { role: "assistant", content: result.content },
        finish_reason: result.finishReason,
      }],
      usage: {
        prompt_tokens: inputTokens,
        completion_tokens: outputTokens,
        total_tokens: usedTokens,
        estimated_cost_usd: formatUsd(costNanodollars),
      },
    });
  });

  app.use((_req, res) => sendError(res, 404, "not_found", "Endpoint not found."));
  const handleError: ErrorRequestHandler = (error: HttpError, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.too.large") return sendError(res, 413, "body_too_large", "Request body is too large.");
    if (error.status !== undefined && error.status >= 400 && error.status < 500) {
      return sendError(res, error.status, "invalid_body", "The request body could not be parsed.");
    }
    logger.error({ event: "request_failed", type: error.name, code: error.code });
    return sendError(res, 500, "internal_error", "The gateway could not complete the request.");
  };
  app.use(handleError);

  return app;
}
