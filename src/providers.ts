export interface Provider {
  name: string;
  baseUrl: string; // must expose OpenAI-compatible /chat/completions
  apiKeyEnv?: string; // env var holding the upstream key
}

/**
 * Routing is by model-name prefix. All three upstreams speak the
 * OpenAI chat-completions dialect (Anthropic via its /v1/ compatibility
 * layer, Ollama via its built-in OpenAI endpoint).
 */
export function resolveProvider(model: string, env = process.env): Provider {
  if (model.startsWith("claude")) {
    return {
      name: "anthropic",
      baseUrl: env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com/v1",
      apiKeyEnv: "ANTHROPIC_API_KEY",
    };
  }
  if (model.startsWith("ollama:") || env.COSTWIRE_FORCE_OLLAMA === "1") {
    return {
      name: "ollama",
      baseUrl: env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1",
    };
  }
  return {
    name: "openai",
    baseUrl: env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
  };
}

/** "ollama:llama3.1" -> "llama3.1" for the upstream request body. */
export function upstreamModelName(model: string): string {
  return model.startsWith("ollama:") ? model.slice("ollama:".length) : model;
}
