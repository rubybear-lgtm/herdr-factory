# Herdr factory

Turns an issue into a merged pull request. A builder agent writes the change, a different agent checks it, and the factory pushes, opens the PR and merges it once everything passes.

Agents run as a separate Mac user, `factory-agent`. It can't read your files, use your logins, or reach GitHub. Only the factory script, running as you, talks to GitHub. See [docs/agent-isolation.md](docs/agent-isolation.md) for the design.

## How a job runs

1. **Build.** The builder works on a fresh copy of the code in `/Users/Shared/factory/jobs/<id>/try-<n>/build` and commits. It never touches your own repos.
2. **Check.** The repo's checks run (for example `bun test`), as `factory-agent`.
3. **Verify.** A different agent reviews the work. It may ask for a second verifier.
4. **Merge.** The factory pushes, opens a PR, waits for CI and merges.

If a step fails, the factory retries, up to 3 tries. After that, or if an agent is stuck, the job moves to **needs_human** with a reason.

Each stage has a time limit, `stage_minutes` in the repo's `factory.toml` (default 20).

## One-time setup

### 1. Create the agent user

Start from `/`, not your home folder:

```sh
cd / && sudo bash ~/Documents/dev/herdr-factory/setup/install.sh
```

This closes your home folder to other users and creates the hidden user `factory-agent` with no admin rights. It also makes the shared jobs folder, copies the agent tools, and adds the one launcher you may run as `factory-agent` without a password.

Check it worked. This needs no sudo:

```sh
bash ~/Documents/dev/herdr-factory/setup/check-isolation.sh
```

All 14 checks should pass.

### 2. Sign in the agents as factory-agent

`factory-agent` has its own sign-ins, made from your normal accounts, and it can't use yours. It has no keychain and no default browser, so:

- Open sign-in links in Chrome yourself. Otherwise they open in Safari.
- Paste sign-in codes into the terminal by hand.

Every command below uses the launcher:

```sh
sudo -n -u factory-agent /usr/local/libexec/factory-run /Users/Shared/factory/jobs <command>
```

**Claude** (uses your subscription, not the API):

1. As yourself, run `claude setup-token`. Sign in, then copy the `sk-ant-oat…` token it prints.
2. Save it at a hidden prompt (fish shell):
   ```fish
   read -s -P "token: " t; echo $t | sudo -n -u factory-agent /usr/local/libexec/factory-run /Users/Shared/factory/jobs sh -c 'read t; umask 077; echo "export CLAUDE_CODE_OAUTH_TOKEN=$t" > ~/.factory-env'; set -e t
   ```
   The launcher loads `~/.factory-env` on every run. Put only `export` lines in it. Anything else in there runs before every command.

**agy:** run `agy` through the launcher, choose **Google OAuth**, and open the link in Chrome. Then paste the code into the terminal.

**Check both work:**

```sh
sudo -n -u factory-agent /usr/local/libexec/factory-run /Users/Shared/factory/jobs claude -p "say hi"
sudo -n -u factory-agent /usr/local/libexec/factory-run /Users/Shared/factory/jobs agy -p "say hi"
```

Claude's first-run setup and unattended mode are already accepted in `factory-agent`'s config. The factory trusts each job folder itself before Claude starts.

### 3. Signed-in agents, and onboarding a new one

Only agents listed in `READY` in `src/agents.ts` can be chosen. Today that's `claude` and `agy`. `codex` and `omp` are refused with "not signed in as factory-agent".

**The rule: an agent must log in without the macOS keychain.** `factory-agent` has no keychain on purpose. A keychain for a user who never signs in to the Mac locks, prompts and forgets its password. Agents run with nobody at the keyboard, so any keychain or sign-in box stalls a job. Every agent must read its login from one of these:

- an environment variable, saved as an `export` line in `/Users/factory-agent/.factory-env` (like Claude's `CLAUDE_CODE_OAUTH_TOKEN`)
- a file in `factory-agent`'s home (like agy's `~/.gemini/antigravity-cli/antigravity-oauth-token`)

If an agent asks for a keychain, click **Cancel**. It's fine as long as the agent still saves its login to a file. The check below proves it.

**To onboard an agent:**

1. Copy its program into `/usr/local/lib/factory-agent/bin` (add it to `setup/install.sh` and re-run the installer).
2. Sign it in as `factory-agent`. Prefer a token or API key saved in `.factory-env`. Otherwise use its terminal sign-in, open links in Chrome, and paste codes yourself.
3. Add a line for it to `ask()` in `setup/check-agents.sh`: one question it can answer with no terminal.
4. Add it to `READY` in `src/agents.ts`, and add its command line to `agentArgv` if it's new.
5. Run the check. All agents must pass:
   ```sh
   bash setup/check-agents.sh
   ```
   A hang fails. That's how a hidden sign-in or keychain box shows up.

### 4. Allow the repo

Unattended agents may only work in repos listed in `UNATTENDED` in `src/agents.ts`. Today that's only `rubybear-lgtm/factory-sandbox`. Adding a repo needs the owner's OK.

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
| `stop` | Stop the factory. Nothing merges until `resume` |
| `resume` | Undo `stop` |

Run them as `bun src/cli.ts <command>`. Job state lives in `~/.local/state/herdr-factory/factory.db` (set `FACTORY_HOME` to move it).

## Troubleshooting

- **A builder sits on a setup screen** (theme, trust, "Bypass Permissions"): `factory-agent`'s Claude config was reset. Open the terminal in Herdr and accept the screens yourself, or set the config up again.
- **"factory-agent is not in the sudoers file"** on every command: `~/.factory-env` holds something other than `export` lines. Remove it with `sudo rm /Users/factory-agent/.factory-env`, then save the token again.
- **"Couldn't save your login" / "a keychain cannot be found":** `factory-agent` has no keychain, on purpose. Click Cancel. If the agent then can't stay signed in, it needs a token or file login instead (see onboarding above). Run `setup/check-agents.sh` to confirm.
- **"builder is stuck: Sign in required":** that agent isn't signed in as `factory-agent`.
- **A job stays in building or checking but no agent is running:** it was abandoned. Mark it needs_human, or `retry` it.

## Development

```sh
bun test          # 56 tests (4 are skipped)
bun run types     # type check
```

`live/planted.ts` runs a real job whose builder plants a bug the tests miss. The real verifier must block it.

## Removing it

```sh
cd / && sudo bash ~/Documents/dev/herdr-factory/setup/uninstall.sh
```

This deletes `factory-agent`, the launcher, the copied tools and `/Users/Shared/factory`. Your home folder stays closed to other users.
