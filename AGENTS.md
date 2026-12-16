# Cadence: notes for coding agents

Cadence is a sprint board (React + Vite, `src/`) with an Express API, an MCP server and an n8n dispatch trigger (`server.ts`, `server/`), backed by a self-hosted Supabase (`supabase/`). Agents run on a separate SSH worker container (`agent-worker/`).

- **Set up the stack from scratch:** follow [docs/agent-setup.md](docs/agent-setup.md) step by step. Every step has a check; do not go on until it passes.
- **Create the role bots** (PO, BA, SM, Bug Police, QC, Tech Lead) for a project: [docs/bots.md](docs/bots.md).
- **Run agents on a local LLM** (llama.cpp findings and model choice): [docs/local-llm.md](docs/local-llm.md).

## Working in this repo

| What | Where |
| --- | --- |
| Statuses, owners, label catalogue, dispatch blockers | `src/shared/workflow.ts` (the API, MCP schema and board all read it) |
| REST API, dispatch to n8n, review gate | `server.ts` |
| Supabase data access | `server/store.ts` |
| MCP tools (`cadence_*`) | `server/mcp.ts` |
| PO/BA lockers (pgvector journal and knowledge), release bundles | `server/lockers.ts`, `agent-worker/cadence-pack` |
| Which role an event wakes | `server/roleBots.ts`; schedules in `docs/bots/n8n-role-bots.json` |
| n8n workflow JSON and agent prompt builder | `src/shared/agentCommands.ts` |
| Schema | `supabase/migrations/NNNN_*.sql`: idempotent, applied on every `docker compose up` in `supabase/` |
| Agent runner on the worker | `agent-worker/cadence-run` (bash; the image strips CRLF) |

- Use Bun 1.4.5. Typecheck with `bun run lint` (`tsc --noEmit`); there is no test suite.
- A new migration gets the next number and must be safe to run again (`if not exists`, `do $$ … $$` guards).
- A label, status or lane is added in `src/shared/workflow.ts` only; do not hard-code lists elsewhere.
- After changing the server or UI: `docker compose up --build -d` in the repo root. After changing `agent-worker/`: the same in `agent-worker/`.
- Never print or commit secrets: `.env`, `supabase/.env`, `agent-worker/.env` and `agent-worker/config/` are ignored by git.
