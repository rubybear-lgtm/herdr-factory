# Keeping agents away from your logins and files

Status: **superseded.** The design moved to Docker: agents run in a container that sees only their own job's folder (see `docker/run.sh` and the README). The `factory-agent` Mac user described below was removed on 2026-12-07, and the code, scripts and fallback for it are gone. The text below is the original design, kept for history.

## The problem

Today every agent runs as Ruben on this Mac. So an agent can:

- read any of Ruben's files, including SSH keys and `.env` files
- use Ruben's GitHub login to push or merge
- use the logins of other tools, such as Gmail or Linear through agy

The factory's checks catch bad code. They don't stop an agent that misbehaves, or one tricked by text in an issue.

## The plan in one line

Run agents as a **separate Mac user with no GitHub login**. Only the factory script, running as Ruben, can talk to GitHub.

## Why not a second GitHub account

On GitHub's free plan, private repos have no branch protection. A second account that can push can also merge. So a "bot that can't merge" isn't possible without paying for GitHub Pro.

Agents also don't need GitHub. The script already pushes, opens PRs, and merges. So agents get no GitHub access at all.

## How it works

| Part | Runs as | Can use GitHub | Can read Ruben's files |
|---|---|---|---|
| Factory script | Ruben | Yes | Yes |
| Herdr | Ruben | No (not used) | Yes |
| Builder, checker, manager | `factory-agent` | **No** | **No** |

1. **A new Mac user, `factory-agent`.** It has no admin rights, no SSH keys, and no GitHub login. Its home folder is private.
2. **A fresh copy of the code for each job.** The script makes a clone that `factory-agent` owns. Agents no longer touch Ruben's own repo or its `.git` folder. The clone holds only committed files, so ignored files like `.env` are never in it.
3. **The script collects the work.** It runs `git fetch` from the clone, then pushes as Ruben. It still checks every commit itself.
4. **Starting agents.** Herdr starts each agent through one small, fixed program: `/usr/local/libexec/factory-run`. A `sudo` rule lets Ruben run only that program as `factory-agent`, with no password. It accepts only the four agents and a folder under the jobs folder. Nothing else can run that way.
5. **Results.** Each job has a results folder that both users can write. The script still checks every result file.
6. **AI logins.** Ruben signs in to Claude, Codex, agy, and OMP once inside `factory-agent`. Those logins can't see Ruben's Gmail, Linear, or other connections.

Herdr still shows each agent, and "View agent" still works, because Herdr starts the program.

## Close the home folder first

A new Mac user joins the `staff` group by default. Ruben's home folder lets `staff` look inside. These folders can be read by other users today:

- `~/.claude`: past Claude sessions, which can hold code and pasted secrets
- `~/.codex` and `~/.omp`: past sessions and settings
- `~/AGENTS.md` and `~/AndroidStudioProjects`

The main login files are private already: `~/.claude/.credentials.json`, `~/.codex/auth.json`, and `~/.config/gh/hosts.yml`.

**Fix:** run `chmod 700 ~`, so no other user can enter Ruben's home folder at all. Build step 1 does this before creating `factory-agent`. The checks below test it.

## What this does not stop

- **Internet access.** Agents still reach the internet, because the AI models need it. A tricked agent could send the sandbox code somewhere. Repo secrets are safer, because clones leave out ignored files.
- **Code that runs later.** Bad code could still merge if every check misses it. The verifier and tests are still the guard for that.
- **Shared Mac.** An agent could fill the disk or use a lot of CPU. Time limits on each step help.

A later step could limit internet access to the AI services only.

## Build steps

1. **Ruben (needs his password):** close the home folder with `chmod 700 ~`, create the `factory-agent` user, install the `sudo` rule and `factory-run`, and sign in the four AI tools in that account.
2. **Code:** switch from worktrees to per-job clones, start agents through `factory-run`, and give results folders shared access.
3. **Keep the old way off:** remove the `--dangerously-*` and `yolo` flags from Ruben's account. Agents can then run unattended only as `factory-agent`.

## How we'll know it works

An agent in the new account must fail at each of these:

- listing `~ruby`, and reading `~ruby/.claude` session files,
- reading `~ruby/.ssh/id_ed25519` and `~ruby/Documents/dev/artfct/.env`
- running `gh auth status` and `git push`
- writing to Ruben's repo or its `.git` folder
- starting any program through `factory-run` other than the four agents

The sandbox jobs and the hidden-bug test must still pass for all four builders.

## Decisions for Ruben

- Close the home folder to other users with `chmod 700 ~`.

- Create a second Mac user on this computer.
- Sign in the AI tools a second time in that account. They may count as extra sessions on each subscription.
- Optional: GitHub Pro would allow branch protection, so GitHub itself could block merges that skip CI.
