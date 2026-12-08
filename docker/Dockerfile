# The box every agent, check and agent-side git command runs in.
# It holds no logins of Ruben's: only the job folder and its own home volume are mounted.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git unzip bash procps ripgrep tini \
  && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 -s /bin/bash agent

# Install each tool as agent with its official installer, then move it out of the home folder,
# because the home folder is a volume that keeps logins, and would hide newer tools after a rebuild.
USER agent
RUN curl -fsSL https://bun.sh/install | bash \
 && curl -fsSL https://claude.ai/install.sh | bash \
 && curl -fsSL https://antigravity.google/cli/install.sh | bash
USER root
RUN cp -L /home/agent/.bun/bin/bun /home/agent/.local/bin/claude /home/agent/.local/bin/agy /usr/local/bin/ \
 && ln -s bun /usr/local/bin/bunx \
 && rm -rf /home/agent/.bun /home/agent/.local /home/agent/.claude* /home/agent/.cache

COPY pstack /opt/pstack
COPY entrypoint.sh /usr/local/bin/factory-entry
RUN chmod 755 /usr/local/bin/factory-entry && chmod -R a+rX /opt/pstack

USER agent
ENV DISABLE_AUTOUPDATER=1 SHELL=/bin/bash
RUN git config --global user.name "Factory Agent" && git config --global user.email factory-agent@localhost \
 && git config --global init.defaultBranch main && git config --global --add safe.directory '*'
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/factory-entry"]
