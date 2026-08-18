import Fastify from "fastify";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Store } from "./store.js";
import { AgentWireExporter } from "./agentwire.js";
import { makeChatCompletionsHandler, type ProxyDeps } from "./proxy.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface BuildOptions {
  store?: Store;
  agentwire?: AgentWireExporter | null;
  fetchImpl?: typeof fetch;
}

export function buildServer(opts: BuildOptions = {}) {
  const app = Fastify({ logger: false });
  const store = opts.store ?? new Store();
  const agentwire =
    opts.agentwire !== undefined ? opts.agentwire : AgentWireExporter.fromEnv();

  const deps: ProxyDeps = {
    store,
    agentwire,
    storePrompts: process.env.COSTWIRE_STORE_PROMPTS === "1",
    fetchImpl: opts.fetchImpl,
  };

  app.post("/v1/chat/completions", makeChatCompletionsHandler(deps));

  app.get("/api/stats", async (req) => {
    const days = Number((req.query as { days?: string }).days ?? 30);
    return store.stats(Date.now() - days * 24 * 3600 * 1000);
  });

  app.get("/api/events", async () => store.recent(100));

  app.get("/api/health", async () => ({
    ok: true,
    agentwire: agentwire
      ? { enabled: true, exported: agentwire.exported, failed: agentwire.failed }
      : { enabled: false },
  }));

  app.get("/", async (_req, reply) => {
    const html = readFileSync(join(__dirname, "dashboard.html"), "utf-8");
    reply.type("text/html").send(html);
  });

  return { app, store, agentwire };
}
