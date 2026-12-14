#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
node test.js
python3 build.py
for f in build/legacy/{extension,prefs}.js; do node --check "$f"; done
for f in build/modern/{extension,prefs}.js; do node --input-type=module --check < "$f"; done
for f in install.sh bootstrap-github.sh check.sh package.sh; do bash -n "$f"; done
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
for path in sorted(Path('dist').glob('*.zip')):
    with ZipFile(path) as z:
        assert z.testzip() is None
        assert {'metadata.json','extension.js','prefs.js','stylesheet.css','schemas/gschemas.compiled'} <= set(z.namelist())
        print(f'{path}: OK')
PY
