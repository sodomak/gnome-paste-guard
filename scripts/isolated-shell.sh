#!/bin/sh
# Start a private headless GNOME Shell and try to load this extension there.
# The caller's HOME, dconf, and enabled-extensions key are not used.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p \
    "$work/home" \
    "$work/config" \
    "$work/data" \
    "$work/cache" \
    "$work/runtime"
chmod 700 "$work/runtime" "$work/home" "$work/config"

uuid=paste-guard@sodomak.github.io
dest="$work/data/gnome-shell/extensions/$uuid"
mkdir -p "$dest"
"$root/scripts/pack.sh" "$work/pack"
unzip -q "$work/pack/$uuid.shell-extension.zip" -d "$dest"

cat > "$work/session.sh" <<'EOF'
set -eu
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['paste-guard@sodomak.github.io']"
gnome-shell --headless --wayland > "$ISOLATED_LOG" 2>&1 &
shell_pid=$!
i=0
while [ "$i" -lt 20 ]; do
    if gnome-extensions list >/dev/null 2>&1; then
        break
    fi
    if ! kill -0 "$shell_pid" 2>/dev/null; then
        break
    fi
    i=$((i + 1))
    sleep 1
done
info=$(gnome-extensions info paste-guard@sodomak.github.io 2>&1 || true)
enabled=$(gnome-extensions list --enabled 2>&1 || true)
printf '%s\n' "$info" > "$ISOLATED_INFO"
printf '%s\n' "$enabled" > "$ISOLATED_ENABLED"
kill "$shell_pid" 2>/dev/null || true
wait "$shell_pid" 2>/dev/null || true
EOF

env -i \
    PATH="/usr/bin:/bin" \
    HOME="$work/home" \
    USER="paste-guard" \
    LANG="C.UTF-8" \
    XDG_CONFIG_HOME="$work/config" \
    XDG_DATA_HOME="$work/data" \
    XDG_CACHE_HOME="$work/cache" \
    XDG_RUNTIME_DIR="$work/runtime" \
    ISOLATED_LOG="$work/shell.log" \
    ISOLATED_INFO="$work/info.txt" \
    ISOLATED_ENABLED="$work/enabled.txt" \
    dbus-run-session -- /bin/sh "$work/session.sh"

echo "----- info -----"
cat "$work/info.txt" || true
echo "----- enabled -----"
cat "$work/enabled.txt" || true
echo "----- shell log -----"
cat "$work/shell.log" || true
