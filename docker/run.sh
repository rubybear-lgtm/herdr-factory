#!/bin/bash
# Runs one command in the agent box, in a job folder. The factory's Docker jail calls this.
# usage: docker/run.sh <folder under the jobs folder> <command...>
set -euo pipefail
JOBS=/Users/Shared/factory/jobs
IMAGE=${FACTORY_IMAGE:-herdr-factory-agent}
[ $# -ge 2 ] || { echo "usage: run.sh <folder> <command...>" >&2; exit 2; }
dir=$(cd -- "$1" 2>/dev/null && pwd -P) || { echo "run.sh: no such folder" >&2; exit 2; }
case "$dir/" in "$JOBS"/*) ;; *) echo "run.sh: $dir is not a jobs folder" >&2; exit 2;; esac
shift
tty=(); [ -t 0 ] && [ -t 1 ] && tty=(-t)
exec docker run --rm -i ${tty[@]+"${tty[@]}"} \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 2048 \
  -v factory-agent-home:/home/agent \
  -v "$JOBS:$JOBS" -w "$dir" \
  -e TERM="${TERM:-xterm-256color}" \
  "$IMAGE" "$@"
