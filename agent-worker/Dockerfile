# Cadence agent worker: sshd plus the agent CLIs (Codex, Claude Code, Antigravity `agy`, Grok Build `grok`), working on the repo mounted at /workspace.
# n8n reaches it over SSH (the SSH node) and runs `cadence-run <agentCli> <taskKey>`.
FROM oven/bun:1.4.5 AS bun

FROM node:22-bookworm-slim
ARG CODEX_VERSION=latest
ARG CLAUDE_CODE_VERSION=latest

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      openssh-server git curl ca-certificates jq ripgrep procps less util-linux \
      build-essential cmake pkg-config libssl-dev \
 && rm -rf /var/lib/apt/lists/* \
 && rm -f /etc/ssh/ssh_host_*

# Browser for Playwright tests: Microsoft Edge (the msedge channel works with every Playwright
# version) and Xvfb, so headed tests run too. BROWSER=none leaves both out.
ARG BROWSER=msedge
RUN if [ "$BROWSER" = "msedge" ]; then \
      curl -fsSL https://packages.microsoft.com/keys/microsoft.asc -o /usr/share/keyrings/microsoft.asc \
      && echo 'deb [arch=amd64 signed-by=/usr/share/keyrings/microsoft.asc] https://packages.microsoft.com/repos/edge stable main' \
           > /etc/apt/sources.list.d/microsoft-edge.list \
      && apt-get update \
      && apt-get install -y --no-install-recommends microsoft-edge-stable xvfb xauth fonts-liberation fonts-noto-color-emoji \
      && rm -rf /var/lib/apt/lists/* \
      && /opt/microsoft/msedge/msedge --version; \
    fi

# Rust toolchain for repos that build with cargo (tests, clippy, rustfmt). The toolchain is
# shared and read-only; each user's crate registry lives in its own CARGO_HOME (~/.cargo).
# RUST_TOOLCHAIN=none leaves Rust out of the image.
ARG RUST_TOOLCHAIN=stable
ENV RUSTUP_HOME=/usr/local/rustup
RUN if [ "$RUST_TOOLCHAIN" != "none" ]; then \
      curl -fsSL https://sh.rustup.rs -o /tmp/rustup-init.sh \
      && CARGO_HOME=/usr/local/cargo sh /tmp/rustup-init.sh -y --no-modify-path --profile minimal \
           --default-toolchain "$RUST_TOOLCHAIN" --component clippy,rustfmt \
      && rm -f /tmp/rustup-init.sh \
      && chmod -R a+rX /usr/local/rustup /usr/local/cargo \
      && /usr/local/cargo/bin/cargo --version; \
    fi
# SSH sessions do not inherit ENV: login shells pick the toolchain up from here.
RUN printf '%s\n' 'export RUSTUP_HOME=/usr/local/rustup' \
      '[ -d /usr/local/cargo/bin ] && export PATH="/usr/local/cargo/bin:$PATH"' > /etc/profile.d/rust.sh

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx \
 && npm install -g "@openai/codex@${CODEX_VERSION}" "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force

# Antigravity CLI (agy), from Google's installer. Rebuild the image to update it.
RUN curl -fsSL https://antigravity.google/cli/install.sh -o /tmp/agy-install.sh \
 && HOME=/tmp/agy-home bash /tmp/agy-install.sh --dir /usr/local/bin \
 && rm -rf /tmp/agy-install.sh /tmp/agy-home \
 && agy --version

# Grok Build (grok), from xAI's installer; GROK is its channel (stable, alpha, enterprise) or none to
# leave it out. The installer links grok to the binary it downloads under $HOME/.grok, so it installs
# into /opt/grok, readable by every user; runs pass --no-auto-update. It also links the old Cursor
# name `agent`, which is dropped here: it would read like the agent user.
ARG GROK=stable
RUN if [ "$GROK" != "none" ]; then \
      curl -fsSL https://x.ai/cli/install.sh -o /tmp/grok-install.sh \
      && HOME=/opt/grok GROK_CHANNEL="$GROK" GROK_BIN_DIR=/usr/local/bin bash /tmp/grok-install.sh \
      && rm -f /tmp/grok-install.sh \
      && if [ -L /usr/local/bin/agent ]; then rm -f /usr/local/bin/agent; fi \
      && chmod -R a+rX /opt/grok \
      && grok --version; \
    fi

# The image's uid 1000 user becomes `agent`. '*' keeps it unable to use a password but not
# "locked", which sshd would reject even for key logins.
RUN usermod -l agent -d /home/agent -m node \
 && groupmod -n agent node \
 && usermod -p '*' -s /bin/bash agent \
 && git config --system --add safe.directory '*'

COPY sshd_config /etc/ssh/sshd_config
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
COPY cadence-run cadence-pack cadence-mcp-setup capacity.mjs accounts.mjs remote.mjs cadence-auth.mjs /usr/local/bin/
# Scripts may have been checked out with CRLF on Windows.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh /usr/local/bin/cadence-auth.mjs /usr/local/bin/cadence-run /usr/local/bin/cadence-pack /usr/local/bin/cadence-mcp-setup /etc/ssh/sshd_config \
 && chmod 755 /usr/local/bin/entrypoint.sh /usr/local/bin/cadence-run /usr/local/bin/cadence-pack /usr/local/bin/cadence-mcp-setup /usr/local/bin/cadence-auth.mjs \
 && ln -sf cadence-auth.mjs /usr/local/bin/cadence-auth

WORKDIR /workspace
EXPOSE 2222
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/2222"]
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
