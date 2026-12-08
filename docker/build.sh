#!/bin/bash
# Builds the agent box. Re-run it to update the agent tools or pstack.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf pstack && rsync -a --exclude .git ~/Documents/dev/artfct-pstack/ pstack/
docker build -t herdr-factory-agent .
rm -rf pstack
