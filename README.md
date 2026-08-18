<div align="center">
  <h1>📟 CostWire</h1>
  <p><strong>Self-hosted LLM usage & cost dashboard — Plausible for LLMs</strong></p>
  <p><em>One container. Change one URL. See exactly what your AI features cost.</em></p>
  <p><sub>Sibling project to <a href="https://github.com/qmmughal/AgentWire">AgentWire</a> — CostWire meters the spend, AgentWire inspects the traffic.</sub></p>
</div>

---

## Why

Every team shipping LLM features has the same three questions and no good answer:

1. **How much are we spending** — per model, per app, per day?
2. **How fast are we** — is latency creeping up?
3. **Who's burning the budget** — which feature, which service?

The SaaS answers to this want your prompts on their servers. CostWire is a
**drop-in, OpenAI-compatible proxy** that runs on your own box, writes to a
single SQLite file, and serves a dashboard. No account, no telemetry, no cloud.

## Quickstart (60 seconds)

```bash
docker run -p 4040:4040 -e OPENAI_API_KEY=sk-... ghcr.io/qmmughal/costwire
```

Then change **one line** in your app:

```diff
- baseURL: "https://api.openai.com/v1"
+ baseURL: "http://localhost:4040/v1"
```

Open **http://localhost:4040** — that's the dashboard.

Or without Docker:

```bash
git clone https://github.com/qmmughal/costwire && cd costwire
npm install && npm start
```

## What it does

- **OpenAI-compatible proxy** for OpenAI, Anthropic (via its OpenAI-compat layer),
  and Ollama — routed automatically by model name (`gpt-*`, `claude-*`, `ollama:*`).
- **Cost accounting** with a community-maintained price table (`src/pricing.ts`) —
  longest-prefix matching so dated snapshots like `gpt-4o-2024-08-06` price correctly.
- **Per-app attribution** — send an `x-costwire-app: checkout` header and every
  request is grouped by feature/service on the dashboard.
- **Latency, token, and request trends** — 30-day daily spend sparkline,
  per-model and per-app breakdowns.
- **SQLite storage** — one file, WAL mode, trivially backed up.
- **Bring-your-own-key passthrough** — callers can send their own `Authorization`
  header, or the proxy injects `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` from env.

Prompts and responses are **not stored by default**. Set
`COSTWIRE_STORE_PROMPTS=1` to keep them (useful for debugging and for the
AgentWire integration below).

## 🛡️ Deep observability & security: AgentWire integration

CostWire tells you *how much and how fast*. For *what exactly went over the wire
and was it safe*, it pairs natively with
[**AgentWire**](https://github.com/qmmughal/AgentWire) — an open-source
observability & security gateway for AI agents (prompt-injection detection,
PII scanning, packet inspection, replay, audit log).

Set two environment variables and every proxied call is also ingested into
AgentWire's `POST /v1/traces` pipeline, where its security scanner runs inline:

```bash
AGENTWIRE_URL=http://localhost:5102        # your AgentWire instance
AGENTWIRE_API_KEY=aw_live_...              # from AgentWire's /v1/setup
AGENTWIRE_AGENT_ID=prod-gateway            # optional; defaults to x-costwire-app
COSTWIRE_STORE_PROMPTS=1                    # so traces carry prompt/response text
```

Export is **fire-and-forget**: an unreachable AgentWire never slows down or
fails user traffic (see `test/agentwire.test.ts` — the integration contract is
covered by 5 tests against a mock AgentWire, plus an end-to-end proxy test).

`GET /api/health` reports exporter status:

```json
{ "ok": true, "agentwire": { "enabled": true, "exported": 1284, "failed": 0 } }
```

## Configuration

| Env var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4040` | Proxy + dashboard port |
| `COSTWIRE_DB` | `costwire.db` | SQLite file path |
| `COSTWIRE_STORE_PROMPTS` | off | Store prompt/response text (`1` to enable) |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | — | Injected upstream keys |
| `OPENAI_BASE_URL` / `ANTHROPIC_BASE_URL` / `OLLAMA_BASE_URL` | official | Override upstreams |
| `AGENTWIRE_URL` / `AGENTWIRE_API_KEY` / `AGENTWIRE_AGENT_ID` | off | AgentWire export |

## API

- `POST /v1/chat/completions` — the proxy (streaming passes through; token
  accounting for streams is on the roadmap)
- `GET /` — dashboard
- `GET /api/stats?days=30` — totals, by-model, by-app, daily series
- `GET /api/events` — last 100 requests
- `GET /api/health` — liveness + AgentWire exporter counters

## Development

```bash
npm install
npm run dev     # watch mode
npm test        # 16 tests: pricing, store, AgentWire contract, e2e proxy
```

## Roadmap

- [ ] Token accounting for streamed responses (SSE tap on `stream_options.include_usage`)
- [ ] Budget alerts (webhook when a model/app crosses a daily limit)
- [ ] `/v1/embeddings` and `/v1/messages` (native Anthropic) passthrough
- [ ] Postgres backend for multi-instance deployments
- [ ] Prometheus `/metrics` endpoint

## License

Apache-2.0 — 100% free and open source, no paid tier.
