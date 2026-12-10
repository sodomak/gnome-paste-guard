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

# Prove that the loaded root module can select a newly installed runtime path
# after disable/enable, without restarting Shell.
gnome-extensions disable paste-guard@sodomak.github.io
metadata="$XDG_DATA_HOME/gnome-shell/extensions/paste-guard@sodomak.github.io/metadata.json"
old_version=$(python - "$metadata" <<'PY'
import json
import sys
with open(sys.argv[1], encoding='utf-8') as stream:
    print(json.load(stream)['runtime-version'])
PY
)
new_version=0000000000000001
runtime="$XDG_DATA_HOME/gnome-shell/extensions/paste-guard@sodomak.github.io/runtime"
cp -a "$runtime/$old_version" "$runtime/$new_version"
rm -r "$runtime/$old_version"
python - "$metadata" "$new_version" <<'PY'
import json
import sys
path, version = sys.argv[1:]
with open(path, encoding='utf-8') as stream:
    metadata = json.load(stream)
metadata['runtime-version'] = version
with open(path, 'w', encoding='utf-8') as stream:
    json.dump(metadata, stream)
PY
gnome-extensions enable paste-guard@sodomak.github.io
sleep 1
gnome-extensions info paste-guard@sodomak.github.io > "$ISOLATED_RELOADED" 2>&1 || true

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
    ISOLATED_RELOADED="$work/reloaded.txt" \
    dbus-run-session -- /bin/sh "$work/session.sh"

echo "----- info -----"
cat "$work/info.txt" || true
echo "----- enabled -----"
cat "$work/enabled.txt" || true
echo "----- reloaded -----"
cat "$work/reloaded.txt" || true
echo "----- shell log -----"
cat "$work/shell.log" || true

rg -q 'Enabled: Yes' "$work/reloaded.txt"
rg -q 'State: ACTIVE' "$work/reloaded.txt"
if rg -q 'Paste Guard could not load its runtime' "$work/shell.log"; then
    echo "versioned runtime reload failed" >&2
    exit 1
fi
