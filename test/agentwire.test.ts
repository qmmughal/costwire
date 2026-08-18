import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentWireExporter } from "../src/agentwire.js";
import type { UsageEvent } from "../src/store.js";

/**
 * These tests exercise the exporter against a mock AgentWire instance that
 * mimics the real contract from github.com/qmmughal/AgentWire:
 *   POST /v1/traces, X-API-Key header, JSON trace payload.
 */
const received: Array<{ headers: Record<string, unknown>; body: any }> = [];
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      if (req.url === "/v1/traces" && req.method === "POST") {
        if (req.headers["x-api-key"] !== "aw_live_test") {
          res.writeHead(401).end();
          return;
        }
        received.push({ headers: req.headers, body: JSON.parse(data) });
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "pkt_1" }));
      } else {
        res.writeHead(404).end();
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, () => r()));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});

afterAll(() => server.close());

const event: UsageEvent = {
  id: 42,
  ts: Date.now(),
  provider: "openai",
  model: "gpt-4o-mini",
  appKey: "support-bot",
  promptTokens: 12,
  completionTokens: 8,
  latencyMs: 220,
  costUsd: 0.0001,
  status: 200,
  systemPrompt: "You are a helpful assistant.",
  userPrompt: "Hello",
  response: "Hi there!",
};

describe("AgentWireExporter", () => {
  it("posts a correctly-shaped trace to /v1/traces with X-API-Key", async () => {
    const exporter = new AgentWireExporter({
      url: baseUrl,
      apiKey: "aw_live_test",
    });
    const ok = await exporter.export(event);

    expect(ok).toBe(true);
    expect(exporter.exported).toBe(1);
    const trace = received.at(-1)!.body;
    expect(trace).toMatchObject({
      traceId: "costwire-42",
      agentId: "support-bot", // falls back to CostWire appKey
      modelProvider: "openai",
      modelName: "gpt-4o-mini",
      promptTokens: 12,
      completionTokens: 8,
      latencyMs: 220,
      userPrompt: "Hello",
      llmResponse: "Hi there!",
    });
  });

  it("uses configured agentId over appKey when provided", async () => {
    const exporter = new AgentWireExporter({
      url: baseUrl,
      apiKey: "aw_live_test",
      agentId: "prod-gateway",
    });
    await exporter.export(event);
    expect(received.at(-1)!.body.agentId).toBe("prod-gateway");
  });

  it("counts failures without throwing (bad key)", async () => {
    const exporter = new AgentWireExporter({
      url: baseUrl,
      apiKey: "wrong-key",
    });
    const ok = await exporter.export(event);
    expect(ok).toBe(false);
    expect(exporter.failed).toBe(1);
  });

  it("counts failures without throwing (unreachable host)", async () => {
    const exporter = new AgentWireExporter({
      url: "http://127.0.0.1:1", // nothing listens here
      apiKey: "aw_live_test",
    });
    const ok = await exporter.export(event);
    expect(ok).toBe(false);
    expect(exporter.failed).toBe(1);
  });

  it("fromEnv returns null unless both URL and key are set", () => {
    expect(AgentWireExporter.fromEnv({} as NodeJS.ProcessEnv)).toBeNull();
    expect(
      AgentWireExporter.fromEnv({
        AGENTWIRE_URL: baseUrl,
        AGENTWIRE_API_KEY: "aw_live_test",
      } as NodeJS.ProcessEnv),
    ).toBeInstanceOf(AgentWireExporter);
  });
});
