import { randomUUID } from "node:crypto";
import type { UsageEvent } from "./store.js";

/**
 * Optional deep-observability sink: AgentWire
 * https://github.com/qmmughal/AgentWire
 *
 * CostWire answers "how much are we spending, where, how fast?".
 * AgentWire answers "what exactly went over the wire, and was it safe?"
 * (prompt-injection & PII scanning, packet inspection, replay, audit log).
 *
 * When AGENTWIRE_URL and AGENTWIRE_API_KEY are set, every proxied call is
 * also ingested into AgentWire via its `POST /v1/traces` endpoint, so its
 * security scanner runs on your live traffic with zero extra code.
 */
export interface AgentWireConfig {
  url: string; // e.g. http://localhost:5102
  apiKey: string; // aw_live_...
  agentId?: string; // logical agent name, defaults to CostWire appKey
  fetchImpl?: typeof fetch; // injectable for tests
}

export interface AgentWireTrace {
  traceId: string;
  agentId: string;
  modelProvider: string;
  modelName: string;
  systemPrompt: string;
  userPrompt: string;
  llmResponse: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export class AgentWireExporter {
  /** Exposed for the /api/health endpoint. */
  public exported = 0;
  public failed = 0;

  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AgentWireConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  static fromEnv(env = process.env): AgentWireExporter | null {
    if (!env.AGENTWIRE_URL || !env.AGENTWIRE_API_KEY) return null;
    return new AgentWireExporter({
      url: env.AGENTWIRE_URL,
      apiKey: env.AGENTWIRE_API_KEY,
      agentId: env.AGENTWIRE_AGENT_ID,
    });
  }

  toTrace(event: UsageEvent): AgentWireTrace {
    return {
      traceId: `costwire-${event.id ?? randomUUID()}`,
      agentId: this.config.agentId ?? event.appKey,
      modelProvider: event.provider,
      modelName: event.model,
      systemPrompt: event.systemPrompt ?? "",
      userPrompt: event.userPrompt ?? "",
      llmResponse: event.response ?? "",
      promptTokens: event.promptTokens,
      completionTokens: event.completionTokens,
      latencyMs: event.latencyMs,
    };
  }

  /**
   * Fire-and-forget by design: an unreachable AgentWire must never slow down
   * or fail user traffic. Failures are counted, not thrown.
   */
  async export(event: UsageEvent): Promise<boolean> {
    try {
      const res = await this.fetchImpl(
        new URL("/v1/traces", this.config.url),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": this.config.apiKey,
          },
          body: JSON.stringify(this.toTrace(event)),
        },
      );
      if (res.ok) {
        this.exported++;
        return true;
      }
      this.failed++;
      return false;
    } catch {
      this.failed++;
      return false;
    }
  }
}
