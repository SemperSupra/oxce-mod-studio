# Editing OXCE mods

## Browser editor

Open the repository with GitHub's `.` shortcut. Accept the workspace recommendations for OpenXcom Ruleset Tools and Red Hat YAML in the Extensions view. GitHub's browser editor controls extension installation and may prompt for it. It cannot silently install a repository's VSIX.

## Codespaces

Open the repository in a Codespace. On attachment, `.devcontainer/install-oxce-studio.sh` verifies and installs the checked-in Visual Editors and OXCE Ruleset Web packages, the pinned experimental Studio, and the YAML language extension. Reattaching checks the installed versions. Codespaces usage can count against your account allowance.

The Studio build is experimental, version 0.0.1, from public source commit `3a3d46262e8e01e41ceea5f096fc5fff3f5323d2`. Its SHA-256 is `2b4e0c2b285e37ab05bd09f3b905678da7c8826987a46785d133d759f78bd4ca`. See the [release](https://github.com/SemperSupra/oxce-mod-studio/releases/tag/studio-exp-current). A changed or unavailable asset fails closed. Update the URL and digest together after qualifying a new build.

Use **OXCE Mod Studio: Open Weapon Inspector** with a ruleset open. The editor works on ordinary mod files in the repository. Review and commit changes using VS Code source control. The experimental editor's supported features and the game preview have separate qualification scopes.

## Desktop VS Code

Download Visual Editors or OXCE Ruleset Web from the [synchronized alpha releases](https://github.com/SemperSupra/oxce-mod-studio/releases). Open the Command Palette, run **Extensions: Install from VSIX**, and select the downloaded package.

- For art, maps or audio, run **Visual Editors: New Project** or open an existing `*.visual.json` file.
- For rulesets, open a `.rul` file. OXCE Ruleset Web uses the Red Hat YAML extension for its schema support.
- For the experimental weapon inspector, install the [experimental Studio VSIX](https://github.com/SemperSupra/oxce-mod-studio/releases/tag/studio-exp-current) and run **OXCE Mod Studio: Open Weapon Inspector** with a ruleset open.

Use the same install command with a newer VSIX to update. To remove an editor, open its entry in Extensions and choose **Uninstall**.
