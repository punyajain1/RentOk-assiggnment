import { createHash, randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import type { PrismaClient } from "../generated/prisma/client.ts";

declare global {
  namespace Express {
    interface Locals {
      gatewayKeyId: string;
    }
  }
}

export function hashKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

export function createSecret() {
  return `rgw_${randomBytes(32).toString("base64url")}`;
}

export const MAX_REQUEST_BUDGET = 1_000_000_000;

export function parseKeyDetails(label: unknown, requestBudget: unknown) {
  if (typeof label !== "string") return null;
  const trimmedLabel = label.trim();
  if (!trimmedLabel || trimmedLabel.length > 80) return null;
  if (requestBudget === undefined) return { label: trimmedLabel };
  if (typeof requestBudget !== "number" || !Number.isInteger(requestBudget)
    || requestBudget < 1 || requestBudget > MAX_REQUEST_BUDGET) return null;
  return { label: trimmedLabel, requestBudget };
}

export async function issueGatewayKey(db: PrismaClient, details: { label: string; requestBudget?: number }) {
  const key = createSecret();
  const entry = await db.gatewayKey.create({
    data: { ...details, secretHash: hashKey(key) },
    select: { label: true, requestBudget: true },
  });
  return { key, label: entry.label, request_budget: entry.requestBudget };
}

export function authenticate(db: PrismaClient): RequestHandler {
  return async (req, res, next) => {
    const match = /^Bearer (rgw_[A-Za-z0-9_-]{43})$/i.exec(req.get("authorization") ?? "");
    if (match) {
      const key = await db.gatewayKey.findUnique({
        where: { secretHash: hashKey(match[1]) },
        select: { id: true },
      });
      if (key) {
        res.locals.gatewayKeyId = key.id;
        return next();
      }
    }
    res.set("WWW-Authenticate", "Bearer");
    return res.status(401).json({ error: { code: "invalid_api_key", message: "Provide a valid gateway key." } });
  };
}
