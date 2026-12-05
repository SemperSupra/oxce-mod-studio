#!/usr/bin/env bash
set -euo pipefail
: "${OXCE_WORKSPACE_ROOT:?persistent workspace root is required}"
oxce-workspace init
if [ ! -e "$OXCE_WORKSPACE_ROOT/project" ]; then
  oxce-workspace import /opt/oxce/seed/signal-frontier-source.zip
fi
# Codespaces initially opens the repository root. Make the same tasks available
# there and in the editable project, preserving any existing user configuration.
for folder in "$(dirname "$OXCE_WORKSPACE_ROOT")" "$OXCE_WORKSPACE_ROOT/project"; do
  mkdir -p "$folder/.vscode"
  if [ ! -e "$folder/.vscode/tasks.json" ]; then
    cp /opt/oxce/workspace-tool/tasks.json "$folder/.vscode/tasks.json"
  fi
  if [ ! -e "$folder/.vscode/settings.json" ]; then
    printf '%s\n' '{"files.associations":{"*.rul":"yaml"}}' > "$folder/.vscode/settings.json"
  fi
done
if command -v code >/dev/null 2>&1; then
  sha256sum -c /opt/oxce/editor/package.sha256
  if ! code --install-extension /opt/oxce/editor/oxce-mod-studio-0.0.1.vsix --force > "$OXCE_WORKSPACE_ROOT/logs/editor-install.log" 2>&1; then
    cat "$OXCE_WORKSPACE_ROOT/logs/editor-install.log" >&2
    exit 1
  fi
  code --list-extensions --show-versions > "$OXCE_WORKSPACE_ROOT/logs/editor-installed-versions.txt"
  grep -Fx 'sempersupra.oxce-mod-studio@0.0.1' "$OXCE_WORKSPACE_ROOT/logs/editor-installed-versions.txt"
  python3 - "$OXCE_WORKSPACE_ROOT/logs/editor-install.json" <<'PY'
import hashlib,json,sys,zipfile
package='/opt/oxce/editor/oxce-mod-studio-0.0.1.vsix'
with zipfile.ZipFile(package) as z:
    manifest=json.loads(z.read('extension/package.json'))
    bundle=hashlib.sha256(z.read('extension/dist/extension.js')).hexdigest()
receipt={'package_sha256':hashlib.sha256(open(package,'rb').read()).hexdigest(),'bundle_sha256':bundle,'manifest':manifest,'cli_install_observed':True,'browser_host_load':'NOT_OBSERVED_BY_BOOTSTRAP'}
with open(sys.argv[1],'w') as f:json.dump(receipt,f,indent=2)
PY
else
  printf '%s\n' 'VS Code command is unavailable: install the bundled VSIX from /opt/oxce/editor before using the inspector.' >&2
  exit 1
fi
if [ "$(cat /opt/oxce/seed/source-pipeline-exit.txt)" != 0 ]; then
  printf '%s\n' 'This bundled game is a diagnostic candidate. The tactical source gate is still blocked; it is not a complete playable release.' >&2
fi
printf 'Editable game and saves: %s/project\n' "$OXCE_WORKSPACE_ROOT"
printf 'Engine diagnostics: %s/project/user/openxcom.log\nLaunch diagnostics: %s/logs/\n' "$OXCE_WORKSPACE_ROOT" "$OXCE_WORKSPACE_ROOT"
printf '%s\n' 'Open the private forwarded desktop and choose Play OXCE. Use VS Code tasks for Play, Check and Export.'
