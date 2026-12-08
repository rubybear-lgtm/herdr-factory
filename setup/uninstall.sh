#!/bin/bash
# Removes the factory-agent user and what install.sh added for it: the sudoers rule, the launcher
# and /usr/local/lib/factory-agent. Run: sudo bash setup/uninstall.sh
# It KEEPS /Users/Shared/factory and /Users/Shared/factory/jobs with their contents, because the
# Docker setup uses them. It removes factory-agent's ACL entries from the jobs folder and below,
# then gives the jobs folder to the person who ran sudo and keeps it chmod 700.
# It leaves your home folder closed to other users. Safe to run twice.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
[ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ] || { echo "run with sudo as your own user (SUDO_USER is not set)"; exit 1; }
JOBS=${FACTORY_JOBS:-/Users/Shared/factory/jobs}
rm -f /etc/sudoers.d/factory-agent /usr/local/libexec/factory-run
rm -rf /usr/local/lib/factory-agent
if [ -d "$JOBS" ]; then
  # Delete the ACL entries by index, one at a time, because the indexes shift after each delete.
  while IFS= read -r -d '' p; do
    while idx=$(ls -lde "$p" | awk '/^ *[0-9]+: (user|group):factory-agent /{sub(":","",$1); print $1; exit}') && [ -n "$idx" ]; do
      chmod -h -a# "$idx" "$p"
    done
  done < <(find "$JOBS" -print0)
  chown -R "$SUDO_USER" "$JOBS"
  chmod 700 "$JOBS"
fi
if id factory-agent >/dev/null 2>&1; then sysadminctl -deleteUser factory-agent; fi
echo "Removed. Kept $JOBS, now owned by $SUDO_USER."
