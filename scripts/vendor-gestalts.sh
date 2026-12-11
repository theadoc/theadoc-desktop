#!/usr/bin/env bash
# Copies theadoc-core's shared record formats into vendor/thia-gestalts and
# pins them. Never edit vendor/thia-gestalts by hand; rerun this instead.
#   scripts/vendor-gestalts.sh [commit]   (default: core's HEAD)
# The same script lives in theadoc and theadoc-desktop.
set -euo pipefail
app=$(cd "$(dirname "$0")/.." && pwd)
core=$(cd "$app/../theadoc-core" && pwd)
commit=$(git -C "$core" rev-parse --verify "${1:-HEAD}^{commit}")
out="$app/vendor/thia-gestalts"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

git -C "$core" archive "$commit" gestalts common examples scripts/validate_examples.py doc/core.md doc/folder.md \
  | tar -x -C "$tmp"
rm -rf "$out"
mkdir -p "$out"
# Keep core's layout, so its scripts/validate_examples.py runs here as is.
mv "$tmp"/* "$out/"

# The tree's digest: sha256 over each file's path and sha256, in path order.
digest=$(cd "$out" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
cat > "$app/vendor/thia-gestalts.pin.json" <<EOF
{
  "source": "../theadoc-core",
  "treeSha256": "$digest",
  "baseCommit": "$commit"
}
EOF
echo "Vendored theadoc-core $commit ($digest)"
