# Herdr factory

Turns an issue into a merged pull request. A builder agent writes the change, a different agent checks it, and the factory pushes, opens the PR and merges it once everything passes.

Agents run in a **Docker container** that sees only its own job's folder (the top folder under the jobs folder) and its own home volume. Your files, logins, keychain and GitHub don't exist in there. Only the factory script, running as you, talks to GitHub. See [docs/agent-isolation.md](docs/agent-isolation.md) for the design.

## How a job runs

1. **Build.** The builder works on a fresh copy of the code in `/Users/Shared/factory/jobs/<id>/try-<n>/build` and commits. It never touches your own repos.
2. **Check.** The repo's checks run (for example `bun test`), in the container.
3. **Verify.** A different agent reviews the work. It may ask for a second verifier.
4. **Merge.** The factory pushes, opens a PR, waits for CI and merges.

If a step fails, the factory retries, up to 3 tries. After that, or if an agent is stuck, the job moves to **needs_human** with a reason.

Each stage has a time limit, `stage_minutes` in the repo's `factory.toml` (default 20).

## One-time setup

### 1. Docker and the jobs folder

Install Docker Desktop and keep it running while the factory runs. Make the jobs folder, private to you:

```sh
mkdir -p /Users/Shared/factory/jobs && chmod 700 /Users/Shared/factory/jobs
```

### 2. Build the agent container

```sh
bash docker/build.sh
```

The image (`herdr-factory-agent`) is Debian with git, Bun, Claude Code, agy and pstack, installed with their official installers. Re-run it to update the tools. Each command runs as an unprivileged user, with no capabilities, through `docker/run.sh`, which mounts only the job's own folder, and refuses the jobs folder itself and anything outside it.

Agent logins and settings live in the Docker volume `factory-agent-home`, mounted as the container's home folder. Rebuilding the image keeps them.

Check the isolation:

```sh
bash docker/check-isolation.sh
```

All 14 checks should pass.

### 3. Sign in the agents

Make a scratch job folder once with `mkdir -p /Users/Shared/factory/jobs/setup`. Then run a command in the container with `docker/run.sh /Users/Shared/factory/jobs/setup <command>`. There is no keychain and no browser in the container, so every login is saved as a file in the volume, and nothing can pop up on your screen.

**Claude's first-run settings** (once):

```sh
docker/run.sh /Users/Shared/factory/jobs/setup bun -e 'const f=require("fs"),H=process.env.HOME;const c=f.existsSync(H+"/.claude.json")?JSON.parse(f.readFileSync(H+"/.claude.json","utf8")):{};c.hasCompletedOnboarding=true;f.writeFileSync(H+"/.claude.json",JSON.stringify(c));f.mkdirSync(H+"/.claude",{recursive:true});f.writeFileSync(H+"/.claude/settings.json",JSON.stringify({skipDangerousModePermissionPrompt:true}))'
```

**Claude** (uses your subscription, not the API): as yourself, run `claude setup-token`, sign in, and copy the `sk-ant-oat…` token. Save it at a hidden prompt (fish shell):

```fish
read -s -P "token: " t; echo $t | docker/run.sh /Users/Shared/factory/jobs/setup sh -c 'read t; umask 077; echo "export CLAUDE_CODE_OAUTH_TOKEN=$t" > ~/.factory-env'; set -e t
```

The container loads `~/.factory-env` before every command. Put only `export` lines in it.

**agy:** run `docker/run.sh /Users/Shared/factory/jobs/setup agy` in a terminal, choose **Google OAuth**, open the link in Chrome, and paste the code into the terminal yourself. Its login is saved in `~/.gemini/antigravity-cli/`.

**Check every agent answers with nobody at the keyboard:**

```sh
bash docker/check-agents.sh
```

### 4. Signed-in agents, and onboarding a new one

Only agents listed in `READY` in `src/agents.ts` can be chosen. Today that's `claude` and `agy`. `codex` and `omp` are refused with "not signed in in the container".

**The rule: an agent must keep its login in an environment variable (an `export` line in `~/.factory-env`) or in a file in the container's home.** In the container that's the only option anyway, so a Linux build of the agent is all you need.

**To onboard an agent:**

1. Add its official Linux installer to `docker/Dockerfile`, move its program to `/usr/local/bin` like the others, and run `bash docker/build.sh`.
2. Sign it in inside the container, as above. Prefer a token or API key in `~/.factory-env`. Otherwise use its terminal sign-in, open links in Chrome, and paste codes yourself.
3. Add a line for it to `ask()` in `docker/check-agents.sh`: one question it can answer with no terminal.
4. Add it to `READY` in `src/agents.ts`, and add its command line to `agentArgv` if it's new.
5. Run `bash docker/check-agents.sh`. All agents must pass. A hang fails.

### 5. Allow the repo

Unattended agents may only work in repos listed in `UNATTENDED` in `src/agents.ts`. Today that's `rubybear-lgtm/factory-sandbox` and the factory itself, `rubybear-lgtm/herdr-factory` (approved 2026-12-07, with auto-merge). Adding a repo needs the owner's OK.

The repo needs a `factory.toml` on its base branch:

```toml
base = "main"
checks = ["bun test"]
ci = "required"
verify = "verify/guide.md"
driver = "cli"
stage_minutes = 20
```

Check everything is ready:

```sh
bun src/cli.ts doctor ~/Documents/dev/factory-sandbox main
```

## Running jobs

Write the issue as JSON:

```json
{"id":"SBX-60","title":"Add a first command","body":"Add `first`. It prints the oldest real note… Add tests."}
```

Then run it. Builder `claude` and checker `agy` are the defaults:

```sh
bun src/cli.ts run issues/sbx-60.json ~/Documents/dev/factory-sandbox main
```

To choose the agents, use `submit`. This is what the Herdr menu uses:

```sh
bun src/cli.ts submit '<issue json>' <repo> <base> <builder|auto> [checker] [manager|none]
```

With `auto`, a manager (`claude` or `agy`) plans the work and picks the builder. An agent never checks its own work.

Watch agents work in your Herdr window. Their terminals are named `f-<id>-b<try>` (builder) and similar.

## Commands

| Command | What it does |
|---|---|
| `status` | Every job, its stage, try, PR and reason |
| `retry <id>` | Start a needs_human job again |
| `continue <id>` | Resume a job that was interrupted |
| `launch <id>` | Run a job in the background |
| `doctor <repo> <base>` | Check tools, GitHub login and `factory.toml` |
| `health --json` | Docker and image state now, plus the last saved agent and isolation checks, as JSON |
| `check` | Run `docker/check-isolation.sh` and `docker/check-agents.sh`, save the results to `$FACTORY_HOME/health.json`, exit non-zero on any failure |
| `repos --json` | Repos you can submit to (allowed, with a folder in `~/Documents/dev`), the next free job id for each, and the signed-in agents |
| `stop` | Stop the factory. Nothing merges until `resume` |
| `resume` | Undo `stop` |

Run them as `bun src/cli.ts <command>`. Job state lives in `~/.local/state/herdr-factory/factory.db` (set `FACTORY_HOME` to move it).

## Herdr panel

The Factory panel in Herdr lists the jobs and has these controls (install it by copying `herdr-mod` to `~/.config/herdr-app/mods/factory`):

- **Health strip** under the title: coloured dots for Docker running, image built (and when), each signed-in agent, and isolation (`16/16`, when last checked). **Run checks** runs `check`. It can't start twice at once.
- **New job** opens a form: repo, job id (the next free one, editable), title, body, builder (`auto` or a signed-in agent) and checker. It calls `submit` and shows its errors. `auto` is managed by claude.
- **Rebuild image** opens a Herdr terminal tab in the repo running `bash docker/build.sh`, so you see the build output.

## Troubleshooting

- **"Cannot connect to the Docker daemon":** start Docker Desktop.
- **A builder sits on a setup screen** (theme, trust, "Bypass Permissions"): Claude's first-run settings are missing from the volume. Run the first-run command in step 3 again.
- **"builder is stuck: Sign in required":** that agent isn't signed in inside the container.
- **A job stays in building or checking but no agent is running:** it was abandoned. Mark it needs_human, or `retry` it.

## Development

```sh
bun test          # 61 tests (4 are skipped)
bun run types     # type check
```

`live/planted.ts` runs a real job whose builder plants a bug the tests miss. The real verifier must block it.

## Removing it

The container: `docker rmi herdr-factory-agent && docker volume rm factory-agent-home`.

An older install may still have the `factory-agent` Mac user. Remove it by hand: `sudo sysadminctl -deleteUser factory-agent`, `sudo rm -f /etc/sudoers.d/factory-agent /usr/local/libexec/factory-run` and `sudo rm -rf /usr/local/lib/factory-agent`.
