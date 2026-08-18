import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildServer } from "../src/server.js";
import { Store } from "../src/store.js";
import { AgentWireExporter } from "../src/agentwire.js";

let upstream: Server;
let upstreamUrl: string;
const awTraces: any[] = [];
let aw: Server;
let awUrl: string;

beforeAll(async () => {
  // Mock OpenAI-compatible upstream
  upstream = createServer((req, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      const body = JSON.parse(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-test",
          model: body.model,
          choices: [{ message: { role: "assistant", content: "Hi there!" } }],
          usage: { prompt_tokens: 12, completion_tokens: 8 },
        }),
      );
    });
  });
  await new Promise<void>((r) => upstream.listen(0, () => r()));
  let addr = upstream.address();
  upstreamUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  // Mock AgentWire
  aw = createServer((req, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      awTraces.push(JSON.parse(data));
      res.writeHead(201).end("{}");
    });
  });
  await new Promise<void>((r) => aw.listen(0, () => r()));
  addr = aw.address();
  awUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  process.env.OPENAI_BASE_URL = upstreamUrl;
  process.env.OPENAI_API_KEY = "sk-test";
  process.env.COSTWIRE_STORE_PROMPTS = "1";
});

afterAll(() => {
  upstream.close();
  aw.close();
});

describe("proxy end-to-end", () => {
  it("forwards the call, records usage + cost, and exports to AgentWire", async () => {
    const store = new Store(":memory:");
    const agentwire = new AgentWireExporter({ url: awUrl, apiKey: "k" });
    const { app } = buildServer({ store, agentwire });

    const res = await app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { "x-costwire-app": "checkout" },
      payload: {
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: "You are a helpful assistant." },
          { role: "user", content: "Hello" },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().choices[0].message.content).toBe("Hi there!");

    // usage recorded
    const stats = store.stats();
    expect(stats.totals.requests).toBe(1);
    expect(stats.totals.promptTokens).toBe(12);
    expect(stats.totals.completionTokens).toBe(8);
    // gpt-4o-mini: 12/1M*0.15 + 8/1M*0.6
    expect(stats.totals.costUsd).toBeCloseTo(
      (12 / 1e6) * 0.15 + (8 / 1e6) * 0.6,
      10,
    );
    expect(stats.byApp[0].appKey).toBe("checkout");

    // exported to AgentWire (fire-and-forget — allow the microtask to land)
    await new Promise((r) => setTimeout(r, 50));
    expect(awTraces).toHaveLength(1);
    expect(awTraces[0]).toMatchObject({
      modelName: "gpt-4o-mini",
      agentId: "checkout",
      userPrompt: "Hello",
      llmResponse: "Hi there!",
    });

    store.close();
  });

  it("rejects malformed requests with 400", async () => {
    const store = new Store(":memory:");
    const { app } = buildServer({ store, agentwire: null });
    const res = await app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      payload: { nope: true },
    });
    expect(res.statusCode).toBe(400);
    store.close();
  });

  it("serves stats and health APIs", async () => {
    const store = new Store(":memory:");
    const { app } = buildServer({ store, agentwire: null });
    const stats = await app.inject({ url: "/api/stats" });
    expect(stats.json().totals.requests).toBe(0);
    const health = await app.inject({ url: "/api/health" });
    expect(health.json()).toEqual({ ok: true, agentwire: { enabled: false } });
    store.close();
  });
});
