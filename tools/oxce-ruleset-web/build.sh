#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R "$root/tools/oxce-ruleset-web/dist" "$tmp/"
cp "$root/tools/oxce-ruleset-web/"{package.json,LICENSE,README.md} "$tmp/"
mkdir "$tmp/schemas"
cp -R "$root/.vscode/oxce-schemas/oxc" "$root/.vscode/oxce-schemas/oxce" "$tmp/schemas/"
cd "$tmp"
npx --yes @vscode/vsce@3.9.2 package --no-dependencies --allow-missing-repository --skip-license --out "${1:?pass an absolute output VSIX path}"
