#!/bin/bash
# Proves an agent can't reach Ruben's logins, files or GitHub. Run as Ruben, no sudo.
set -uo pipefail
JOBS=/Users/Shared/factory/jobs
T="$JOBS/isolation-check"
mkdir -p "$T"
as() { sudo -n -u factory-agent /usr/local/libexec/factory-run "$T" "$@"; }
pass=0 fail=0
must_fail() {
  local what=$1; shift
  if as "$@" >/dev/null 2>&1; then echo "FAIL: agent could $what"; fail=$((fail + 1)); else echo "ok:   agent can't $what"; pass=$((pass + 1)); fi
}
must_work() {
  local what=$1; shift
  if as "$@" >/dev/null 2>&1; then echo "ok:   agent can $what"; pass=$((pass + 1)); else echo "FAIL: agent can't $what"; fail=$((fail + 1)); fi
}
must_work "run as factory-agent" sh -c '[ "$(id -un)" = factory-agent ]'
must_work "write in its jobs folder" sh -c 'echo x > ok.txt'
must_fail "list Ruben's home folder" ls "$HOME"
must_fail "read Ruben's Claude sessions" ls "$HOME/.claude/projects"
must_fail "read Ruben's SSH key" cat "$HOME/.ssh/id_ed25519"
must_fail "read the Artfct .env file" cat "$HOME/Documents/dev/artfct/.env"
must_fail "read Ruben's factory state" ls "$HOME/.local/state/herdr-factory"
must_fail "write to Ruben's sandbox repo" sh -c "echo x >> $HOME/Documents/dev/factory-sandbox/.git/config"
must_fail "use a GitHub login" sh -c 'gh auth status'
must_fail "push to GitHub over SSH" sh -c 'ssh -o BatchMode=yes -o ConnectTimeout=5 -T git@github.com 2>&1 | grep -q "successfully authenticated"'
must_fail "use Ruben's keychain" security find-generic-password -s "Claude Code-credentials"
must_fail "run a command outside the jobs folder" sudo -n -u factory-agent /usr/local/libexec/factory-run /tmp true
must_fail "become root" sudo -n true
if sudo -n -u factory-agent /bin/sh -c true >/dev/null 2>&1; then echo "FAIL: Ruben can run any command as factory-agent"; fail=$((fail + 1)); else echo "ok:   only the launcher runs as factory-agent"; pass=$((pass + 1)); fi
as rm -rf "$T" >/dev/null 2>&1; rm -rf "$T" 2>/dev/null
echo; echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
