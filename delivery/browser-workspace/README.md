# OXCE browser workspace

This candidate runs the exact stock OXCE source in a Linux desktop streamed to a browser. Selkies transports the desktop and audio over one WebSocket port. VS Code in the same Codespace edits the actual game files. It does not replace the game engine with a browser reimplementation.

## Current qualification

The recipe and workspace tool are a delivery candidate. A Codespace has not been provisioned and the forwarded browser/audio path has not yet been accepted. The qualification workflow records the exact base image digest, compiles stock OXCE, tests preservation and archive boundaries, and exercises the container. A native startup or HTTP response does not qualify gameplay, browser sound, accessibility or fun.

The `.devcontainer` base image is pinned to the exact digest resolved in the first public experiment. That experiment exposed a NodeSource/Debian npm package conflict, corrected by installing the configured NodeSource nodejs package, which supplies npm, without the conflicting distro npm package. The complete container still requires a successful native/browser run before delivery. The build always records the precise upstream engine commit and includes its GPL corresponding source at `/opt/oxce/corresponding-source.tar.gz`. The game package must have its own corresponding source and provenance.

## Open, edit, play and diagnose

1. Open the reviewed public delivery branch in a **personal** GitHub Codespace. Use its included quota with paid overage blocked; an organization account does not supply a free Codespaces allowance. This is a persistent development workspace while the Codespace exists, not permanent public hosting.
2. Keep forwarded port 3000 **Private**. Open it through the Codespaces HTTPS link. The container's HTTP port is for that authenticated TLS proxy; do not expose it directly on the Internet. Ordinary browser interaction starts its audio playback.
3. Initial setup generates and imports the pinned original game and installs the bundled verified Mod Studio VSIX. The current game is explicitly a diagnostic candidate while its tactical source gate is blocked. To import a different complete package into a new workspace, use `oxce-workspace import GAME.zip`. The archive contains `user/mods/signal-frontier/` plus its original `data/SF_ORIGINAL/` resources. Import refuses an existing project, so it cannot overwrite prior edits or saves.
4. Open `.oxce-workspace/project/user/mods/signal-frontier/` in VS Code. Edit ordinary rules, localization and other game files. The bundled Mod Studio VSIX provides **OXCE Mod Studio: Open Weapon Inspector** on a ruleset. The same editable tree is used by the game.
5. Run `oxce-workspace play` or **Play OXCE** in the streamed desktop. Exit normally before restarting to load modified rules. Logs are retained under `.oxce-workspace/logs/`; engine logs and saved games remain in the project's `user/` directory.
6. Run `oxce-workspace check` to distinguish missing game, display and audio connections. A missing requirement produces a nonzero exit, an action to take, and the paths of the engine and launch logs. These checks report environment readiness, not game correctness. Use the actual engine log for content errors. Play, Check and Export tasks are installed both at the initially opened repository root and in the editable project folder.
7. Exit the game and run `oxce-workspace export`. Download the resulting ZIP under `.oxce-workspace/exports/` through VS Code's file explorer. It contains edited game files and saved games and can be imported into a fresh workspace. Export refuses a game launched through this tool while it is still running. Keep the source tree quiescent during export. This game ZIP does **not** contain desktop settings or `.oxce-workspace/config/options.cfg`; download that preferences file separately to preserve customized controls and sound settings. Integrated preferences restore remains a delivery gap.

`OXCE_WORKSPACE_ROOT` selects the persistent working directory. Rebuilding the devcontainer preserves the workspace bind mount, but **deleting the Codespace deletes unexported work**. A Git commit of source and an exported save backup are separate recovery mechanisms. Avoid committing game saves or desktop-session data to public Git.

## Required final browser proof

On the actual authenticated URL: display a real native game frame; perform keyboard and pointer actions; hear and measure decoded browser audio; edit an ordinary rule and observe its intended change after restarting; introduce a recoverable invalid value and find its engine error; save, stop the Codespace, resume and reload; export/import into a separate clean workspace and verify edits and save state. Retain the exact source/image/package identities and screenshots/audio. The game also needs a complete mission and campaign outcome before it is delivered as playable.

The local qualification driver observes Selkies' received video counter, the native X server's pointer and keyboard events, and real samples in Chromium's WebAudio output graph. The audio analyser uses a muted side branch and leaves the original audible connection intact. It records the decoded stream as WebM and requires the known 440 Hz calibration tone at the browser. The official Selkies 2.3.0 source (`17d85ae9b882af28f238d512124eae129dd1697a`) performs Opus decoding in a Worker, so intercepting only a main-thread `AudioDecoder` would not be a valid observation. This automated transport measurement does not substitute for listening to game sound on the final authenticated page.

## Source and runtime boundaries

The stock engine is pinned at `MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d`. No engine gameplay changes are applied. The desktop image is the official LinuxServer Webtop Ubuntu XFCE flavor; inspected source at `linuxserver/docker-webtop@e85a32671ae7637928ba330a1d2c99cadd107c52` inherits Selkies. The exact executable image is the registry digest recorded during qualification, which may have a different image build revision and must be inspected as such.

No commercial UFO/TFTD assets, private repositories, personal information or credentials belong in the public build. The container requires no host Docker socket, privileged host-device mounts, privileged mode, GPU or TURN service. Its terminal is intentionally usable for mod troubleshooting; access must stay behind the authenticated private workspace boundary.

Primary platform references:

- https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace
- https://docs.github.com/en/billing/concepts/product-billing/github-codespaces
- https://docs.linuxserver.io/images/docker-webtop/
- https://docs.linuxserver.io/selkies/user-guide/security/
- https://selkies-project.github.io/selkies/component
