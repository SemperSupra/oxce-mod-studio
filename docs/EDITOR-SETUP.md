# Editing OXCE mods

## Browser editor

Open the repository with GitHub's `.` shortcut. Accept the workspace recommendations for OpenXcom Ruleset Tools and Red Hat YAML in the Extensions view. GitHub's browser editor controls extension installation and may prompt for it. It cannot silently install a repository's VSIX.

## Codespaces

Open the repository in a Codespace to use the included development container. Its VS Code configuration requests Ruleset Tools and YAML. On attachment, `.devcontainer/install-oxce-studio.sh` downloads and verifies the pinned experimental OXCE Mod Studio VSIX, then installs it using the VS Code CLI. The script runs on each attachment and reports an error if installation cannot be verified. Codespaces usage can count against your account allowance.

The Studio build is experimental, version 0.0.1, from public source commit `3a3d46262e8e01e41ceea5f096fc5fff3f5323d2`. Its SHA-256 is `2b4e0c2b285e37ab05bd09f3b905678da7c8826987a46785d133d759f78bd4ca`. See the [release](https://github.com/SemperSupra/oxce-mod-studio/releases/tag/studio-exp-current). A changed or unavailable asset fails closed. Update the URL and digest together after qualifying a new build.

Use **OXCE Mod Studio: Open Weapon Inspector** with a ruleset open. The editor works on ordinary mod files in the repository. Review and commit changes using VS Code source control. The experimental editor's supported features and the game preview have separate qualification scopes.

## Desktop VS Code

Install the upstream recommendations and install the [experimental VSIX](https://github.com/SemperSupra/oxce-mod-studio/releases/tag/studio-exp-current) with **Extensions: Install from VSIX** after verifying its checksum. Desktop support depends on the extension host available in your VS Code version.
