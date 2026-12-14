#!/usr/bin/env bash
# Run from the repository root after packaging. Only the temporary extraction
# is loaded into disposable Playwright profiles. Do not rebuild between steps.
set -euo pipefail
version="$(node -p "require('./package.json').version")"
dir="${WINNOW_RELEASE:-release}"
archive="winnow-${version}.zip"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/winnow-archive.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
verify() {
  (cd "$dir" && shasum -a 256 "$archive") > "$tmp/actual"
  cmp "$tmp/actual" "$dir/$archive.sha256"
}
verify
cp "$tmp/actual" "$tmp/tested"
unzip -q "$dir/$archive" -d "$tmp/extension"
cmp "$dir/INSTALL.txt" "$tmp/extension/INSTALL.txt"
cmp LICENSE "$tmp/extension/LICENSE"
export WINNOW_DIST="$tmp/extension"
./node_modules/.bin/playwright test "$@"
verify
cmp "$tmp/tested" "$tmp/actual"
# A matching archive alone can't detect a test overwriting the unpacked
# extension. Compare every file, including added or missing assets.
unzip -q "$dir/$archive" -d "$tmp/reference"
diff -rq "$tmp/reference" "$WINNOW_DIST"
