#!/bin/bash
# Removes the factory-agent user and everything install.sh added. Run: sudo bash setup/uninstall.sh
# It leaves your home folder closed to other users.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
rm -f /etc/sudoers.d/factory-agent /usr/local/libexec/factory-run
rm -rf /usr/local/lib/factory-agent /Users/Shared/factory
id factory-agent >/dev/null 2>&1 && sysadminctl -deleteUser factory-agent
echo "Removed."
