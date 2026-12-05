#!/usr/bin/env bash
set -euo pipefail
game_ref=ea718c749a742d3ea93ad77c0f04724263bf3593
studio_ref=e3c817d08a15524c43c923a0387ddd51f78de9b9
mkdir -p /opt/oxce/game-source /opt/oxce/editor-source /opt/oxce/editor
curl --fail --location --proto '=https' --tlsv1.2 -o /tmp/game-source.tar.gz "https://github.com/SemperSupra/oxce-mod-studio/archive/$game_ref.tar.gz"
tar -xzf /tmp/game-source.tar.gz --strip-components=4 -C /opt/oxce/game-source "oxce-mod-studio-$game_ref/rdte/portfolio-snapshot/signal-frontier"
cd /opt/oxce/game-source
export GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOWORK=off GOENV=off GOFLAGS=''
set +e
python3 scripts/qualify-signal-frontier-source.py --out /opt/oxce/seed > /opt/oxce/game-source-build.log 2>&1
rc=$?
set -e
if [ "$rc" != 0 ] && [ "$rc" != 3 ]; then
  cat /opt/oxce/game-source-build.log >&2
  exit "$rc"
fi
test -s /opt/oxce/seed/signal-frontier-source.zip
printf '%s\n' "$rc" > /opt/oxce/seed/source-pipeline-exit.txt
printf '%s\n' "$game_ref" > /opt/oxce/seed/public-game-source.txt
sha256sum /opt/oxce/seed/signal-frontier-source.zip > /opt/oxce/seed/package.sha256
curl --fail --location --proto '=https' --tlsv1.2 -o /tmp/studio-source.tar.gz "https://github.com/SemperSupra/oxce-mod-studio/archive/$studio_ref.tar.gz"
tar -xzf /tmp/studio-source.tar.gz --strip-components=3 -C /opt/oxce/editor-source "oxce-mod-studio-$studio_ref/rdte/studio-package"
cd /opt/oxce/editor-source
npm ci --ignore-scripts --no-audit --no-fund
npm run package:vsix
install -m 644 dist/oxce-mod-studio-0.0.1.vsix /opt/oxce/editor/
printf '%s\n' "$studio_ref" > /opt/oxce/editor/public-studio-source.txt
sha256sum /opt/oxce/editor/oxce-mod-studio-0.0.1.vsix > /opt/oxce/editor/package.sha256
rm -rf /opt/oxce/editor-source/node_modules /tmp/studio-source.tar.gz /tmp/game-source.tar.gz
