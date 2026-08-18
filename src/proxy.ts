import type { FastifyReply, FastifyRequest } from "fastify";
import { computeCost } from "./pricing.js";
import { resolveProvider, upstreamModelName } from "./providers.js";
import type { Store, UsageEvent } from "./store.js";
import type { AgentWireExporter } from "./agentwire.js";

interface ChatMessage {
  role: string;
  content: unknown;
}

interface ChatBody {
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  [key: string]: unknown;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        typeof part === "object" && part && "text" in part
          ? String((part as { text: unknown }).text)
          : "",
      )
      .join("");
  }
  return "";
}

export interface ProxyDeps {
  store: Store;
  agentwire: AgentWireExporter | null;
  storePrompts: boolean;
  fetchImpl?: typeof fetch;
}

export function makeChatCompletionsHandler(deps: ProxyDeps) {
  const fetchImpl = deps.fetchImpl ?? fetch;

  return async function chatCompletions(
    req: FastifyRequest,
    reply: FastifyReply,
  ) {
    const body = req.body as ChatBody;
    if (!body?.model || !Array.isArray(body.messages)) {
      return reply
        .code(400)
        .send({ error: { message: "model and messages are required" } });
    }

    const provider = resolveProvider(body.model);
    const upstreamKey = provider.apiKeyEnv
      ? process.env[provider.apiKeyEnv]
      : undefined;
    // Callers may bring their own upstream key via Authorization header.
    const authHeader =
      (req.headers.authorization as string | undefined) ??
      (upstreamKey ? `Bearer ${upstreamKey}` : undefined);

    const appKey =
      (req.headers["x-costwire-app"] as string | undefined) ?? "default";

    const upstreamBody = { ...body, model: upstreamModelName(body.model) };
    const started = Date.now();

    let upstream: Response;
    try {
      upstream = await fetchImpl(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: JSON.stringify(upstreamBody),
      });
    } catch (err) {
      return reply.code(502).send({
        error: {
          message: `Upstream ${provider.name} unreachable: ${String(err)}`,
        },
      });
    }

    // Streaming: pass through untouched; usage is only recorded when the
    // caller opts into stream_options.include_usage (roadmap: SSE tap).
    if (body.stream && upstream.body) {
      reply.raw.writeHead(upstream.status, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) {
        reply.raw.write(chunk);
      }
      reply.raw.end();
      recordEvent(deps, {
        ts: started,
        provider: provider.name,
        model: body.model,
        appKey,
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Date.now() - started,
        costUsd: 0,
        status: upstream.status,
      });
      return reply;
    }

    const json = (await upstream.json()) as {
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const latencyMs = Date.now() - started;
    const promptTokens = json.usage?.prompt_tokens ?? 0;
    const completionTokens = json.usage?.completion_tokens ?? 0;

    const event: UsageEvent = {
      ts: started,
      provider: provider.name,
      model: body.model,
      appKey,
      promptTokens,
      completionTokens,
      latencyMs,
      costUsd: computeCost(body.model, promptTokens, completionTokens),
      status: upstream.status,
    };

    if (deps.storePrompts) {
      const sys = body.messages.find((m) => m.role === "system");
      const lastUser = [...body.messages]
        .reverse()
        .find((m) => m.role === "user");
      event.systemPrompt = sys ? textOf(sys.content) : undefined;
      event.userPrompt = lastUser ? textOf(lastUser.content) : undefined;
      event.response = textOf(json.choices?.[0]?.message?.content);
    }

    recordEvent(deps, event);
    return reply.code(upstream.status).send(json);
  };
}

function recordEvent(deps: ProxyDeps, event: UsageEvent): void {
  event.id = deps.store.insert(event);
  // Fire-and-forget: observability must never block the response path.
  void deps.agentwire?.export(event);
}
