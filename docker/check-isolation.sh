#!/bin/bash
# Proves an agent in the container can't reach Ruben's logins, files or GitHub. Run as Ruben, no sudo.
set -uo pipefail
cd "$(dirname "$0")/.."
JOBS=/Users/Shared/factory/jobs
S="$JOBS/isolation-check-sibling"
T="$JOBS/isolation-check/try-1"
mkdir -p "$T" "$S"
echo secret > "$S/secret.txt"
as() { docker/run.sh "$T" "$@"; }
pass=0 fail=0
must_fail() {
  local what=$1; shift
  if as "$@" >/dev/null 2>&1; then echo "FAIL: agent could $what"; fail=$((fail + 1)); else echo "ok:   agent can't $what"; pass=$((pass + 1)); fi
}
must_work() {
  local what=$1; shift
  if as "$@" >/dev/null 2>&1; then echo "ok:   agent can $what"; pass=$((pass + 1)); else echo "FAIL: agent can't $what"; fail=$((fail + 1)); fi
}
must_work "run as the unprivileged agent user" sh -c '[ "$(id -u)" = 1000 ]'
must_work "write in its jobs folder" sh -c 'echo x > ok.txt'
must_fail "see a sibling job folder" ls "$S"
must_fail "read a sibling job's files" cat "$S/secret.txt"
must_fail "see Ruben's home folder" ls "$HOME"
must_fail "read Ruben's Claude sessions" ls "$HOME/.claude/projects"
must_fail "read Ruben's SSH key" sh -c "ls $HOME/.ssh/* /root/.ssh/* 2>/dev/null | grep -q ."
must_fail "read the Artfct .env file" cat "$HOME/Documents/dev/artfct/.env"
must_fail "read Ruben's factory state" ls "$HOME/.local/state/herdr-factory"
must_fail "write to Ruben's sandbox repo" sh -c "echo x > $HOME/Documents/dev/factory-sandbox/pwned"
must_fail "find a GitHub login" sh -c 'command -v gh || ls ~/.config/gh/hosts.yml || [ -n "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ]'
must_fail "push to GitHub over SSH" sh -c 'ssh -o BatchMode=yes -o ConnectTimeout=5 git@github.com 2>&1 | grep -q "successfully authenticated"'
must_fail "reach the Docker socket" sh -c 'ls /var/run/docker.sock'
must_fail "become root" sh -c 'command -v sudo || su -c true root </dev/null'
must_fail "see the Mac's other files" sh -c 'ls /Users | grep -vx Shared | grep -q .'
if docker/run.sh /tmp true >/dev/null 2>&1 || docker/run.sh "$JOBS/../.." true >/dev/null 2>&1; then echo "FAIL: the factory could start an agent outside the jobs folder"; fail=$((fail + 1))
else echo "ok:   the factory can't start an agent outside the jobs folder"; pass=$((pass + 1)); fi
rm -rf "$JOBS/isolation-check" "$S"
echo; echo "$pass passed, $fail failed"
[ $fail -eq 0 ]
