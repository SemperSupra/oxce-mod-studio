# Install and use OXCE Mod Studio

## Windows: use the same extension in desktop VS Code

Use Visual Studio Code and a writable checkout of the game project. Keep the
checkout outside the engine installation directory so that reinstalling or
upgrading the game does not replace your source.

1. In VS Code, open Extensions, choose the **...** menu, then **Install from VSIX**.
   Install `oxce-mod-studio-0.0.1.vsix` and `vscode-yaml-2.0.0-400.vsix`.
2. Open the project folder containing `modstudio.project.json`. To work on a live
   Git repository, use VS Code's **Git: Clone** command and sign in through its
   existing GitHub authentication flow. A downloaded example snapshot has no live
   Git connection until you deliberately establish one.
3. Set `"files.associations": { "*.rul": "yaml" }` in VS Code settings. Enable YAML
   validation. For an offline setup, set `"yaml.schemaStore.enable": false`.
4. Open `user/mods/signal-frontier/Ruleset/10-core.rul`. Press **Ctrl+Shift+P** and
   run **OXCE Mod Studio: Open Weapon Inspector**. Edit a supported field and save
   with **Ctrl+S**.
5. Use **View > Problems** to see YAML syntax errors at their file, line, and
   column. Reopen the inspector after changing the source elsewhere: its evidence
   panel describes the snapshot captured when that inspector opened.

Optional command-line installation, from the folder containing both packages:

```powershell
code --install-extension .\oxce-mod-studio-0.0.1.vsix
code --install-extension .\vscode-yaml-2.0.0-400.vsix
code "C:\path\to\your\SignalFrontier"
```

The inspector preserves surrounding source text and refuses an edit when its
captured source has become stale. YAML syntax diagnostics do not establish engine
validity. **OXCE Mod Studio: Attach OXCE Engine Evidence** attaches the actual
ModLab/OXCE JSONL observations available for review; a matching source/build/run
receipt must establish that an observation belongs to the project being tested.

## Browser: open the project already loaded by the launcher

Choose Studio in the suite launcher. The configured URL is
`/studio/?project=<projectId>`, optionally with
`&file=user%2Fmods%2Fsignal-frontier%2FRuleset%2F10-core.rul`. The two extensions are
bundled, so no VSIX installation is needed in this host.

Studio and the launcher must use the same origin. They share the persistent
browser working copy; saving in Studio changes the source seen by the launcher.
Source edits invalidate the previous runtime build. Build the edited project
through the suite's real generation pipeline before playing that revision.
Raw rules are not copied over a previously generated game package.

The browser host does not currently provide authenticated private Git
clone/fetch/commit/push. The stored project's repository URL and commit identify
its imported baseline; they do not prove a live Git connection. Browser storage
belongs to that browser profile and origin. Retain the canonical Git checkout and
use the suite's explicit export/backup path for work you need to keep.

## Qualified packages

| Package | SHA-256 |
| --- | --- |
| `oxce-mod-studio-0.0.1.vsix` | `864d7be162dcb463c9a02120cdeb6999169b0705f462734124583f8ee370ca0e` |
| `vscode-yaml-2.0.0-400.vsix` | `4bba62ccda962b720dcb0829e85cf4109c94e86653dcd39fd7500c3687ad8c60` |

The exact Studio package passed actual installation and inspector editing,
stale-source refusal, saving, YAML diagnostics, and restoration in VS Code
1.148.0 on Windows Server 2025 and in its browser extension host.
The intended Windows 11 machine is a separate acceptance check. Code OSS host
assembly and runtime evidence are recorded beside the host artifacts.

The native packages and receipts are in the public
[`studio-workspace-browser` qualification artifact](https://github.com/SemperSupra/oxce-mod-studio/actions/runs/47529992693).
The standalone host uses `site.zip` for the main-origin `studio/` tree and
`webview.zip` for the isolated wildcard HTTPS origin. Deployment configuration
is described in [README.md](README.md).

Upstream installation instructions:
[Install a VSIX](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix)
and [clone a repository](https://code.visualstudio.com/docs/sourcecontrol/repos-remotes).
