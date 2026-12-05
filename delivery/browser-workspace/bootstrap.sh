#!/usr/bin/env bash
set -euo pipefail
: "${OXCE_WORKSPACE_ROOT:?persistent workspace root is required}"
oxce-workspace init
if [ ! -e "$OXCE_WORKSPACE_ROOT/project" ]; then
  oxce-workspace import /opt/oxce/seed/signal-frontier-source.zip
fi
mkdir -p "$OXCE_WORKSPACE_ROOT/project/.vscode"
if [ ! -e "$OXCE_WORKSPACE_ROOT/project/.vscode/tasks.json" ]; then
  cp /opt/oxce/workspace-tool/tasks.json "$OXCE_WORKSPACE_ROOT/project/.vscode/tasks.json"
fi
if [ ! -e "$OXCE_WORKSPACE_ROOT/project/.vscode/settings.json" ]; then
  printf '%s\n' '{"files.associations":{"*.rul":"yaml"}}' > "$OXCE_WORKSPACE_ROOT/project/.vscode/settings.json"
fi
if command -v code >/dev/null 2>&1; then
  code --install-extension /opt/oxce/editor/oxce-mod-studio-0.0.1.vsix --force
else
  printf '%s\n' 'VS Code command is unavailable: install the bundled VSIX from /opt/oxce/editor before using the inspector.' >&2
  exit 1
fi
if [ "$(cat /opt/oxce/seed/source-pipeline-exit.txt)" != 0 ]; then
  printf '%s\n' 'This bundled game is a diagnostic candidate. The tactical source gate is still blocked; it is not a complete playable release.' >&2
fi
printf 'Editable game and saves: %s/project\n' "$OXCE_WORKSPACE_ROOT"
printf '%s\n' 'Open the private forwarded desktop and choose Play OXCE. Use VS Code tasks for Play, Check and Export.'
