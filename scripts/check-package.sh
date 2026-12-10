#!/bin/sh
# Build the installable zip and verify its versioned runtime layout.
set -eu
cd "$(dirname "$0")/.."

out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
scripts/pack.sh "$out"
zip="$out/paste-guard@sodomak.github.io.shell-extension.zip"
unzip -t "$zip" >/dev/null

python - "$zip" <<'PY'
import json
import re
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as archive:
    metadata = json.loads(archive.read('metadata.json'))
    version = metadata.get('runtime-version', '')
    if not re.fullmatch(r'[a-f0-9]{16}', version):
        raise SystemExit('package has no valid runtime-version')
    names = set(archive.namelist())
    required = {
        f'runtime/{version}/shell/controller.js',
        f'runtime/{version}/shell/keyReplay.js',
        f'runtime/{version}/shared/accelerator.js',
        f'runtime/{version}/src/scanner.js',
    }
    missing = sorted(required - names)
    if missing:
        raise SystemExit(f'package is missing runtime files: {missing}')
PY

echo "package layout checks passed"
