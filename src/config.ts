export const MODEL = "openai/gpt-oss-20b";
export const MAX_INPUT_TOKENS = 1_000;
export const MAX_OUTPUT_TOKENS = 512;
export const UPSTREAM_TIMEOUT_MS = 15_000;

export type TokenPrices = { input: bigint; output: bigint };

export function readPrices(env: NodeJS.ProcessEnv = process.env): TokenPrices {
  function price(value: string | undefined, fallback: bigint, name: string) {
    if (value === undefined) return fallback;
    if (!/^\d{1,9}$/.test(value)) throw new Error(`Invalid ${name}`);
    return BigInt(value);
  }

  return {
    input: price(env.INPUT_PRICE_NANODOLLARS, 170n, "INPUT_PRICE_NANODOLLARS"),
    output: price(env.OUTPUT_PRICE_NANODOLLARS, 360n, "OUTPUT_PRICE_NANODOLLARS"),
  };
}
