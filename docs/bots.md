# Role bots: PO, BA, SM, Bug Police, QC, Tech Lead

Cadence wakes the next role through a project-specific n8n webhook when work changes. The PO, BA, SM and QC also run on a schedule, so their routine work (research, business analysis, coordination) happens even when the board is quiet. Platform bots can also run manually or on a schedule. The Dev runner is not one of them: it is the dispatch workflow ([agent-setup.md](agent-setup.md), step 6) and runs a task as soon as it reaches In Progress.

**Bots are per project.** A new project has no bots until you create them. Its tickets then stay where they are; this is the most common reason for "the workflow does not run".

| Bot | Event trigger | Schedule (default) | Reads | Writes | Prompt |
| --- | --- | --- | --- | --- | --- |
| PO | new idea, or all stories of an epic delivered | weekdays 07:30 | epics, its locker, the web (comparable products) | epic vision, `idea` → `proposed` / `rejected` (duplicate), new `proposed` epics from research, `active` → `done`, its locker | [po.md](bots/prompts/po.md) |
| BA | epic approved, or ticket enters backlog | weekdays 09:00 | `active` epics, `backlog`, `ready`, both lockers, the web (real-world use cases) | stories under epics, descriptions with use case, AC and TDD, labels, `backlog` → `ready`, its locker | [ba.md](bots/prompts/ba.md) |
| SM | ready, sprint start, freed WIP slot, or failed run | weekdays hourly 08:15–18:15 | active sprint, worker quota, agent runs, tickets waiting on other bots | CLI assignment by quota, `ready` → `in_progress` (this dispatches the Dev runner), retries, wakes a bot whose tickets wait (`cadence_wake_bot`) | [sm.md](bots/prompts/sm.md) |
| Bug Police | enters review | — | `in_review` | audit reviews and findings | [bug-police.md](bots/prompts/bug-police.md) |
| QC | audit passes in review | weekdays 18:00 | audited `in_review` | QC reviews with CI evidence (a pass moves to `ready_to_merge`) | [qc.md](bots/prompts/qc.md) |
| Tech Lead | ready to merge | — | `ready_to_merge` | merge `--no-ff` into `sprint-<N>`, `ready_to_release` or `merge-conflict` | [tech-lead.md](bots/prompts/tech-lead.md) |

**The SM chases.** A failed bot run or a lost wake-up leaves tickets where they are, and no event starts that bot again. On each hourly run the SM looks for tickets waiting on another bot (In Review or Ready to Merge for over an hour, unrefined backlog or epics for over a day) and wakes that bot with `cadence_wake_bot` (`POST /api/v1/projects/:ref/bots/:role/wake`). The server refuses a wake-up within 30 minutes of the role's last one. The SM does not wake a bot whose last two runs failed, or one that already saw the tickets and left them: it reports those for you.

**An audit can finish the hand-off.** QC can pass a commit before Bug Police does, for example after an audit fail and a re-audit with no new commit. A passing audit then moves the ticket to Ready to Merge itself, since QC skips a commit it has already covered.

Every prompt is [`_common.md`](bots/prompts/_common.md) followed by the role file, with `{{PROJECT}}` replaced by the project key. Change the prompts in this repo, not in the scheduler: both ways below read the files, so an edit reaches every bot of every project.

**Epics need a human.** The PO proposes epics, shaped from your ideas or brainstormed from research into products of the same domain; it keeps at most 3 waiting. They appear in **Epics → Proposed**, and the Epics tab shows how many wait. Open one and **Approve** it (it becomes active and the BA splits it) or **Reject** it (write the reason in the description first: the PO reads it before proposing again). The server refuses a bot that tries to activate an epic or reject a proposal.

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
- schedule: the time from the table above (Schedule column);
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

**Schedules.** The workflow has a Schedule Trigger for the PO, the BA and the SM next to their webhooks, wired to the same SSH node. A scheduled run and an event run of the same project wait for each other on the worker. Times are in the workflow's timezone (`-Timezone`, below) or n8n's `GENERIC_TIMEZONE`. A scheduled run of an archived project stops before any CLI starts.

**Web research.** The PO and BA commands set `CADENCE_WEB=true`: `cadence-run` turns on live web search (`codex --search`; `WebSearch,WebFetch` for Claude Code). Agy uses its own built-in search, if its model has one.

### Set it up

1. The worker needs `cadence-run` with `CADENCE_PROJECT` support. Rebuild it once after updating this repo: `docker compose up -d --build` in `agent-worker/`.
2. In n8n create a Header Auth credential named **Cadence Role Bots** with header name `X-Cadence-Bot-Token` and a random secret. In the dashboard's ignored .env set N8N_ROLE_BOTS_TOKEN to that value, N8N_ROLE_BOTS_PROJECTS to the allowed keys (e.g. AM,ABP), and N8N_ROLE_BOTS_URL to the production base reachable from the dashboard (e.g. https://n8n.example.org/webhook/cadence-bots).
3. Import [n8n-role-bots.json](bots/n8n-role-bots.json) after replacing PROJECT_KEY throughout with the uppercase key. Select the Header Auth credential on each webhook and the existing worker credential on each SSH node. The paths end in /PROJECT_KEY/role. SSH commands use only fixed values from the template.
4. Publish the workflow, disable the old schedule for that project and run `docker compose up --build -d` at the repo root. Check n8n executions after the next hand-off. Missing settings disable role dispatch. The Dev dispatch configuration stays separate.
5. Each bot scans its project. Changes within 500 ms for one role share a wake-up. Creating a task counts as entering its initial status. Editing a title or saving the same status does not trigger a run. A failed delivery is logged by the dashboard. Run the missed role manually after recovery. Existing tickets are not replayed on startup.

For another project, import the file again and add its key to the allowlist. Each project gets its own workflow, which you can turn off on its own.

To prepare steps 2–3 in PowerShell, use the SSH credential ID and name from the existing dispatcher. The ID is the n8n reference, never the private key.

```powershell
.\docs\bots\build-runner-bots.ps1 -Project AM,ABP -SshCredentialId '<id>' -SshCredentialName 'Cadence Agent Worker' -Timezone Asia/Ho_Chi_Minh

# Other times (cron), one schedule off, or none at all
.\docs\bots\build-runner-bots.ps1 -Project AM -SshCredentialId '<id>' -SmCron '*/30 8-18 * * 1-5' -BaCron '' -QcCron '0 12,18 * * 1-5'
.\docs\bots\build-runner-bots.ps1 -Project AM -SshCredentialId '<id>' -NoSchedule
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

A CLI is paused when a window falls below `CADENCE_MIN_QUOTA` percent (default 1) until that window resets, and after a quota rejection until the reset of its tightest window (at least ten minutes). A rejected start may switch to the other CLI. Runs that already reported tool actions are never automatically replayed.

When codex and agy are both paused, nothing waits on the worker:

- The dashboard holds new Dev dispatches. The ticket stays `queued` (the activity feed says until when), and `/pipeline/claim` refuses it.
- The dashboard holds role bot wake-ups (one per project and role) instead of calling n8n. The `release` pack is not held.
- A run that still reaches the worker starts no CLI. A Dev run exits with code 75 and the message `No agent quota available ... until <time>`; the dashboard puts the ticket back to `queued` instead of `failed` and records no run. A scheduled bot run is skipped with exit code 0.
- When the worker reports quota again, the dashboard dispatches the held tickets and sends each held wake-up once. A re-queued ticket waits at least ten minutes.

`CADENCE_QUOTA_WAIT` (seconds, default 0) makes a run wait for quota on the worker instead, checking every 30 seconds. Claude Code runs are never held. The worker reports the final CLI in `CADENCE_USAGE`. The historical charts count Dev runs, while the quota panel includes active role bots.

### Several accounts per CLI

The worker can hold more than one login for Codex, agy, Claude Code (`claude`) and Grok Build (`grok`). Each account has its own folder under `~/.cadence-accounts/<cli>/<name>/` on the `agent_home` volume, so logins survive rebuilds. Codex runs it with `CODEX_HOME`, Claude Code with `CLAUDE_CONFIG_DIR`, and agy and Grok Build with `HOME` pointing there. The CLI's existing login is the account `default`. With no other account, nothing changes.

```bash
docker exec -it -u agent cadence-agent-worker cadence-auth login codex work      # device code
docker exec -it -u agent cadence-agent-worker cadence-auth login agy team-02     # sign-in URL, paste the code
docker exec -it -u agent cadence-agent-worker cadence-auth status                # login, quota, active runs
docker exec -u agent cadence-agent-worker cadence-auth set codex work priority=1 max-jobs=2
docker exec -u agent cadence-agent-worker cadence-auth set agy team-02 projects=CAD roles=dev,qc
docker exec -u agent cadence-agent-worker cadence-auth disable codex default
docker exec -u agent cadence-agent-worker cadence-auth remove codex work
```

A login also registers the Cadence MCP server for that account. A new Codex account copies `~/.codex/config.toml` from the default one. The monitor reads every enabled account once per minute, and the scoring above then applies per account. A higher `priority` wins over any score. `max-jobs` limits the account's concurrent runs. `projects` and `roles` limit what it takes: `dev` is a ticket run, the others are the role bots. A named account that is signed out, or whose login a run rejects, sits out until it signs in again. A quota rejection pauses only that account, and an unstarted run moves on to the next one. For each CLI, Cadence sees the best account. The CLI counts as paused only when all its accounts are. The full list is under `accounts` in `/api/v1/agent-capacity`. The account that ran each run is recorded as `agentAccount` in `CADENCE_USAGE` and in `agent_runs.agent_account`.

**From the board:** the **Agent Accounts** page lists every account with its login state, quota and reset times, active runs, priority and scope. From there you can add an account, sign it in again or out, enable or disable it, edit its settings, or remove it. The worker's capacity monitor long-polls `/api/v1/agent-accounts/commands` with its `CADENCE_TOKEN` and carries out each change, so the page works only while the monitor runs (`CADENCE_BALANCE=true`). For a Codex sign-in the page shows the sign-in link and the one-time code. For agy it shows the link and a field for the authorization code, which goes straight to the worker and is never stored. Credentials stay on the worker. The dashboard keeps the change log in memory for an hour. A first sign-in that does not finish leaves no account behind.

**Claude Code and Grok Build.** Neither CLI has a command that reports remaining quota. Their accounts are balanced by active runs and priority, and a run refused for quota pauses that account for ten minutes. By default they balance only across their own accounts: a Claude Code run stays on Claude Code and a Codex run never moves to Claude Code. `CADENCE_BALANCE_CLIS` (default `codex,agy`) lists the CLIs a run may be moved between, for example `codex,agy,claude-code,grok`. The dashboard holds a run while every account it may use is paused. That now covers Claude Code too, which was never held before.

Grok Build is installed from xAI's installer when the image is built (`GROK=stable`, or `none` to leave it out). Its sign-in (`grok login --device-auth`), headless flags (`-p --output-format json --always-approve --no-auto-update`) and MCP setup come from its documentation and have not been tried against an account yet. Its JSON result format is undocumented, so token usage may be missing. `cadence-mcp-setup` adds the Cadence MCP server to Grok Build only when its `mcp add` takes `--header`. Otherwise it logs that the server must be added by hand.

Use several accounts only if each provider's terms allow it. Examples are separate team seats, or a work account and a personal one.

## Lockers: the PO's and BA's memory

Each project gives the PO and the BA a locker in Cadence's database (table `bot_lockers`, pgvector):

- **journal**: one entry per run, what the bot looked at, decided and why, and what it means to do next.
- **knowledge**: one current note per subject, rewritten as the bot learns. The PO keeps `Product overview`, `Competitor: <name>` and `Feature gaps`; the BA keeps `Business model` and `Use case: <name>`.

The bots use `cadence_locker_search` (by meaning), `cadence_locker_list` and `cadence_locker_write`. Each entry is embedded with bge-m3 through `EMBEDDINGS_URL` in the dashboard's `.env` (default: the llama.cpp server at `http://host.docker.internal:8101/v1/embeddings`, 1024 dimensions). If that service is down, entries are saved without a vector and found by full-text search; the dashboard embeds them within 10 minutes of it coming back. Set `EMBEDDINGS_URL=` to use full-text search only.

**Check:** `curl -s -H "Authorization: Bearer <token>" "http://localhost:3001/api/v1/lockers?project=AM&role=po"` lists the PO's latest entries.

## Release and archive a project

When a project is finished, a human opens its settings (**Edit project**) and clicks **Release & archive**:

1. Cadence records the request and wakes the `release` webhook of the project's runner workflow, which runs `CADENCE_PROJECT=<KEY> cadence-pack` on the worker. No agent CLI runs.
2. `cadence-pack` takes the project repo at `CADENCE_RELEASE_REF` (default `master`, then `main`, then `HEAD`), adds both lockers as Markdown under `<KEY>/journal/` and a `RELEASE.json`, and writes `<KEY>-<date>-<commit>.tar.gz` and its `.sha256` to the bundles folder: `data/releases/` in this repo (`CADENCE_BUNDLES` in `agent-worker/.env`).
3. Only once the bundle is verified, Cadence archives the lockers (their vectors are dropped, the text stays for reference), marks the project archived, and the bots stop running for it.

Without runner bots for the project, the dashboard says so; run the same command yourself:

```sh
docker exec -u agent cadence-agent-worker bash -lc 'CADENCE_PROJECT=AM cadence-pack'
```

**Reopen project** in the same dialog undoes the archive (or cancels a pending release). Archived locker entries stay in their bundle; the bots start a fresh locker.
