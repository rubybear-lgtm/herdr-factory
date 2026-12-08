#!/bin/bash
# Sets up the factory-agent user. Run once: sudo bash setup/install.sh
set -euo pipefail
cd /  # later steps run as factory-agent, which cannot read the caller's home

AGENT=factory-agent
OWNER=${SUDO_USER:?run this with sudo}
OWNER_HOME=$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{print $2}')
JOBS=/Users/Shared/factory/jobs
LIB=/usr/local/lib/factory-agent
RUN=/usr/local/libexec/factory-run
RULE=/etc/sudoers.d/factory-agent
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }

say() { printf '\n== %s\n' "$1"; }

say "Close $OWNER_HOME to other users"
chmod 700 "$OWNER_HOME"

say "Create the hidden user $AGENT"
if ! id "$AGENT" >/dev/null 2>&1; then
  # Nobody logs in with this password. It only exists because macOS needs one.
  sysadminctl -addUser "$AGENT" -fullName "Factory Agent" -password "$(openssl rand -base64 30)" -home "/Users/$AGENT" -shell /bin/zsh
  createhomedir -c -u "$AGENT" >/dev/null
fi
dscl . -create "/Users/$AGENT" IsHidden 1
chmod 700 "/Users/$AGENT"

say "Shared jobs folder: only $OWNER and $AGENT can use it"
mkdir -p "$JOBS"
chown root:wheel /Users/Shared/factory
chmod 755 /Users/Shared/factory
chown "$OWNER":staff "$JOBS"
chmod 700 "$JOBS"
chmod -N "$JOBS"
FULL=list,add_file,search,add_subdirectory,delete_child,readattr,writeattr,readextattr,writeextattr,readsecurity,read,write,append,execute,delete,file_inherit,directory_inherit
chmod +a "user:$OWNER allow $FULL" "$JOBS"
chmod +a "user:$AGENT allow $FULL" "$JOBS"

say "Copy the agent tools where $AGENT can run them"
mkdir -p "$LIB/bin"
cp "$(readlink -f "$OWNER_HOME/.local/bin/claude")" "$LIB/bin/claude"
cp "$OWNER_HOME/.local/bin/agy" "$LIB/bin/agy"
cp "$OWNER_HOME/.local/bin/omp" "$LIB/bin/omp"
cp "$OWNER_HOME/.bun/bin/bun" "$LIB/bin/bun"
ln -sf bun "$LIB/bin/bunx"
rsync -a --delete --exclude .git --exclude node_modules "$OWNER_HOME/Documents/dev/artfct-pstack/" "$LIB/pstack/"
chown -R root:wheel "$LIB"
chmod -R go-w "$LIB"
chmod 755 "$LIB/bin/"*

say "The launcher"
mkdir -p "$(dirname "$RUN")"
cat > "$RUN" <<'RUNNER'
#!/bin/zsh -f
# Runs one command as factory-agent inside a jobs folder. Started by the factory through sudo.
set -eu
JOBS=/Users/Shared/factory/jobs
[ $# -ge 2 ] || { print -u2 "usage: factory-run <folder> <command...>"; exit 2; }
dir=$(cd -- "$1" 2>/dev/null && pwd -P) || { print -u2 "factory-run: no such folder"; exit 2; }
case "$dir/" in "$JOBS"/*) ;; *) print -u2 "factory-run: $dir is not a jobs folder"; exit 2;; esac
shift
cd -- "$dir"
umask 007
export HOME=/Users/factory-agent USER=factory-agent LOGNAME=factory-agent SHELL=/bin/zsh
export PATH=/usr/local/lib/factory-agent/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin
export TERM=${TERM:-xterm-256color}
# factory-agent's own keychain. A reboot locks it, so unlock it every run.
KC=$HOME/Library/Keychains/factory.keychain-db
[ -r "$HOME/.keychain-pass" ] && [ -e "$KC" ] && security unlock-keychain -p "$(<$HOME/.keychain-pass)" "$KC" 2>/dev/null || true
[ -r "$HOME/.factory-env" ] && source "$HOME/.factory-env"
exec "$@"
RUNNER
chown root:wheel "$RUN"
chmod 755 "$RUN"

say "Let $OWNER start that launcher, and nothing else, as $AGENT"
TMP=$(mktemp)
printf '%s ALL=(%s) NOPASSWD: %s\n' "$OWNER" "$AGENT" "$RUN" > "$TMP"
visudo -cf "$TMP" >/dev/null
install -m 440 -o root -g wheel "$TMP" "$RULE"
rm -f "$TMP"

say "Git name for $AGENT"
sudo -u "$AGENT" -H git config --global user.name "Factory Agent"
sudo -u "$AGENT" -H git config --global user.email "factory-agent@localhost"
sudo -u "$AGENT" -H git config --global init.defaultBranch main

say "Done. Next: sign in the AI tools as $AGENT."
