# Cadence agent worker: sshd plus the agent CLIs (Codex, Claude Code, Antigravity `agy`), working on the repo mounted at /workspace.
# n8n reaches it over SSH (the SSH node) and runs `cadence-run <agentCli> <taskKey>`.
FROM oven/bun:1.4.5 AS bun

FROM node:22-bookworm-slim
ARG CODEX_VERSION=latest
ARG CLAUDE_CODE_VERSION=latest

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      openssh-server git curl ca-certificates jq ripgrep procps less util-linux \
 && rm -rf /var/lib/apt/lists/* \
 && rm -f /etc/ssh/ssh_host_*

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx \
 && npm install -g "@openai/codex@${CODEX_VERSION}" "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force

# Antigravity CLI (agy), from Google's installer. Rebuild the image to update it.
RUN curl -fsSL https://antigravity.google/cli/install.sh -o /tmp/agy-install.sh \
 && HOME=/tmp/agy-home bash /tmp/agy-install.sh --dir /usr/local/bin \
 && rm -rf /tmp/agy-install.sh /tmp/agy-home \
 && agy --version

# The image's uid 1000 user becomes `agent`. '*' keeps it unable to use a password but not
# "locked", which sshd would reject even for key logins.
RUN usermod -l agent -d /home/agent -m node \
 && groupmod -n agent node \
 && usermod -p '*' -s /bin/bash agent \
 && git config --system --add safe.directory '*'

COPY sshd_config /etc/ssh/sshd_config
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
COPY cadence-run cadence-mcp-setup /usr/local/bin/
# Scripts may have been checked out with CRLF on Windows.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh /usr/local/bin/cadence-run /usr/local/bin/cadence-mcp-setup /etc/ssh/sshd_config \
 && chmod 755 /usr/local/bin/entrypoint.sh /usr/local/bin/cadence-run /usr/local/bin/cadence-mcp-setup

WORKDIR /workspace
EXPOSE 2222
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/2222"]
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
