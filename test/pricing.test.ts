import { describe, expect, it } from "vitest";
import { computeCost, resolvePrice } from "../src/pricing.js";

describe("pricing", () => {
  it("resolves exact model names", () => {
    expect(resolvePrice("gpt-4o-mini")).toEqual({ input: 0.15, output: 0.6 });
  });

  it("resolves dated snapshots via longest prefix", () => {
    expect(resolvePrice("gpt-4o-2024-08-06")).toEqual(resolvePrice("gpt-4o"));
  });

  it("treats ollama models as free", () => {
    expect(computeCost("ollama:llama3.1", 1_000_000, 1_000_000)).toBe(0);
  });

  it("computes blended cost", () => {
    // 1M in @ $2.5 + 0.5M out @ $10 = 2.5 + 5 = 7.5
    expect(computeCost("gpt-4o", 1_000_000, 500_000)).toBeCloseTo(7.5);
  });

  it("returns 0 for unknown models rather than guessing", () => {
    expect(computeCost("mystery-model-9000", 1000, 1000)).toBe(0);
  });
});
