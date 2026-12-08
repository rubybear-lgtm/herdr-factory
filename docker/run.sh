#!/bin/bash
# Runs one command in the agent box, in a job folder. The factory's Docker jail calls this.
# usage: docker/run.sh <folder under the jobs folder> <command...>
set -euo pipefail
JOBS=${FACTORY_JOBS:-/Users/Shared/factory/jobs}
DOCKER=${DOCKER:-docker}
IMAGE=${FACTORY_IMAGE:-herdr-factory-agent}
[ $# -ge 2 ] || { echo "usage: run.sh <folder> <command...>" >&2; exit 2; }
dir=$(cd -- "$1" 2>/dev/null && pwd -P) || { echo "run.sh: no such folder" >&2; exit 2; }
JOBS=$(cd -- "$JOBS" 2>/dev/null && pwd -P) || { echo "run.sh: no jobs folder" >&2; exit 2; }
case "$dir" in "$JOBS"/?*) ;; *) echo "run.sh: $dir is not inside a job folder" >&2; exit 2;; esac
rest=${dir#"$JOBS"/}
job="$JOBS/${rest%%/*}"
shift
tty=(); [ -t 0 ] && [ -t 1 ] && tty=(-t)
exec "$DOCKER" run --rm -i ${tty[@]+"${tty[@]}"} \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 2048 \
  -v factory-agent-home:/home/agent \
  -v "$job:$job" -w "$dir" \
  -e TERM="${TERM:-xterm-256color}" \
  "$IMAGE" "$@"
