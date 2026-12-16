# Running agents on a local LLM

Notes from checking whether Cadence's agent runs can use a self-hosted model instead of a cloud CLI subscription. Nothing here is wired up yet. It records what was measured and what to try first.

## How it would plug in

`agent-worker/cadence-run` only starts a CLI (`codex`, `claude-code`, `agy`, `grok`), so a local model needs no change to Cadence itself. You point one CLI at the local endpoint:

- **Codex CLI (easiest).** Codex takes a custom OpenAI-compatible provider in `config.toml`. Put this in a dedicated account (for example `cadence-auth` account `codex local`) so the cloud accounts keep working alongside it:

  ```toml
  model = "gpt-oss-20b"
  model_provider = "local"

  [model_providers.local]
  name = "Local llama.cpp"
  base_url = "http://llama-server:8080/v1"
  wire_api = "chat"
  ```

  `cadence-run` already reads `model = ...` from the account's `config.toml` for usage records.
- **Claude Code.** Needs `ANTHROPIC_BASE_URL` pointed at an Anthropic-compatible proxy (for example LiteLLM). More moving parts than Codex.

## The llama-server checked (2026-12-16)

| Item | Value |
| --- | --- |
| Host | Intel i5-12400F (6 cores / 12 threads), 32 GB RAM, NVIDIA RTX 5060 Ti 16 GB |
| Docker (WSL) | ~15.5 GB RAM, 12 CPUs |
| Container | `llama-server`, image `ghcr.io/ggml-org/llama.cpp:server-cuda`, host port 8100 → 8080 |
| Model | `gemma-4-26B-A4B-it-UD-IQ4_XS.gguf` (13.6 GB, MoE, 4B active), all layers on GPU |
| Flags | `--ctx-size 24576 --parallel 1 --flash-attn on --cache-type-k/v q8_0 --reasoning-format deepseek` |
| VRAM in use | 15.7 of 16.3 GB, shared with `llama-embed`, `vieneu-tts-api-gpu` and `whisper` |
| Network | On `audiobook-net`; `cadence-agent-worker` reaches `http://llama-server:8080/v1` directly |

Measured:

| Test | Result |
| --- | --- |
| OpenAI-style tool call (`read_file`) | ✅ `finish_reason: tool_calls`, valid JSON arguments |
| Generation | ~58–68 tokens/s |
| Prompt processing, 12k-token prompt | ~218 tokens/s, so **~55 s** before the first token |

## What blocks agent runs today

1. **Context of 24k is too small.** The Codex system prompt and tool schemas, the Cadence task prompt and the `cadence_*` MCP tools already take 10–15k tokens. A few file reads overflow it. Agent coding needs at least 64k, ideally 128k.
2. **Prompt processing looks slow.** A 4B-active MoE fully on GPU would normally read prompts much faster. The likely cause is VRAM spilling into system memory, because the card is nearly full. This is unconfirmed: re-measure with the TTS and whisper containers stopped.
3. **WSL has ~15.5 GB RAM.** That leaves little room to offload MoE experts to the CPU (`--n-cpu-moe`) for a larger model.
4. **One slot (`--parallel 1`).** Runs queue on the GPU one at a time. With one card that is the right setting; do not expect parallel local runs.

## Models for 16 GB VRAM

| Model | Size (≈Q4) | Fits? | Notes |
| --- | --- | --- | --- |
| **gpt-oss-20b** (MXFP4) | ~12–13 GB | ✅ with 64k–128k context | First choice for Codex CLI (`codex --oss` targets it); reliable tool calls; fast |
| **Qwen3-Coder-30B-A3B** | ~16–18 GB | ⚠️ needs some experts on CPU and WSL RAM raised to ~24 GB | Strongest agentic coder of this group; 256k context |
| Gemma 4 26B-A4B (current) | 13.6 GB | ⚠️ only with VRAM freed and context raised to 64k | Usable, not tuned for coding agents |
| Devstral Small 24B (dense) | ~14 GB | ⚠️ limited context, ~30–40 tokens/s | Built for coding agents |
| GLM-4.5-Air, 80B+ coders | 60 GB+ | ❌ | Need 64 GB+ RAM |

Model facts move fast; trust a trial on real Cadence tasks over this table.

## Next steps

1. Download gpt-oss-20b (GGUF, MXFP4) and run llama-server with `--ctx-size 65536 --jinja`. Restarting `llama-server` interrupts the audiobook stack that also uses it, so either schedule it or run a second container on another port.
2. Free VRAM: move `vieneu-tts-api-gpu` and `whisper` to CPU, or start them only when needed.
3. Create a `codex local` account pointing at the server, as above, and run a few small tickets through it. Compare the results with cloud Codex.
4. If quality is short, raise WSL memory in `%USERPROFILE%\.wslconfig` (`memory=24GB`) and try Qwen3-Coder-30B-A3B with `--n-cpu-moe`.
5. Treat the local model as a fallback for small tasks (small bugs, UI tweaks, docs). Keep large multi-file work on cloud Codex or agy.
6. Things Cadence would still need: a local account has no quota, so `capacity.mjs` has nothing to report for it, and using it as an automatic fallback when cloud quota runs out needs extra balancing logic. Orchestrate mode defaults to cloud subagent models (`CADENCE_ORCHESTRATE_CODEX_SUBAGENT_MODEL`); override it or keep orchestrate off for local runs.
