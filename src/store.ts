import Database from "better-sqlite3";

export interface UsageEvent {
  id?: number;
  ts: number; // unix ms
  provider: string; // openai | anthropic | ollama | custom
  model: string;
  appKey: string; // caller identity (from x-costwire-app header), "default" if absent
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  costUsd: number;
  status: number; // upstream HTTP status
  userPrompt?: string; // stored only when COSTWIRE_STORE_PROMPTS=1
  systemPrompt?: string;
  response?: string;
}

export interface Stats {
  totals: {
    requests: number;
    promptTokens: number;
    completionTokens: number;
    costUsd: number;
    avgLatencyMs: number;
  };
  byModel: Array<{
    model: string;
    requests: number;
    tokens: number;
    costUsd: number;
    avgLatencyMs: number;
  }>;
  byApp: Array<{ appKey: string; requests: number; costUsd: number }>;
  daily: Array<{ day: string; requests: number; costUsd: number }>;
}

export class Store {
  private db: Database.Database;

  constructor(path = process.env.COSTWIRE_DB ?? "costwire.db") {
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        app_key TEXT NOT NULL DEFAULT 'default',
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        status INTEGER NOT NULL DEFAULT 200,
        user_prompt TEXT,
        system_prompt TEXT,
        response TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
      CREATE INDEX IF NOT EXISTS idx_events_model ON events(model);
    `);
  }

  insert(e: UsageEvent): number {
    const res = this.db
      .prepare(
        `INSERT INTO events
         (ts, provider, model, app_key, prompt_tokens, completion_tokens,
          latency_ms, cost_usd, status, user_prompt, system_prompt, response)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        e.ts,
        e.provider,
        e.model,
        e.appKey,
        e.promptTokens,
        e.completionTokens,
        e.latencyMs,
        e.costUsd,
        e.status,
        e.userPrompt ?? null,
        e.systemPrompt ?? null,
        e.response ?? null,
      );
    return Number(res.lastInsertRowid);
  }

  stats(sinceMs = Date.now() - 30 * 24 * 3600 * 1000): Stats {
    const totals = this.db
      .prepare(
        `SELECT COUNT(*) requests,
                COALESCE(SUM(prompt_tokens),0) promptTokens,
                COALESCE(SUM(completion_tokens),0) completionTokens,
                COALESCE(SUM(cost_usd),0) costUsd,
                COALESCE(AVG(latency_ms),0) avgLatencyMs
         FROM events WHERE ts >= ?`,
      )
      .get(sinceMs) as Stats["totals"];

    const byModel = this.db
      .prepare(
        `SELECT model,
                COUNT(*) requests,
                SUM(prompt_tokens + completion_tokens) tokens,
                SUM(cost_usd) costUsd,
                AVG(latency_ms) avgLatencyMs
         FROM events WHERE ts >= ? GROUP BY model ORDER BY costUsd DESC`,
      )
      .all(sinceMs) as Stats["byModel"];

    const byApp = this.db
      .prepare(
        `SELECT app_key appKey, COUNT(*) requests, SUM(cost_usd) costUsd
         FROM events WHERE ts >= ? GROUP BY app_key ORDER BY costUsd DESC`,
      )
      .all(sinceMs) as Stats["byApp"];

    const daily = this.db
      .prepare(
        `SELECT date(ts/1000, 'unixepoch') day,
                COUNT(*) requests, SUM(cost_usd) costUsd
         FROM events WHERE ts >= ? GROUP BY day ORDER BY day`,
      )
      .all(sinceMs) as Stats["daily"];

    return { totals, byModel, byApp, daily };
  }

  recent(limit = 50): UsageEvent[] {
    return this.db
      .prepare(
        `SELECT id, ts, provider, model, app_key appKey,
                prompt_tokens promptTokens, completion_tokens completionTokens,
                latency_ms latencyMs, cost_usd costUsd, status
         FROM events ORDER BY ts DESC LIMIT ?`,
      )
      .all(limit) as UsageEvent[];
  }

  close(): void {
    this.db.close();
  }
}
