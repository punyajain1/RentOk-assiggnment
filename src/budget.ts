import { MODEL } from "./config.ts";
import type { GatewayKey, PrismaClient } from "../generated/prisma/client.ts";

type KeyBalance = Pick<GatewayKey, "requestBudget" | "usedRequests" | "reservedRequests" | "disabled">;
type Reservation = { id: string; keyId: string };
type Settlement = {
  status: "COMPLETED" | "UNKNOWN" | "REJECTED";
  inputTokens?: number;
  outputTokens?: number;
  costNanodollars?: bigint;
  errorCode?: string;
};

export async function reserve(db: PrismaClient, keyId: string): Promise<Reservation | null> {
  return db.$transaction(async (tx) => {
    const [key] = await tx.$queryRaw<KeyBalance[]>`
      SELECT "requestBudget", "usedRequests", "reservedRequests", "disabled"
      FROM "GatewayKey" WHERE "id" = ${keyId}::uuid FOR UPDATE
    `;
    if (!key || key.disabled || key.usedRequests + key.reservedRequests >= key.requestBudget) return null;

    const log = await tx.usageLog.create({ data: { keyId, model: MODEL } });
    await tx.gatewayKey.update({
      where: { id: keyId },
      data: { reservedRequests: { increment: 1 } },
    });
    return { id: log.id, keyId };
  });
}

export async function settle(db: PrismaClient, reservation: Reservation, result: Settlement) {
  return db.$transaction(async (tx) => {
    const { id, keyId } = reservation;
    const claimed = await tx.usageLog.updateMany({
      where: { id, status: "RESERVED" },
      data: { ...result, settledAt: new Date() },
    });
    if (claimed.count === 0) return;
    await tx.gatewayKey.update({
      where: { id: keyId },
      data: {
        reservedRequests: { decrement: 1 },
        usedRequests: { increment: result.status === "REJECTED" ? 0 : 1 },
      },
    });
  });
}

export async function resetDevelopmentBudget(db: PrismaClient, keyId: string) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "GatewayKey" WHERE "id" = ${keyId}::uuid FOR UPDATE`;
    const pending = await tx.usageLog.findFirst({
      where: { keyId, status: "RESERVED", reservedTokens: null },
      select: { id: true },
    });
    if (pending) return false;

    await tx.gatewayKey.update({
      where: { id: keyId },
      data: { usedRequests: 0, reservedRequests: 0, disabled: false },
    });
    return true;
  });
}

export async function getUsage(db: PrismaClient, keyId: string) {
  return db.$transaction(async (tx) => {
    const key = await tx.gatewayKey.findUniqueOrThrow({
      where: { id: keyId },
      select: { label: true, requestBudget: true, usedRequests: true, reservedRequests: true, disabled: true },
    });
    const totals = await tx.usageLog.aggregate({
      where: { keyId, status: "COMPLETED" },
      _sum: { inputTokens: true, outputTokens: true, costNanodollars: true },
      _count: true,
    });
    return {
      key: key.label,
      request_budget: key.requestBudget,
      used_requests: key.usedRequests,
      reserved_requests: key.reservedRequests,
      available_requests: key.disabled ? 0 : Math.max(0, key.requestBudget - key.usedRequests - key.reservedRequests),
      disabled: key.disabled,
      completed_requests: totals._count,
      input_tokens: totals._sum.inputTokens ?? 0,
      output_tokens: totals._sum.outputTokens ?? 0,
      estimated_cost_usd: formatUsd(totals._sum.costNanodollars ?? 0n),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function formatUsd(nanodollars: bigint) {
  const whole = nanodollars / 1_000_000_000n;
  const fraction = String(nanodollars % 1_000_000_000n).padStart(9, "0");
  return `${whole}.${fraction}`;
}
