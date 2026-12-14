# A/B test: the `orchestrate` label

Does delegating to subagents save usage? Measured on 2026-12-14. **Short answer: no, not yet.** Every orchestrated run used 1.6–2.8× the input tokens of a single agent. None was faster, and quality was the same: every branch passed `npm run check`.

## Setup

- Project `MOCK`, repo `ab-mock`: a small TypeScript inventory library with no role bots. Two tasks that split into 4–6 independent files each:
  - Exporters: CSV, JSON Lines, Markdown, HTML.
  - Validation: 4 rules, `validate` and a CLI.
- All runs started from the same commit, one agy and one codex run at a time, with `CADENCE_BALANCE=false`.
- Single agent: codex `gpt-6.2-sol` (the default), agy `gemini-4-neon-high`.
- Orchestrate: codex main `gpt-6.3-astra` (effort medium) with `gpt-6-luna` subagents; agy main `gemini-4-neon-high`. The prompt has the main agent write a concrete plan (files, signatures, edge cases, tests), write the shared code itself, and give each subagent a brief with the code it needs pasted in.
- Token counts include the subagents (see below).

## Results

| Task | CLI | Run | Subagents | Input | Uncached input | Output | Min |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Exporters | agy | single | 0 | 253k | 45k | 17.0k | 2.4 |
| Exporters | agy | orchestrate | 2 | 396k (+57%) | 141k | 27.4k | 3.0 |
| Exporters | agy | orchestrate, `flash` subagents | 2 | 351k (+39%) | 140k | 23.7k | 2.5 |
| Validation | agy | single | 0 | 349k | 69k | 27.3k | 3.6 |
| Validation | agy | orchestrate | 3 | 907k (+160%) | 269k | 55.4k | 6.9 |
| Exporters | codex | single | 0 | 147k | 16k | 4.9k | 1.9 |
| Exporters | codex | orchestrate | 2 | 410k (+178%) | 40k | 7.8k | 2.1 |
| Validation | codex | single | 0 | 300k | 21k | 9.8k | 3.8 |
| Validation | codex | orchestrate | 2 | 792k (+164%) | 60k | 15.7k | 3.7 |

## Findings

- **Neither CLI delegates unless the prompt asks.** Turning on `multi_agent_v2` or picking agy's orchestrator model changed nothing. agy's orchestrator model plans with one model and works with another in a single conversation; it does not fan out.
- **Neither CLI counts subagent tokens in the main agent's usage.** `cadence-run` now adds them up (codex: `parent_thread_id` in the rollouts; agy: `sender=` in the subagent's transcript) and logs the split.
- **A concrete plan from the main agent cuts subagent tokens about in half**, compared with briefs that only listed files: codex subagents went from 251k to 112k (exporters) and from 562k to 288k (validation). The whole run still costs more: each subagent re-reads context, and the codex main agent alone (`gpt-6.3-astra`) used more input than `gpt-6.2-sol` doing the whole task.
- **agy picks a subagent model by tier, not by name.** `invoke_subagent` takes `Model` as `inherit`, `flash_lite`, `flash` or `pro`, and rejects `gemini-4-hydrogen-high`. The default is now `flash`, which runs `gemini-4-hydrogen-tiered-high`. With it, the agy exporters run cost +39%, the cheapest orchestrated run measured.
- **These tasks are small** (2–4 minutes for a single agent). A task large enough that a subagent's share of the work outweighs re-reading the context may come out differently. It has not been measured.

Use `orchestrate` for experiments, not to save quota.
