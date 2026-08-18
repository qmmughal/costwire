/** Prices in USD per 1M tokens. Community-maintained — PRs welcome. */
export interface ModelPrice {
  input: number;
  output: number;
}

export const PRICES: Record<string, ModelPrice> = {
  // OpenAI
  "gpt-4o": { input: 2.5, output: 10 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "gpt-4.1": { input: 2, output: 8 },
  "gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "o3-mini": { input: 1.1, output: 4.4 },
  // Anthropic
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-opus-4-8": { input: 15, output: 75 },
  // Local models are free
  "ollama:*": { input: 0, output: 0 },
};

/** Longest-prefix match so "gpt-4o-2024-08-06" resolves to "gpt-4o". */
export function resolvePrice(model: string): ModelPrice | null {
  if (PRICES[model]) return PRICES[model];
  let best: string | null = null;
  for (const key of Object.keys(PRICES)) {
    const prefix = key.endsWith("*") ? key.slice(0, -1) : key;
    if (model.startsWith(prefix) && (!best || prefix.length > best.length)) {
      best = key;
    }
  }
  return best ? PRICES[best] : null;
}

/** Returns cost in USD (not micro-dollars) for a single call. */
export function computeCost(
  model: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const price = resolvePrice(model);
  if (!price) return 0;
  return (
    (promptTokens / 1_000_000) * price.input +
    (completionTokens / 1_000_000) * price.output
  );
}
