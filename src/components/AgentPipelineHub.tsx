import { useMemo, useState } from 'react';
import { Check, Copy, Download, KeyRound, Play, Plug, Trash2 } from 'lucide-react';
import { buildN8nWorkflowJson } from '../shared/agentCommands.ts';
import { AGENT_CLI_LABELS, AGENT_CLIS } from '../shared/usage.ts';
import {
  MCP_CLIENTS,
  MCP_TARGETS,
  MCP_TOOL_NAMES,
  buildMcpSnippet,
  buildMcpUrl,
  buildWorkerMcpEnv,
  type McpClientKind,
  type McpTarget,
} from '../shared/mcpConfig.ts';
import type {
  ActivityEvent,
  AgentCliKind,
  ApiTokenPublic,
  Task,
  TaskStatus,
} from '../shared/types.ts';

interface AgentPipelineHubProps {
  /** Key of the selected project; snippets and the n8n workflow claim work from it only. */
  projectKey: string;
  tasks: Task[];
  tokens: ApiTokenPublic[];
  envTokenConfigured: boolean;
  activities: ActivityEvent[];
  onCreateToken: (name: string, agentCli: AgentCliKind | 'n8n' | 'all') => Promise<string>;
  onRevokeToken: (id: string) => Promise<void>;
  onTriggerTestEvent: (payload: {
    event: 'assign' | 'progress' | 'complete' | 'failed' | 'create_backlog';
    agentCli: AgentCliKind;
    taskKey?: string;
    status?: TaskStatus;
    summary?: string;
    title?: string;
    storyPoints?: number;
    startImmediately?: boolean;
  }) => Promise<void>;
}

const CLI_BINARIES: Record<AgentCliKind, string> = { codex: 'codex', 'claude-code': 'claude', agy: 'agy', grok: 'grok' };
const CLI_TABS = AGENT_CLIS.map((id) => ({ id, label: AGENT_CLI_LABELS[id], binary: CLI_BINARIES[id] }));

export function AgentPipelineHub({
  projectKey,
  tasks,
  tokens,
  envTokenConfigured,
  activities,
  onCreateToken,
  onRevokeToken,
  onTriggerTestEvent,
}: AgentPipelineHubProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-cadence-url';

  const [tokenName, setTokenName] = useState('Local n8n Runner');
  const [tokenScope, setTokenScope] = useState<AgentCliKind | 'n8n' | 'all'>('n8n');
  const [newlyMintedToken, setNewlyMintedToken] = useState<string | null>(null);
  const [creatingToken, setCreatingToken] = useState(false);

  const [activeCliTab, setActiveCliTab] = useState<AgentCliKind>('agy');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // MCP server settings
  const [mcpClient, setMcpClient] = useState<McpClientKind>('agy');
  const [mcpTarget, setMcpTarget] = useState<McpTarget>('host');
  const mcpUrl = useMemo(() => buildMcpUrl(mcpTarget, origin), [mcpTarget, origin]);
  const mcpSnippet = useMemo(
    () => buildMcpSnippet(mcpClient, mcpUrl, newlyMintedToken),
    [mcpClient, mcpUrl, newlyMintedToken]
  );
  const workerMcpEnv = useMemo(() => buildWorkerMcpEnv(newlyMintedToken), [newlyMintedToken]);

  // Live Pipeline Event Tester state
  const openTasks = useMemo(() => tasks.filter((t) => t.status !== 'done' && t.type !== 'epic'), [tasks]);
  const [testEvent, setTestEvent] = useState<'assign' | 'progress' | 'complete' | 'create_backlog'>(
    'complete'
  );
  const [testAgent, setTestAgent] = useState<AgentCliKind>('agy');
  const [testTaskKey, setTestTaskKey] = useState<string>(openTasks[0]?.key ?? tasks[0]?.key ?? '');
  const [testStatus, setTestStatus] = useState<TaskStatus>('in_review');
  const [testTitle, setTestTitle] = useState('Auto-triaged API regression test from local n8n');
  const [testSummary, setTestSummary] = useState(
    'Executed agent CLI via local n8n pipeline; unit tests green.'
  );
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<string | null>(null);

  const n8nWorkflow = useMemo(() => buildN8nWorkflowJson(origin, { projectKey }), [origin, projectKey]);
  const n8nJsonText = useMemo(() => JSON.stringify(n8nWorkflow, null, 2), [n8nWorkflow]);

  function copyText(id: string, text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  }

  function downloadN8nWorkflow() {
    const blob = new Blob([n8nJsonText], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cadence-${projectKey.toLowerCase() || 'all'}-n8n-agent-pipeline.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenName.trim()) return;
    setCreatingToken(true);
    try {
      const plain = await onCreateToken(tokenName.trim(), tokenScope);
      setNewlyMintedToken(plain);
      setTokenName('');
    } finally {
      setCreatingToken(false);
    }
  }

  async function handleSendTestEvent(e: React.FormEvent) {
    e.preventDefault();
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const targetKey = testTaskKey || openTasks[0]?.key || tasks[0]?.key;
      await onTriggerTestEvent({
        event: testEvent,
        agentCli: testAgent,
        taskKey: testEvent === 'create_backlog' ? undefined : targetKey,
        status: testEvent === 'complete' ? testStatus : undefined,
        summary: testSummary.trim(),
        title: testEvent === 'create_backlog' ? testTitle.trim() : undefined,
        storyPoints: testEvent === 'create_backlog' ? 3 : undefined,
        startImmediately: testEvent === 'assign',
      });
      setTestFeedback('Event processed by server and broadcast over WebSocket.');
    } catch (err) {
      setTestFeedback(err instanceof Error ? err.message : 'Failed to send test event.');
    } finally {
      setSendingTest(false);
    }
  }

  const cliSnippet = useMemo(() => {
    const tokenHint = newlyMintedToken ?? '$CADENCE_TOKEN';
    if (activeCliTab === 'codex') {
      return `# 1. Export your scoped Cadence API token
export CADENCE_TOKEN="${tokenHint}"

# 2. Claim next queued Codex task from Cadence
TASK_JSON=$(curl -sS -X POST "${origin}/api/v1/pipeline/claim" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"project":"${projectKey}","agentCli":"codex","workerName":"local-codex-shell"}')

TASK_KEY=$(echo "$TASK_JSON" | jq -r '.task.key')
PROMPT=$(echo "$TASK_JSON" | jq -r '.prompt')

# 3. Execute Codex CLI locally & push status back in real time
codex exec --sandbox workspace-write "$PROMPT" && \\
curl -sS -X PATCH "${origin}/api/v1/tasks/$TASK_KEY/status" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"status":"in_review","agentCli":"codex","summary":"Codex finished implementation"}'`;
    }

    if (activeCliTab === 'claude-code') {
      return `# 1. Export your scoped Cadence API token
export CADENCE_TOKEN="${tokenHint}"

# 2. Read Ready, code-only tasks assigned to Claude Code
curl -sS "${origin}/api/v1/tasks?project=${projectKey}&agentCli=claude-code&status=ready&label=code-only" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" | jq '.tasks[] | {key, title, storyPoints}'

# 3. Claim a queued task, run Claude Code headlessly, and report completion
TASK_JSON=$(curl -sS -X POST "${origin}/api/v1/pipeline/claim" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"project":"${projectKey}","agentCli":"claude-code"}')

TASK_KEY=$(echo "$TASK_JSON" | jq -r '.task.key')
PROMPT=$(echo "$TASK_JSON" | jq -r '.prompt')

claude -p "$PROMPT" --allowedTools "Bash,Edit,Read,Write" && \\
curl -sS -X POST "${origin}/api/v1/webhooks/n8n" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d "{\\"event\\":\\"complete\\",\\"taskKey\\":\\"$TASK_KEY\\",\\"agentCli\\":\\"claude-code\\",\\"status\\":\\"in_review\\",\\"summary\\":\\"Claude Code completed task and ran checks\\"}"`;
    }

    return `# 1. Export your scoped Cadence API token
export CADENCE_TOKEN="${tokenHint}"

# 2. Claim next queued Agy CLI task and run it locally
TASK_JSON=$(curl -sS -X POST "${origin}/api/v1/pipeline/claim" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"project":"${projectKey}","agentCli":"agy"}')

TASK_KEY=$(echo "$TASK_JSON" | jq -r '.task.key')
PROMPT=$(echo "$TASK_JSON" | jq -r '.prompt')

agy -p "$PROMPT" --dangerously-skip-permissions && \\
curl -sS -X PATCH "${origin}/api/v1/tasks/$TASK_KEY/status" \\
  -H "Authorization: Bearer $CADENCE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"status":"in_review","agentCli":"agy","summary":"Agy finished TDD and ci.ps1; ready for audit and QC"}'`;
  }, [activeCliTab, origin, newlyMintedToken, projectKey]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Agent CLI &amp; Local n8n Pipelines
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Connect local n8n workflows and CLI agents (Codex, Claude Code, Agy) via authenticated
            REST endpoints with instant WebSocket board updates.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadN8nWorkflow}
          className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download n8n Workflow JSON
        </button>
      </div>

      {/* Top Row: API Token Management + Local n8n Architecture */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Token Manager */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Agent &amp; n8n API Tokens
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tokens are stored server-side as SHA-256 hashes and sent via Authorization: Bearer.
              </p>
            </div>
            {envTokenConfigured && (
              <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                Env token active
              </span>
            )}
          </div>

          <form onSubmit={handleCreateToken} className="mt-4 flex flex-wrap items-center gap-2">
            <input
              type="text"
              required
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="Token label (e.g. MacBook n8n)"
              className="h-9 min-w-[180px] flex-1 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <select
              value={tokenScope}
              onChange={(e) => setTokenScope(e.target.value as AgentCliKind | 'n8n' | 'all')}
              aria-label="Token target scope"
              className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="n8n">Local n8n</option>
              {AGENT_CLIS.map((cli) => (
                <option key={cli} value={cli}>
                  {AGENT_CLI_LABELS[cli]}
                </option>
              ))}
              <option value="all">All Agents</option>
            </select>
            <button
              type="submit"
              disabled={creatingToken}
              className="inline-flex h-9 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              Generate Token
            </button>
          </form>

          {newlyMintedToken && (
            <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  Copy this token now — it will not be shown again
                </span>
                <button
                  type="button"
                  onClick={() => copyText('new-token', newlyMintedToken)}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                >
                  {copiedId === 'new-token' ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {copiedId === 'new-token' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <code className="mt-1.5 block break-all font-mono text-xs text-slate-900 dark:text-slate-100">
                {newlyMintedToken}
              </code>
            </div>
          )}

          <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
            {tokens.length === 0 ? (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                No workspace API tokens created yet. Generate one above to authorize your local n8n
                instance or CLI agent scripts.
              </p>
            ) : (
              tokens.map((tok) => (
                <div
                  key={tok.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{tok.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{tok.prefix}</span>
                      <span aria-hidden="true">·</span>
                      <span>{tok.agentCli}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {tok.lastUsedAt
                          ? `Used ${new Date(tok.lastUsedAt).toLocaleTimeString()}`
                          : 'Never used'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRevokeToken(tok.id)}
                    title="Revoke token"
                    className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Revoke
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Local n8n Pull + Push Blueprint */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Local n8n Pipeline Flow
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Works behind firewalls on localhost:5678 without exposing your local machine
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText('n8n-json', n8nJsonText)}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedId === 'n8n-json' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedId === 'n8n-json' ? 'Copied JSON' : 'Copy Workflow JSON'}
            </button>
          </div>

          <ol className="mt-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">01.</span>
              <span>
                <strong>Dispatch a task</strong>: assign it to Codex, Claude Code, or Agy and move it
                to <em>In Progress</em> (or click <em>Queue</em>). Cadence calls the n8n Webhook
                trigger at <code className="font-mono text-[11px]">N8N_DISPATCH_WEBHOOK_URL</code>.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">02.</span>
              <span>
                <strong>n8n claims that task</strong>{' '}
                <code className="font-mono text-[11px] text-slate-900 dark:text-slate-100">
                  POST {origin}/api/v1/pipeline/claim
                </code>{' '}
                by its key; a task already running is never handed out twice.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">03.</span>
              <span>
                <strong>SSH node runs the agent</strong> on the{' '}
                <code className="font-mono text-[11px]">cadence-agent-worker</code> container:{' '}
                <code className="font-mono">cadence-run</code> starts{' '}
                <code className="font-mono">codex exec</code>,{' '}
                <code className="font-mono">claude -p</code>, or{' '}
                <code className="font-mono">agy -p</code> by{' '}
                <code className="font-mono text-[11px]">agentCli</code> in{' '}
                <code className="font-mono text-[11px]">/workspace</code>.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">04.</span>
              <span>
                <strong>Callback webhook</strong> posts execution summary and status to{' '}
                <code className="font-mono text-[11px] text-slate-900 dark:text-slate-100">
                  POST {origin}/api/v1/webhooks/n8n
                </code>
                , updating Kanban &amp; Velocity charts live.
              </span>
            </li>
          </ol>

          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            <div>GET {origin}/api/v1/manifest</div>
            <div className="mt-0.5 text-slate-500">
              Machine-readable endpoint manifest for agent tools &amp; n8n HTTP Request nodes
            </div>
          </div>
        </section>
      </div>

      {/* CLI Quick-Connect Code Snippets */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Agent CLI Quick-Connect Commands
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ready-to-run shell commands connecting your local terminal directly to this Cadence
              instance
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
              role="tablist"
            >
              {CLI_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeCliTab === tab.id}
                  onClick={() => setActiveCliTab(tab.id)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    activeCliTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => copyText('cli-snippet', cliSnippet)}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedId === 'cli-snippet' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedId === 'cli-snippet' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <pre className="mt-4 overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800">
          <code>{cliSnippet}</code>
        </pre>
      </section>

      {/* MCP Server Settings */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Plug className="h-4 w-4 text-blue-600" aria-hidden="true" />
              MCP Server Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Let Claude Code, Codex, Agy or n8n read and change projects, tasks and sprints through the{' '}
              Cadence MCP server (Streamable HTTP, Agent API Token as Bearer)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
              role="tablist"
              aria-label="MCP client"
            >
              {MCP_CLIENTS.map((client) => (
                <button
                  key={client.id}
                  type="button"
                  role="tab"
                  aria-selected={mcpClient === client.id}
                  onClick={() => setMcpClient(client.id)}
                  className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    mcpClient === client.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {client.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => copyText('mcp-snippet', mcpSnippet)}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedId === 'mcp-snippet' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedId === 'mcp-snippet' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <fieldset>
              <legend className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Where does the client run?
              </legend>
              <div className="mt-2 space-y-1.5">
                {MCP_TARGETS.map((target) => (
                  <label
                    key={target.id}
                    className={`flex cursor-pointer gap-2.5 rounded-md border px-3 py-2 text-xs transition-colors ${
                      mcpTarget === target.id
                        ? 'border-blue-500 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/40'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="mcp-target"
                      value={target.id}
                      checked={mcpTarget === target.id}
                      onChange={() => setMcpTarget(target.id)}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span>
                      <span className="block font-medium text-slate-900 dark:text-slate-100">{target.label}</span>
                      <span className="block text-slate-500 dark:text-slate-400">{target.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Endpoint</span>
                <button
                  type="button"
                  onClick={() => copyText('mcp-url', mcpUrl)}
                  className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  {copiedId === 'mcp-url' ? 'Copied' : 'Copy URL'}
                </button>
              </div>
              <div className="mt-1 break-all font-mono text-xs text-slate-900 dark:text-slate-100">{mcpUrl}</div>
              <div className="mt-1 font-mono text-[11px] text-slate-500">
                Authorization: Bearer {newlyMintedToken ? `${newlyMintedToken.slice(0, 10)}…` : '<Agent API Token>'}
              </div>
            </div>

            {!newlyMintedToken && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Create an Agent API Token above and the snippets fill it in. Tokens are shown only once.
              </p>
            )}

            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                {MCP_TOOL_NAMES.length} tools
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {MCP_TOOL_NAMES.map((tool) => (
                  <code
                    key={tool}
                    className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {tool}
                  </code>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4 lg:col-span-8">
            <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 dark:border-slate-800">
              <code>{mcpSnippet}</code>
            </pre>

            <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Agent worker container (all three CLIs at once)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    With <code className="font-mono">CADENCE_TOKEN</code> set, <code className="font-mono">cadence-agent-worker</code>{' '}
                    registers <code className="font-mono">http://cadence-dashboard:3000/mcp</code> for Claude Code, Codex and Agy on every start.
                  </p>
                </div>
                <button
              type="button"
              onClick={() => copyText('mcp-worker-env', workerMcpEnv)}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedId === 'mcp-worker-env' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copiedId === 'mcp-worker-env' ? 'Copied' : 'Copy'}
            </button>
              </div>
              <pre className="mt-3 overflow-x-auto rounded-md bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100">
                <code>{workerMcpEnv}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Row: Live Webhook Event Tester + Real-Time Activity Stream */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Dispatch Live Pipeline Event
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Test the real n8n webhook handler and watch board status &amp; velocity update over
            WebSocket.
          </p>

          <form onSubmit={handleSendTestEvent} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Webhook Event
                </label>
                <select
                  value={testEvent}
                  onChange={(e) =>
                    setTestEvent(
                      e.target.value as 'assign' | 'progress' | 'complete' | 'create_backlog'
                    )
                  }
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="assign">Assign &amp; Start CLI</option>
                  <option value="progress">Report CLI Progress</option>
                  <option value="complete">Report Task Complete</option>
                  <option value="create_backlog">Create Backlog Issue</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Agent CLI
                </label>
                <select
                  value={testAgent}
                  onChange={(e) => setTestAgent(e.target.value as AgentCliKind)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {AGENT_CLIS.map((cli) => (
                    <option key={cli} value={cli}>
                      {AGENT_CLI_LABELS[cli]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {testEvent === 'create_backlog' ? (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  New Backlog Title
                </label>
                <input
                  type="text"
                  required
                  value={testTitle}
                  onChange={(e) => setTestTitle(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Target Issue
                  </label>
                  <select
                    value={testTaskKey}
                    onChange={(e) => setTestTaskKey(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {tasks.map((t) => (
                      <option key={t.id} value={t.key}>
                        {t.key} — {t.title.slice(0, 28)}
                      </option>
                    ))}
                  </select>
                </div>
                {testEvent === 'complete' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Target Status
                    </label>
                    <select
                      value={testStatus}
                      onChange={(e) => setTestStatus(e.target.value as TaskStatus)}
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="in_review">In Review</option>
                      <option value="ready_to_merge">Ready to Merge</option>
                      <option value="ready_to_release">Ready to Release (+velocity)</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Execution Summary
              </label>
              <input
                type="text"
                value={testSummary}
                onChange={(e) => setTestSummary(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={sendingTest}
                className="inline-flex whitespace-nowrap items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {sendingTest ? 'Dispatching...' : 'Send Live Event'}
              </button>
              {testFeedback && (
                <span className="text-xs text-emerald-700 dark:text-emerald-400">
                  {testFeedback}
                </span>
              )}
            </div>
          </form>
        </section>

        {/* Real-Time Pipeline & Agent Activity Feed */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Real-Time Pipeline &amp; Workspace Activity
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Live audit stream of human edits, n8n dispatches, and CLI agent status callbacks
          </p>

          <div className="mt-4 max-h-80 divide-y divide-slate-100 overflow-y-auto pr-1 dark:divide-slate-800">
            {activities.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No events recorded yet.</p>
            ) : (
              activities.map((ev) => (
                <div key={ev.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {ev.actorName}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-700 dark:text-slate-300">{ev.action}</span>
                    </div>
                    <time className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {new Date(ev.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </time>
                  </div>
                  {ev.details && (
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {ev.details}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
