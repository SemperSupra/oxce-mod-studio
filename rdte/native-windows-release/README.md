# Native Windows x64 stock and ModLab experiment

This recipe builds the existing OXCE 8.6.5 Windows x64 project and packages its
runtime files. The stock variant uses unchanged upstream engine source. ModLab
adds exactly the six public implementation files recorded in `sources.lock.json`.
It does not replace OXCE with another game or engine port.

## Reproduce the build

Install Visual Studio 2022 C++ desktop build tools, the Windows SDK, and Python 3.
From a Developer PowerShell prompt with `msbuild` on PATH:

```powershell
python native_windows.py --variant stock --work C:\oxce-build\stock
python native_windows.py --variant modlab --work C:\oxce-build\modlab
```

The work directory must not already exist. The recipe downloads immutable public
source tarballs and checks the pivotal upstream and all overlay Git blob hashes.
The upstream tarball SHA256 is also pinned. Its `.gitattributes` exports the
Visual Studio project with CRLF endings; its Git identity is checked after
canonical LF normalization while the actual extracted build bytes stay untouched.
It invokes `src/OpenXcom.2010.sln` with `Configuration=Release`, `Platform=x64`,
and the installed default MSVC toolset. It does not modify engine or gameplay code.

The build produces a ZIP, SHA256 file, exact corresponding engine source archive,
source/PE/file manifests and raw build evidence. Upstream DLLs are copied from
`deps/lib/x64` beside `OpenXcom.exe`; the upstream postbuild directory alone does
not place them beside the Release executable. The package includes only the
engine-distributed `common` and `standard` resource layers. Original retail game
resources are not included. Install an authored standalone game package separately.

## Runtime and evidence scope

The workflow checks actual x64 PE files and launches the native executable with
`-version`, setting SDL1's supported `SDL_STDIO_REDIRECT=0` so native output is
captured. Built candidate ZIPs are retained even if a subsequent runtime check
fails; their qualification is reported separately in the evidence artifact.
For ModLab, a fixed existing Signal Frontier stage can additionally run
the real headless ruleset loader in a fresh writable profile; a complete JSONL
trace and the engine's success marker are required independently of exit code.
That stage is an integration probe and is not included in the engine ZIP.

These are build, package, native process-start and (when run) authoritative
loader checks. Windows 11 GUI, mouse/keyboard, audio, play/save/reload, installation,
and cross-target gameplay parity remain separate acceptance checks. The ZIP is
an experimental CI artifact, not a signed installer or a published release.
The original VC project links the Microsoft runtime dynamically. A clean target
machine therefore also needs the compatible Microsoft Visual C++ runtime;
successful execution on the build runner does not prove that prerequisite on
another machine.

## Source and notices

OXCE and the ModLab changes are GPL-3.0-or-later. `LICENSE.txt`, original source
headers, upstream README, bundled library licenses, and SDL-family header notices
are retained. `corresponding-source.tar.gz` contains the exact engine source used
before compilation plus this build recipe. The public source revision and each
overlay blob are recorded in `source-provenance.json`.

The runtime DLLs are the unmodified binaries distributed by the pinned upstream
engine revision, and their exact hashes are recorded. This experiment does not
claim to rebuild those dependency DLLs or establish their full source-to-binary
mapping. Preserve their existing license obligations and resolve any remaining
dependency source/notice closure before turning this artifact into a release.

No private repository history, validation corpus, personal information, credentials,
or original retail assets are needed by or promoted through this recipe.
