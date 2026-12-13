/** MCP client settings for the Cadence MCP server (POST /mcp, Streamable HTTP, Bearer token). */

export type McpClientKind = 'claude-code' | 'codex' | 'agy' | 'n8n';

/** Where the MCP client runs, which decides the URL it must use to reach the dashboard. */
export type McpTarget = 'host' | 'docker' | 'host-gateway';

export const MCP_SERVER_NAME = 'cadence';

export const MCP_CLIENTS: { id: McpClientKind; label: string }[] = [
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex CLI' },
  { id: 'agy', label: 'Agy CLI' },
  { id: 'n8n', label: 'n8n MCP Client' },
];

export const MCP_TARGETS: { id: McpTarget; label: string; hint: string }[] = [
  { id: 'host', label: 'This machine', hint: 'A CLI running on the same machine as your browser.' },
  {
    id: 'docker',
    label: 'Agent worker / Docker network',
    hint: 'Containers on the dashboard network (cadence_default), such as cadence-agent-worker.',
  },
  {
    id: 'host-gateway',
    label: 'Other containers (n8n)',
    hint: 'Containers on other networks, such as n8n, reach the dashboard through the Docker host.',
  },
];

export function buildMcpUrl(target: McpTarget, origin: string): string {
  if (target === 'docker') return 'http://cadence-dashboard:3000/mcp';
  const clean = origin.replace(/\/+$/, '');
  if (target === 'host-gateway') {
    try {
      const url = new URL(clean);
      return `${url.protocol}//host.docker.internal${url.port ? `:${url.port}` : ''}/mcp`;
    } catch {
      return 'http://host.docker.internal:3001/mcp';
    }
  }
  return `${clean}/mcp`;
}

/**
 * Settings for one client. `token` is the plain token when one was just created; otherwise the
 * snippets read it from the CADENCE_TOKEN environment variable, or show a placeholder where the
 * client cannot read environment variables.
 */
export function buildMcpSnippet(client: McpClientKind, url: string, token: string | null): string {
  const literal = token ?? '<CADENCE_TOKEN>';
  const shellToken = token ?? '$CADENCE_TOKEN';
  const exportLine = `export CADENCE_TOKEN="${token ?? '<paste an Agent API Token>'}"`;

  switch (client) {
    case 'claude-code':
      return `# Option A: register for every project (stored in ~/.claude.json)
${exportLine}
claude mcp add --scope user --transport http ${MCP_SERVER_NAME} ${url} \\
  --header "Authorization: Bearer ${shellToken}"

# Option B: commit .mcp.json at the repo root; Claude Code expands \${CADENCE_TOKEN}
${JSON.stringify(
  {
    mcpServers: {
      [MCP_SERVER_NAME]: {
        type: 'http',
        url,
        headers: { Authorization: 'Bearer ${CADENCE_TOKEN}' },
      },
    },
  },
  null,
  2
)}

# Headless runs must allow the tools:  claude -p "..." --allowedTools "mcp__${MCP_SERVER_NAME}"
claude mcp list`;

    case 'codex':
      return `# Codex reads the token from CADENCE_TOKEN when it starts
${exportLine}
codex mcp add ${MCP_SERVER_NAME} --url ${url} --bearer-token-env-var CADENCE_TOKEN

# Or add it to ~/.codex/config.toml yourself:
[mcp_servers.${MCP_SERVER_NAME}]
url = "${url}"
bearer_token_env_var = "CADENCE_TOKEN"

codex mcp list`;

    case 'agy':
      return `# agy stores the header in ~/.gemini/config/mcp_config.json (no env var expansion)
agy mcp add --type http --header "Authorization: Bearer ${shellToken}" ${MCP_SERVER_NAME} ${url}

# Or write ~/.gemini/config/mcp_config.json (or <repo>/.agents/mcp_config.json) yourself:
${JSON.stringify(
  {
    mcpServers: {
      [MCP_SERVER_NAME]: {
        serverUrl: url,
        headers: { Authorization: `Bearer ${literal}` },
      },
    },
  },
  null,
  2
)}

agy mcp list`;

    case 'n8n':
      return `# n8n: add an "MCP Client Tool" node to an AI Agent node
Endpoint:          ${url}
Server Transport:  HTTP Streamable
Authentication:    Header Auth
  Name:            Authorization
  Value:           Bearer ${literal}
Tools to Include:  All

# n8n runs in its own container: use the "Other containers (n8n)" URL, or connect n8n to the
# dashboard network and use the Docker network URL:
#   docker network connect cadence_default n8n`;
  }
}

/** .env lines for agent-worker/, which registers the server with all three CLIs on start. */
export function buildWorkerMcpEnv(token: string | null): string {
  return `# agent-worker/.env
CADENCE_URL=http://cadence-dashboard:3000
CADENCE_TOKEN="${token ?? '<paste an Agent API Token>'}"
CADENCE_MCP=true

# Apply: restart the worker, or re-run the setup in place
docker compose -f agent-worker/docker-compose.yml up -d --force-recreate
docker exec -u agent cadence-agent-worker cadence-mcp-setup`;
}

/** Tools the Cadence MCP server exposes (server/mcp.ts). */
export const MCP_TOOL_NAMES = [
  'cadence_list_projects',
  'cadence_create_project',
  'cadence_list_members',
  'cadence_list_tasks',
  'cadence_get_task',
  'cadence_create_task',
  'cadence_update_task',
  'cadence_delete_task',
  'cadence_list_sprints',
  'cadence_create_sprint',
  'cadence_update_sprint',
  'cadence_get_velocity',
];
