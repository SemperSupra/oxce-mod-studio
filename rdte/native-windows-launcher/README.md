# Signal Frontier native Windows candidate

This package contains the pinned stock OXCE 8.6.5 engine, the separately built
ModLab engine, and the same generated Signal Frontier game package for both.
**Signal Frontier is currently a strategic preview. Its first mission remains
unavailable.** The package does not claim complete campaign, combat or fun
acceptance, and does not include original retail game assets.

## Install and open

Run `oxce-signal-frontier-setup-x64.exe` to install for your Windows account.
It requests no administrator privileges. Open **Signal Frontier** or **ModLab**
from the Start menu, or use the desktop shortcut. The alternative portable ZIP
contains `Launcher.exe`, `Play.cmd` and `Inspect.cmd`; extract the whole folder
before opening one of those entry points.

Windows 11 x64 is the intended target. The launcher uses the .NET Framework 4.8
included with Windows 11. The package supplies the application-local Microsoft
Visual C++ runtime DLLs used by its native engines. This is an unsigned candidate;
signing, recipient-machine GUI/audio checks, and full gameplay acceptance are
separate release gates. Build-runner success does not prove those target checks.

## Saves and diagnostics

Choose a **shared save set** in the launcher. Each engine starts with a fresh
runtime directory and its own configuration. Create a new game or load a native
save through the engine. Close the game normally before switching engines.
The launcher copies native `.sav` and `.asav` bytes into an immutable version and
atomically changes the save set's current version. Previous versions remain.
Only one process can write to a selected save set at a time.

User files live outside the installation and source directories, under
`%LOCALAPPDATA%\SemperSupra\OXCE`:

- `saves\signal-frontier\<save-set>\versions`: native save snapshots and hashes.
- `settings\<engine>\<save-set>`: per-engine configuration.
- `runs\<engine>\<run-id>`: isolated data/user/config, raw logs, and ModLab traces.
- `imports`: temporary save-import staging.

Import accepts an existing native save without editing its contents. Import does
not assert save compatibility; the actual engine loader determines that.
If the engine fails, its runtime files remain under `runs`; the previous current
save version remains selected. **Diagnostics** and **Save history** open these
folders. Uninstall removes only known installed files and shortcuts and preserves
all user state. Run profiles are retained for recovery and can use disk space;
there is no automatic deletion policy in this candidate.

The headless **Validate rulesets** action invokes the real ModLab loader. It
requires the native success marker and a contiguous correlated observer trace.
That code path does not open an audio device and can log audio-device errors;
those raw errors are retained and counted, and validation is not audio acceptance.

## Source and reproducibility

`inputs.lock.json` fixes the successful engine artifacts, their original
executables, the generated game archive, and all 49 public raw project source
blobs. No engine or game code is changed by this packaging recipe.
The generated stage is copied exactly, including its generated display rules;
raw source rules are not substituted for generated runtime files.
The first-mission/source gate stays `BLOCKED` in the package and launch receipts.

`project-source` is a verified source snapshot with `modstudio.project.json` at
its root. It is not a live Git checkout. Editing that snapshot does not silently
change this fixed runtime package. Use the canonical project checkout and the
Studio build pipeline for edited-game execution; that integration is delivered
separately. The package is a concrete native engine/ModLab launcher, not a claim
that the whole Studio/browser suite is complete.

Each engine retains its exact corresponding-source archive, upstream license,
resource layers, dependency header notices and source provenance. The launcher
source/build recipe, raw authored game source, exact generated game archive,
game pipeline receipt and package file hashes are included. The launcher and
engine are GPL-3.0-or-later; bundled libraries and Microsoft runtime files retain
their own terms. Pinned upstream dependency binaries are unchanged; their full
rebuild/source-to-binary closure has not been established by this experiment.
Do not treat that limitation as a completed release-compliance qualification.

On a Windows build machine with Python, Visual Studio 2022, .NET Framework and
NSIS, download the fixed named artifacts under an input directory, then run:

```powershell
python package_windows.py --inputs C:\oxce-inputs --work C:\oxce-package
python probe_windows.py --work C:\oxce-package --baseline C:\native-proof\strategic-new-game.asav
```

The probe installs the actual NSIS package, captures the actual launcher, runs
the installed ModLab loader, imports a hash-verified native baseline save, and
drives actual Windows scan-code/pointer input through stock, ModLab, and a
reopened stock session. It creates named saves with the normal pause/save menu,
reloads them through the native load list, and checks native clock rollback plus
the complete base/funds state. It captures the pause, save/load, seven settings
panes, both OXC/OXCE lists, and the cancelled defaults confirmation. Audio volume
changes must reach the native `options.cfg`; the reopened stock session must
retain its own volume after ModLab saved a different value. Four immutable save
versions, per-save exclusion and uninstall preservation are checked. The CI
probe explicitly uses SDL's dummy audio driver for graphical runs; these checks
are not a recording or listening test.

Pointer coordinates come from the pinned stock `PauseState`, `ListGamesState`,
`ListSaveState`, `OptionsBaseState`, `Options*State`, and `Slider` sources. The
probe requires the actual 960×600 SDL client before applying the 3× mapping
from stock 320×200 coordinates. A native screenshot or source contract alone
does not establish that a menu action succeeded; save bytes, native time,
configuration values and strict engine-log checks provide the action oracles.
The probe counts both native `[WARN]` and `[WARNING]` spellings. It permits at
most one exact `Couldn't get display resolutions` warning per session that
opens Video settings: the pinned SDL1 path hides preset arrows when it has no
enumerated fullscreen list, while the actual manual dimensions remain visible.
This warning is retained and counted separately; logs containing it are not
called clean. All other warning/error/fatal lines fail this GUI qualification.
Recipient display-mode and physical audio acceptance remain outstanding.

Primary platform references:

- https://learn.microsoft.com/en-us/dotnet/framework/install/on-windows-and-server
- https://learn.microsoft.com/en-us/cpp/windows/choosing-a-deployment-method
- https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution
- https://nsis.sourceforge.io/Docs/Chapter4.html
