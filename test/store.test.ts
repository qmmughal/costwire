import { afterEach, describe, expect, it } from "vitest";
import { Store, type UsageEvent } from "../src/store.js";

const event = (overrides: Partial<UsageEvent> = {}): UsageEvent => ({
  ts: Date.now(),
  provider: "openai",
  model: "gpt-4o-mini",
  appKey: "default",
  promptTokens: 100,
  completionTokens: 50,
  latencyMs: 300,
  costUsd: 0.001,
  status: 200,
  ...overrides,
});

describe("store", () => {
  let store: Store;
  afterEach(() => store?.close());

  it("inserts and aggregates totals", () => {
    store = new Store(":memory:");
    store.insert(event());
    store.insert(event({ model: "claude-haiku-4-5", costUsd: 0.002 }));

    const stats = store.stats();
    expect(stats.totals.requests).toBe(2);
    expect(stats.totals.promptTokens).toBe(200);
    expect(stats.totals.costUsd).toBeCloseTo(0.003);
    expect(stats.byModel).toHaveLength(2);
    expect(stats.byModel[0].model).toBe("claude-haiku-4-5"); // ordered by cost
  });

  it("groups by app key", () => {
    store = new Store(":memory:");
    store.insert(event({ appKey: "checkout" }));
    store.insert(event({ appKey: "checkout" }));
    store.insert(event({ appKey: "support-bot" }));

    const byApp = store.stats().byApp;
    expect(byApp.find((a) => a.appKey === "checkout")?.requests).toBe(2);
  });

  it("excludes events outside the window", () => {
    store = new Store(":memory:");
    store.insert(event({ ts: Date.now() - 90 * 24 * 3600 * 1000 }));
    expect(store.stats().totals.requests).toBe(0);
  });
});
