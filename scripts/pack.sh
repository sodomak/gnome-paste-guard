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
