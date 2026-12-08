# Verify notes for herdr-factory

This repo is the factory itself. It runs coding agents unattended, so its isolation code matters most.

- Run `bun install --frozen-lockfile`, then `bun run types` and `bun test`. Save the output as evidence.
- You run inside the agent container. There is no Docker, sudo, Herdr or GitHub in here, so you can't run
  `docker/check-isolation.sh`, `docker/check-agents.sh` or real jobs. Read those scripts carefully instead, and test their logic with
  plain shell where you can (for example, call the folder checks in `docker/run.sh` with a stub in place of `docker`).
- Block any change that weakens isolation: a wider Docker mount, added capabilities or devices, the Docker socket,
  host networking, a GitHub token or SSH key reaching agents, agents allowed outside the jobs folder, or an added repo
  in `UNATTENDED`, unless the issue asks for exactly that.
- Check README.md still matches the behaviour the change touches.
