#!/bin/sh
# Build an installable development snapshot.
# gnome-extensions pack stores --extra-source files by basename, which would
# break the shared/, shell/, and src/ imports, so this script assembles the zip.
# It does not install or enable the extension.
set -eu
cd "$(dirname "$0")/.."
out=${1:-dist}
uuid=paste-guard@sodomak.github.io
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
dest="$stage/$uuid"
mkdir -p "$dest/schemas"
cp extension.js prefs.js metadata.json stylesheet.css "$dest/"
cp -a shared shell src "$dest/"
runtime_version=$(
    LC_ALL=C sha256sum extension.js shared/*.js shell/*.js src/*.js |
        sha256sum |
        cut -c1-16
)
runtime="$dest/runtime/$runtime_version"
mkdir -p "$runtime"
cp -a shared shell src "$runtime/"
python - "$dest/metadata.json" "$runtime_version" <<'PY'
import json
import sys

path, version = sys.argv[1:]
with open(path, encoding='utf-8') as stream:
    metadata = json.load(stream)
metadata['runtime-version'] = version
with open(path, 'w', encoding='utf-8') as stream:
    json.dump(metadata, stream, indent=2)
    stream.write('\n')
PY
cp schemas/org.gnome.shell.extensions.paste-guard.gschema.xml "$dest/schemas/"
glib-compile-schemas "$dest/schemas"
mkdir -p "$out"
out=$(CDPATH= cd -- "$out" && pwd)
zip="$out/$uuid.shell-extension.zip"
rm -f "$zip"
(
    cd "$dest"
    zip -qr "$zip" .
)
