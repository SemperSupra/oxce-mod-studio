#!/usr/bin/env bash
set -euo pipefail

# Experimental Studio release and bundled Ruleset Web extension.
url='https://github.com/SemperSupra/oxce-mod-studio/releases/download/studio-exp-current/oxce-mod-studio-experimental-0.0.1-g3a3d4626.vsix'
digest='2b4e0c2b285e37ab05bd09f3b905678da7c8826987a46785d133d759f78bd4ca'
ruleset_digest='f0e23a3af97829fe3079ee64fec687e622af8ebf5300217a016f2cb9f1e02391'

if ! command -v code >/dev/null 2>&1; then
  echo 'OXCE setup requires the VS Code CLI. Open this repository in Codespaces and rerun this script.' >&2
  exit 1
fi

root=$(git rev-parse --show-toplevel)
ruleset="$root/.vscode/extensions/oxce-ruleset-web-0.1.0.vsix"
printf '%s  %s\n' "$ruleset_digest" "$ruleset" | sha256sum --check --status || {
  echo 'OXCE Ruleset Web VSIX digest mismatch. Nothing was installed.' >&2
  exit 1
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl --fail --location --silent --show-error --retry 2 "$url" -o "$tmp/studio.vsix"
printf '%s  %s\n' "$digest" "$tmp/studio.vsix" | sha256sum --check --status || {
  echo 'OXCE Studio VSIX digest mismatch. Nothing was installed.' >&2
  exit 1
}
visual="$root/.vscode/extensions/visual-editors-web-0.1.1.vsix"
visual_digest='6ff67f5210aa9e086d945202452c6c16fbe256e33bb1e1d0f8271f787db62b31'
printf '%s  %s\n' "$visual_digest" "$visual" | sha256sum --check --status || {
  echo 'Visual Editors VSIX digest mismatch. Nothing was installed.' >&2
  exit 1
}

code --install-extension redhat.vscode-yaml --force
code --install-extension "$ruleset" --force
code --install-extension "$tmp/studio.vsix" --force
if ! code --list-extensions --show-versions | grep -Fxi 'sempersupra.visual-editors-web@0.1.1' >/dev/null; then
  code --install-extension "$visual" --force
fi
for expected in 'redhat.vscode-yaml' 'sempersupra.oxce-ruleset-web@0.1.0' 'sempersupra.oxce-mod-studio@0.0.1' 'sempersupra.visual-editors-web@0.1.1'; do
  code --list-extensions --show-versions | grep -iq "^$(printf '%s' "$expected" | sed 's/\./\\./g')\(@.*\)\?$" || {
    echo "VS Code did not report $expected after installation." >&2
    exit 1
  }
done
echo 'OXCE Studio, Ruleset Web and Visual Editors installed.'
