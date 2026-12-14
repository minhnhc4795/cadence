# Role bots: PO, BA, SM, Bug Police, QC, Tech Lead

Cadence wakes the next role through a project-specific n8n webhook when work changes. Platform bots can also run manually or on a schedule. The Dev runner is not one of them: it is the dispatch workflow ([agent-setup.md](agent-setup.md), step 6) and runs a task as soon as it reaches In Progress.

**Bots are per project.** A new project has no bots until you create them. Its tickets then stay where they are; this is the most common reason for "the workflow does not run".

| Bot | Runner trigger | Reads | Writes | Prompt |
| --- | --- | --- | --- | --- |
| PO | new idea or all stories delivered | epics in `idea`, roadmap | epic vision, `idea` → `active` / `rejected`, `active` → `done` | [po.md](bots/prompts/po.md) |
| BA | epic activated or ticket enters backlog | `active` epics, `backlog` | stories under epics, descriptions with AC and TDD, labels, `backlog` → `ready` | [ba.md](bots/prompts/ba.md) |
| SM | ready, sprint start or freed WIP slot | active sprint | `ready` → `in_progress` (this dispatches the Dev runner), retries | [sm.md](bots/prompts/sm.md) |
| Bug Police | enters review | `in_review` | audit reviews and findings | [bug-police.md](bots/prompts/bug-police.md) |
| QC | audit passes in review | audited `in_review` | QC reviews with CI evidence (a pass moves to `ready_to_merge`) | [qc.md](bots/prompts/qc.md) |
| Tech Lead | ready to merge | `ready_to_merge` | merge `--no-ff` into `sprint-<N>`, `ready_to_release` or `merge-conflict` | [tech-lead.md](bots/prompts/tech-lead.md) |

Every prompt is [`_common.md`](bots/prompts/_common.md) followed by the role file, with `{{PROJECT}}` replaced by the project key. Change the prompts in this repo, not in the scheduler: both ways below read the files, so an edit reaches every bot of every project.

You need only the bots whose stages you want automated. With only an SM, for example, you write and refine tickets yourself, and the bot dispatches them when eligible.

## Two ways to run them

| | **A. Platform bots** | **B. Runner bots** |
| --- | --- | --- |
| What runs | The agent CLI or app on your machine (Codex, Claude Code, Agy, Cursor) | n8n Webhook → SSH → `cadence-run` on the agent worker |
| Trigger | The app's own scheduler, or Windows Task Scheduler / cron with [`run-bot.ps1`](bots/run-bot.ps1) | Cadence status changes |
| Repo | The project repo on the host, as you see it | The same repo, mounted at `/repos/<folder>` in the worker |
| Logins and MCP | Set up on your machine | Already set up in the worker ([agent-setup.md](agent-setup.md), step 5) |
| Machine must be | Awake and logged in at the scheduled time | Running Docker; nobody needs to be logged in |
| Runs visible in | The app, or `data/bot-logs/` | n8n executions |
| Best for | Trying a bot, one-off runs, tools the worker lacks (Windows, Docker, a GPU) | Event-driven runs for many projects |

Both use the same prompts and the same Cadence API. You can mix them, for example the SM as a runner bot and the QC as a platform bot because QC needs Docker.

### Before either way

1. **Token.** Create one Agent API token per bot, or one per project, in **Agent & n8n Pipelines → API tokens**, named for the bot (for example `AM bots`). Revoke it to stop the bot.
2. **Project repo.** The project's **Agent Repo Folder** names its repo under `AGENT_REPOS`. Check it: `docker exec cadence-agent-worker git -C /repos/<folder> log --oneline -1`.
3. **Assignees.** The SM assigns unassigned tickets to `codex`. Change that line of `sm.md` to use another CLI.

## A. Platform bots

The bot runs in the agent app or CLI you already use, in the project repo on your machine, with Cadence registered as an MCP server.

### 1. Register Cadence as an MCP server

Use the URL for an agent running on this machine, `http://localhost:3001/mcp`, and the token. **Agent & n8n Pipelines → MCP Server Settings** shows these with the token filled in.

```sh
# Codex (reads the token from the environment)
codex mcp add cadence --url http://localhost:3001/mcp --bearer-token-env-var CADENCE_TOKEN

# Claude Code
claude mcp add --scope user --transport http cadence http://localhost:3001/mcp \
  --header "Authorization: Bearer $CADENCE_TOKEN"

# Agy (writes ~/.gemini/config/mcp_config.json; agy does not expand variables there)
agy mcp add --type http --header "Authorization: Bearer $CADENCE_TOKEN" cadence http://localhost:3001/mcp
```

For Cursor, add the server to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in the repo, kept out of git):

```json
{ "mcpServers": { "cadence": { "url": "http://localhost:3001/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

**Check:** ask the agent to "call cadence_list_projects". It should list your projects.

**Cloud agents cannot reach `localhost`.** Agents that run on a provider's servers (cloud tasks, background or remote agents, cloud-scheduled routines) cannot reach a dashboard bound to `127.0.0.1`. Use the app's **local** mode, or way B.

### 2. Schedule it

**With the app's own scheduler,** if it has one that runs locally (for example the Codex app's automations), create one scheduled run per bot:

- working folder: the project repo, for example `D:\Repo\army-men`;
- schedule: the time from the table above;
- prompt:

  ```text
  Read D:\Repo\cadence\docs\bots\prompts\_common.md and then D:\Repo\cadence\docs\bots\prompts\sm.md.
  Replace {{PROJECT}} with AM, and follow them exactly.
  ```

**Without one,** use [`docs/bots/run-bot.ps1`](bots/run-bot.ps1). It builds the prompt from the files, runs the CLI headless in the repo, and logs to `data/bot-logs/`:

```powershell
# See the prompt without running anything
.\docs\bots\run-bot.ps1 -Role sm -Project AM -Repo D:\Repo\army-men -DryRun

# Run it once now
.\docs\bots\run-bot.ps1 -Role sm -Project AM -Repo D:\Repo\army-men -Cli codex

# Every weekday at 10:00 (Windows Task Scheduler)
schtasks /Create /TN "Cadence AM SM" /SC WEEKLY /D MON,TUE,WED,THU,FRI /ST 10:00 /F `
  /TR "pwsh -NoProfile -File D:\Repo\cadence\docs\bots\run-bot.ps1 -Role sm -Project AM -Repo D:\Repo\army-men -Cli codex"
```

`-Cli` is `codex`, `claude`, `agy` or `cursor`. On Linux or macOS, the same thing is one cron line per bot running the CLI headless in the repo (`codex exec`, `claude -p`, `agy -p`, `cursor-agent -p`) with the two prompt files joined and `{{PROJECT}}` replaced.

## B. Runner bots (n8n → agent worker)

Cadence sends a POST to the role webhook. n8n acknowledges it immediately. The command runs on the worker over SSH, in the project repo, with the CLIs and MCP the worker already has:

```sh
sed 's/{{PROJECT}}/AM/g' /workspace/docs/bots/prompts/_common.md /workspace/docs/bots/prompts/sm.md \
  | base64 -w0 | CADENCE_PROJECT=AM cadence-run codex
```

- `/workspace` in the worker is this repo, so the prompts come from here. Commit or save a prompt change and the next run uses it.
- `CADENCE_PROJECT=AM` makes `cadence-run` look the project up in Cadence and run in its repo folder (`/repos/army-men`). A wrong key stops the run (exit 69) instead of using another repo.
- A bot runs **in the repo's working tree**, not in a clone, which is why the prompts tell it to look at branches in a `git worktree` only. Two runs in the same repo wait for each other; runs in different repos do not.

### Set it up

1. The worker needs `cadence-run` with `CADENCE_PROJECT` support. Rebuild it once after updating this repo: `docker compose up -d --build` in `agent-worker/`.
2. In n8n create a Header Auth credential named **Cadence Role Bots** with header name `X-Cadence-Bot-Token` and a random secret. In the dashboard's ignored .env set N8N_ROLE_BOTS_TOKEN to that value, N8N_ROLE_BOTS_PROJECTS to the allowed keys (e.g. AM,ABP), and N8N_ROLE_BOTS_URL to the production base reachable from the dashboard (e.g. https://n8n.example.org/webhook/cadence-bots).
3. Import [n8n-role-bots.json](bots/n8n-role-bots.json) after replacing PROJECT_KEY throughout with the uppercase key. Select the Header Auth credential on each webhook and the existing worker credential on each SSH node. The paths end in /PROJECT_KEY/role. SSH commands use only fixed values from the template.
4. Publish the workflow, disable the old schedule for that project and run `docker compose up --build -d` at the repo root. Check n8n executions after the next hand-off. Missing settings disable role dispatch. The Dev dispatch configuration stays separate.
5. Each bot scans its project. Changes within 500 ms for one role share a wake-up. Creating a task counts as entering its initial status. Editing a title or saving the same status does not trigger a run. A failed delivery is logged by the dashboard. Run the missed role manually after recovery. Existing tickets are not replayed on startup.

For another project, import the file again and add its key to the allowlist. Each project gets its own workflow, which you can turn off on its own.

To prepare steps 2–3 in PowerShell, use the SSH credential ID and name from the existing dispatcher. The ID is the n8n reference, never the private key.

```powershell
.\docs\bots\build-runner-bots.ps1 -Project AM,ABP -SshCredentialId '<id>' -SshCredentialName 'Cadence Agent Worker'
```

Import each generated file from `data/runner-bots/` once, then select the credentials and follow steps 4–5. The files are inactive. Select the header credential before publishing. Regenerating them overwrites the local copies only.

**Run a bot once without n8n,** from the host. This is a real run: the SM really moves tickets.

```sh
sed 's/{{PROJECT}}/AM/g' docs/bots/prompts/_common.md docs/bots/prompts/sm.md | base64 -w0 | \
  ssh -i agent-worker/config/n8n_ed25519 -p 2222 agent@localhost 'CADENCE_PROJECT=AM cadence-run codex'
```

The first lines on stderr say `cadence-run: AM bot -> codex in /repos/army-men (shared)`.

## Add a project to the bots

1. The project has an **Agent Repo Folder**, and the worker sees it (see *Before either way*).
2. Per bot: a scheduled run with the project key (way A), or an imported copy of `n8n-role-bots.json` with the key filled in (way B).
3. Tickets that agents should do carry the `code-only` lane. Work that needs a phone, a physical screen or a playtest is `device-test`, and stays with a human.
4. Start a sprint. The next SM run dispatches its `ready`, `code-only` tickets; until then, moving a ticket to In Progress yourself does the same.

## Worker quota and automatic assignment

With `CADENCE_BALANCE=true` (the worker default), **Agent Usage → Quota remaining** shows the worker accounts across projects. The worker reads Codex account limits and `agy usage --json` once per minute. Agy uses the Gemini bucket unless `AGY_ARGS` selects a Claude or GPT model. A dash means the CLI supplied no current reading. Readings expire after three minutes.

At execution time, each Dev or role run requested as Codex or Agy uses the higher of the two scores. The score is the smaller remaining percentage across the five-hour and weekly windows divided by one plus the number of active runs on that CLI. Ties favor the requested CLI. Known capacity takes precedence over unknown capacity. Claude Code stays pinned. Set `CADENCE_BALANCE=false` in the worker environment and recreate it to disable the monitor and keep assignments fixed.

A quota rejection pauses that CLI for ten minutes. A rejected start may switch to the other CLI. Runs that already reported tool actions are never automatically replayed. If both accounts are exhausted the worker checks again every 30 seconds for up to `CADENCE_LOCK_WAIT` (default 3600 seconds), then exits with code 75. A failed role must be triggered again after that timeout. The worker reports the final CLI in `CADENCE_USAGE`. The historical charts count Dev runs, while the quota panel includes active role bots.
