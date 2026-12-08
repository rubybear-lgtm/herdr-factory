#!/bin/bash
# Load the agents' logins (export lines only) from the home volume, then run the command.
set -e
[ -r "$HOME/.factory-env" ] && source "$HOME/.factory-env"
umask 007
exec "$@"
