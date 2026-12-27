#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:-}"
if [ -n "$VERSION" ]; then
  if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Invalid version format: $VERSION (expected X.Y.Z)" >&2
    exit 1
  fi
  python3 -c "
import json, sys
with open('manifest.json', 'r') as f:
    m = json.load(f)
m['version'] = sys.argv[1]
with open('manifest.json', 'w') as f:
    json.dump(m, f, indent=2)
    f.write('\n')
" "$VERSION"
else
  VERSION=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
fi

rm -rf dist
mkdir -p dist

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

FILES=(
  manifest.json
  background.js
  content.js
  popup.html
  popup.js
  upgrade.html
  upgrade.js
  report.html
  report.js
  privacy.html
  qrcode.min.js
  logo-active.png
  logo-disabled.png
)

# 1. Chrome MV3 build
mkdir -p "$TMP_DIR/chrome"
cp "${FILES[@]}" "$TMP_DIR/chrome/"
(cd "$TMP_DIR/chrome" && zip -qr "$OLDPWD/dist/sovereign-dark-chrome-v${VERSION}.zip" .)

# 2. Firefox MV3 build
mkdir -p "$TMP_DIR/firefox"
cp "${FILES[@]}" "$TMP_DIR/firefox/"
python3 -c "
import json, sys
path = sys.argv[1]
with open(path, 'r') as f:
    m = json.load(f)
m['background'] = {'scripts': ['background.js']}
m['browser_specific_settings'] = {
    'gecko': {
        'id': 'sovereign-dark@sovereigndark.xyz',
        'strict_min_version': '142.0',
        'data_collection_permissions': {
            'required': ['none']
        }
    }
}
with open(path, 'w') as f:
    json.dump(m, f, indent=2)
    f.write('\n')
" "$TMP_DIR/firefox/manifest.json"
(cd "$TMP_DIR/firefox" && zip -qr "$OLDPWD/dist/sovereign-dark-firefox-v${VERSION}.zip" .)

echo "Built:"
ls -lh dist/
