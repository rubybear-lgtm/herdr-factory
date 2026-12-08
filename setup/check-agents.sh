#!/bin/bash
# Proves each signed-in agent (READY in src/agents.ts) answers in the jail with nobody at the keyboard.
# FACTORY_JAIL=docker (default) uses the container; FACTORY_JAIL=user uses the factory-agent Mac user.
# A hang fails: that is how a sign-in or keychain box shows up. Run as Ruben, no sudo.
set -uo pipefail
cd "$(dirname "$0")/.."
case ${FACTORY_JAIL:-docker} in
  docker) mkdir -p /Users/Shared/factory/jobs/setup; RUN=(docker/run.sh /Users/Shared/factory/jobs/setup) ;;
  user)   RUN=(sudo -n -u factory-agent /usr/local/libexec/factory-run /Users/Shared/factory/jobs) ;;
  *)      echo "FACTORY_JAIL must be docker or user"; exit 2 ;;
esac
LIMIT=${LIMIT:-90}
ready=$(bun -e 'import { READY } from "./src/agents.ts"; console.log(READY.join(" "))')

# How to ask each agent one question without a terminal. Add a line when onboarding a new agent.
ask() {
  case $1 in
    claude) echo 'claude -p "reply with just: ok"' ;;
    agy)    echo 'agy -p "reply with just: ok" --print-timeout 60s' ;;
    codex)  echo 'codex exec "reply with just: ok"' ;;
    omp)    echo 'omp -p "reply with just: ok"' ;;
    *)      return 1 ;;
  esac
}

pass=0 fail=0
for a in $ready; do
  cmd=$(ask "$a") || { echo "FAIL: $a has no line in ask() in setup/check-agents.sh"; fail=$((fail + 1)); continue; }
  # perl alarm: macOS has no timeout command. stdin is closed so nothing can wait for typing.
  start=$SECONDS
  out=$(perl -e 'alarm shift; exec @ARGV' "$LIMIT" "${RUN[@]}" sh -c "$cmd" </dev/null 2>&1); code=$?
  if [ $((SECONDS - start)) -ge "$LIMIT" ]; then echo "FAIL: $a hung for ${LIMIT}s (a sign-in or keychain box?)"; fail=$((fail + 1))
  elif [ $code -ne 0 ]; then echo "FAIL: $a exited $code: $(echo "$out" | tail -1)"; fail=$((fail + 1))
  elif echo "$out" | grep -qi ok; then echo "ok:   $a answers in the ${FACTORY_JAIL:-docker} jail"; pass=$((pass + 1))
  else echo "FAIL: $a answered something else: $(echo "$out" | tail -1)"; fail=$((fail + 1)); fi
done
echo; echo "$pass passed, $fail failed"
[ $fail -eq 0 ]
