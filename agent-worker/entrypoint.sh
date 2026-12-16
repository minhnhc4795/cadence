#!/usr/bin/env bash
# Runs as root: prepares host keys, authorized keys and the session environment, then starts sshd.
set -euo pipefail

# Host key lives on a volume so n8n's known host stays valid across rebuilds.
install -d -m 700 /etc/ssh/hostkeys
if [ ! -f /etc/ssh/hostkeys/ssh_host_ed25519_key ]; then
  ssh-keygen -q -t ed25519 -N '' -f /etc/ssh/hostkeys/ssh_host_ed25519_key
fi

install -d -m 755 /etc/ssh/authorized_keys
{
  if [ -n "${AUTHORIZED_KEYS:-}" ]; then printf '%s\n' "$AUTHORIZED_KEYS"; fi
  if [ -f /config/authorized_keys ]; then cat /config/authorized_keys; echo; fi
} | sed 's/\r$//' | grep -E '^(ssh-|ecdsa-|sk-)' > /etc/ssh/authorized_keys/agent || true
chmod 644 /etc/ssh/authorized_keys/agent
if [ ! -s /etc/ssh/authorized_keys/agent ]; then
  echo "entrypoint: no public key in AUTHORIZED_KEYS or config/authorized_keys; SSH logins will fail." >&2
fi

# sshd does not pass the container environment to sessions, so cadence-run sources this file.
env_file=/etc/cadence-agent.env
: > "$env_file"
for name in CADENCE_URL CADENCE_TOKEN CADENCE_WORKSPACE CODEX_ARGS CLAUDE_ARGS AGY_ARGS GROK_ARGS CADENCE_BALANCE_CLIS XAI_API_KEY \
            CADENCE_BALANCE CADENCE_ORCHESTRATE_CODEX_MODEL CADENCE_ORCHESTRATE_CODEX_EFFORT \
            CADENCE_ORCHESTRATE_CODEX_SUBAGENT_MODEL CADENCE_ORCHESTRATE_AGY_MODEL CADENCE_ORCHESTRATE_AGY_SUBAGENT_MODEL \
            CADENCE_LOCK_WAIT CADENCE_QUOTA_WAIT CADENCE_MCP_NAME CADENCE_ISOLATION CADENCE_RUNS_DIR CADENCE_KEEP_RUNS \
            CADENCE_REPOS_DIR CADENCE_CARGO_TARGET_ROOT CADENCE_BUNDLES_DIR CADENCE_ACCOUNTS_DIR \
            OPENAI_API_KEY ANTHROPIC_API_KEY GEMINI_API_KEY; do
  if [ -n "${!name:-}" ]; then printf 'export %s=%q\n' "$name" "${!name}" >> "$env_file"; fi
done
chown root:agent "$env_file"
chmod 640 "$env_file"

if [ -n "${GIT_USER_NAME:-}" ]; then git config --system user.name "$GIT_USER_NAME"; fi
if [ -n "${GIT_USER_EMAIL:-}" ]; then git config --system user.email "$GIT_USER_EMAIL"; fi

# A fresh volume over /home/agent or the runs directory may be root-owned.
chown agent:agent /home/agent
mkdir -p "${CADENCE_RUNS_DIR:-/runs}" && chown agent:agent "${CADENCE_RUNS_DIR:-/runs}"
if [ -n "${CADENCE_CARGO_TARGET_ROOT:-}" ]; then
  mkdir -p "$CADENCE_CARGO_TARGET_ROOT" && chown agent:agent "$(dirname "$CADENCE_CARGO_TARGET_ROOT")" "$CADENCE_CARGO_TARGET_ROOT"
fi

# Point every agent CLI at the Cadence MCP server. Never fatal: sshd starts either way.
if [ "${CADENCE_MCP:-true}" != "false" ]; then
  runuser -u agent -- env HOME=/home/agent /usr/local/bin/cadence-mcp-setup || true
fi

# A virtual display for headed browser tests (playwright headless: false).
if command -v Xvfb > /dev/null; then
  runuser -u agent -- Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp > /dev/null 2>&1 &
  echo 'export DISPLAY=:99' >> "$env_file"
fi

if [ "${CADENCE_BALANCE:-true}" = true ]; then
  runuser -u agent -- env HOME=/home/agent node /usr/local/bin/capacity.mjs &
fi

mkdir -p /run/sshd
exec /usr/sbin/sshd -D -e -f /etc/ssh/sshd_config
