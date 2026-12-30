#!/usr/bin/env python3
"""Build the existing original generators and exercise the full source pipeline.

Exit 0: strict mission-source gate passes (native runtime still unverified).
Exit 3: source archive produced, mission binding/resource gate remains blocked.
Other nonzero: first build, asset, inventory, or packaging failure; inspect logs.
No engine is launched and no existing source/profile/output is modified.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


SOURCE_GO_ENV = {
    "GOPROXY": "off", "GOSUMDB": "off", "GOTOOLCHAIN": "local",
    "GOWORK": "off", "GOENV": "off", "GOFLAGS": "",
}


def build_environment(environ=None):
    """Keep hidden Go flags/workspace settings out of source-byte provenance.

    Explicit command arguments own build options. In particular, an inherited
    -overlay must not substitute unrecorded generator source, and a persisted
    go env file must not restore those flags after GOFLAGS is cleared.
    """
    env = dict(os.environ if environ is None else environ)
    env.update(SOURCE_GO_ENV)
    return env


def sha(data):
    return hashlib.sha256(data).hexdigest()


def production_source_inputs(repo, names, mod_inputs):
    """Bind the current explicitly known local generator dependency set.

    Include shared native-format code after extracting it from sf-media.
    This is not a general Go module dependency scanner: extend the set if
    additional local packages, non-Go build inputs or embedded assets arrive.
    """
    shared = repo / "pkg" / "oxceasset"
    required = {repo / "go.mod", shared / "pck.go", shared / "stock-visual-profiles.json",
                repo / "tools/planet-layout/generate.mjs", repo / "tools/frontier-archive/generate.py",
                repo / "modstudio.project.json"}
    if not all(p.is_file() for p in required):
        raise RuntimeError("missing shared generator source or module declaration")
    inputs = ({p for name in names for p in (repo / "cmd" / name).glob("*.go")}
              | set(shared.glob("*.go")) | required
              | {p for mod_input in mod_inputs for p in mod_input.rglob("*") if p.is_file()}
              | {repo / "scripts" / "qualify-signal-frontier-source.py"})
    for p in inputs:
        if not p.is_file() or p.is_symlink() or p.resolve() != p.absolute():
            raise RuntimeError("noncanonical generator source: " + str(p))
    return sorted(inputs)


PLANET_LAYOUTS = ("rifted-continents", "island-arcs", "crescent-supercontinent")
PLANET_PLACEHOLDER = b"""globe:
  countryColor: 206
  baseColor: 181
  oceanPalette: 12
  polygons:
    - [0, -15, -15, 15, -15, 0, 15]
  textures:
    - id: 0
      terrain: []
"""


def apply_planet_overlay(mod, resources, generated):
    """Replace the exact old globe node in the fresh staged copy only."""
    display = mod / "Ruleset/11-display.rul"
    texture = resources / "GEOGRAPH/TEXTURE.DAT"
    palette = resources / "GEODATA/PALETTES.DAT"
    paths = [display, texture, palette, generated / "12-planet.rul",
             generated / "TEXTURE.DAT", generated / "PALETTES.DAT"]
    if not all(p.is_file() and not p.is_symlink() for p in paths):
        raise RuntimeError("missing or nonregular planet stage input")
    old = display.read_bytes()
    node = (generated / "12-planet.rul").read_bytes()
    new_texture = (generated / "TEXTURE.DAT").read_bytes()
    new_palette = (generated / "PALETTES.DAT").read_bytes()
    old_palette = palette.read_bytes()
    if old.count(PLANET_PLACEHOLDER) != 1 or old.count(b"\nglobe:\n") != 1:
        raise RuntimeError("unexpected existing globe; refuse silent overwrite")
    if node.count(b"\nglobe:\n") != 1 or node.count(b"    - [") < 1000 or not node.endswith(b"\n"):
        raise RuntimeError("invalid generated planet node")
    if len(new_texture) != 18 * 32 * 32 or len(new_palette) != 3870 or len(old_palette) != 3870:
        raise RuntimeError("invalid generated planet media dimensions")
    if new_palette[:192*3] != old_palette[:192*3] or new_palette[224*3:] != old_palette[224*3:]:
        raise RuntimeError("planet palette changed non-ocean indices")
    if any(v > 63 for v in new_palette[192*3:224*3]):
        raise RuntimeError("invalid RGB6 ocean ramp")
    display.write_bytes(old.replace(PLANET_PLACEHOLDER, node + b"\n", 1))
    texture.write_bytes(new_texture)
    palette.write_bytes(new_palette)
    return {p.name: sha(p.read_bytes()) for p in (display, texture, palette)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="new output directory outside the repository")
    parser.add_argument("--go", default="go", help="Go compiler executable, version 1.22 or later")
    parser.add_argument("--node", default="node", help="Node.js 18+ authoring executable")
    parser.add_argument("--planet-layout", choices=PLANET_LAYOUTS, default="rifted-continents")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    out = args.out.absolute()
    if os.path.lexists(out):
        parser.error("output must not already exist")
    if out.resolve().is_relative_to(repo):
        parser.error("output must be outside the source repository")
    env = build_environment()
    check = subprocess.run([args.go, "version"], env=env, capture_output=True, text=True)
    if check.returncode or not check.stdout.startswith("go version go"):
        parser.error("--go must identify the Go compiler; the selected executable failed its version check")
    env.update(NODE_OPTIONS="", NODE_PATH="")
    node_version = subprocess.run([args.node, "--version"], env=env, capture_output=True, text=True)
    if node_version.returncode or not node_version.stdout.startswith("v"):
        parser.error("--node must identify a usable Node.js compiler/runtime")
    out.mkdir(parents=True)
    logs, bins, work, source = [out / p for p in ("logs", "bin", "work", "source")]
    for p in (logs, bins, work, source):
        p.mkdir()
    report = {"format": "signal-frontier/source-pipeline/v1", "grade": "SOURCE_ONLY", "nativeGameplay": "NOT_RUN", "goVersion": check.stdout.strip(), "goEnvironment": dict(SOURCE_GO_ENV), "steps": []}

    # Record the stock engine dependency separately from authored game bytes.
    profile_path = repo / "pkg" / "oxceasset" / "stock-visual-profiles.json"
    profile_bytes = profile_path.read_bytes()
    profiles = json.loads(profile_bytes)
    if (profiles.get("schema") != "oxce/stock-visual-profiles/v1"
            or profiles.get("engine") != "MeridianOXC/OpenXcom@668880bb756852f0734cfe92e438e400080a2f4d"
            or profiles.get("font", {}).get("name") != "Font.dat"):
        raise RuntimeError("unexpected stock visual profile")
    report["stockVisualProfile"] = {
        "reference": "classic-ufo", "catalogSHA256": sha(profile_bytes),
        "engine": profiles["engine"], "font": profiles["font"],
        "nativeCommonVfs": "NOT_RUN",
        "paletteMigration": "CURRENT_ORIGINAL_PALETTE_NOT_YET_REMAPPED",
    }

    def save_report():
        (out / "pipeline-receipt.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    def run(name, command, allowed=(0,)):
        p = subprocess.run([str(x) for x in command], cwd=repo, env=env, capture_output=True)
        (logs / (name + ".stdout")).write_bytes(p.stdout)
        (logs / (name + ".stderr")).write_bytes(p.stderr)
        report["steps"].append({"name": name, "exitCode": p.returncode, "stdoutSHA256": sha(p.stdout), "stderrSHA256": sha(p.stderr)})
        save_report()
        if p.returncode not in allowed:
            raise RuntimeError(f"{name} failed with exit {p.returncode}; see {logs / (name + '.stderr')}")
        return p

    names = ("sf-base-loft", "room-fixture", "sf-base-map", "sf-media", "sf-master-index", "native-stage", "sf-master-audit")
    exe = {name: bins / (name + (".exe" if os.name == "nt" else "")) for name in names}
    for name in names:
        # Exported exact-blob trees have no Git worktree metadata. The explicit
        # source-provenance receipt below binds their bytes without VCS stamping.
        run("build-" + name, [args.go, "build", "-trimpath", "-buildvcs=false", "-o", exe[name], "./cmd/" + name])
    base, room, media = [work / p for p in ("base-loft.dat", "room", "media")]
    run("generate-base", [exe["sf-base-loft"], "-out", base])
    run("assemble-room", [exe["room-fixture"], "assemble", base, room])
    run("generate-media", [exe["sf-media"], "-out", media])
    project = json.loads((repo / "modstudio.project.json").read_text(encoding="utf-8"))
    mod_roots = project.get("source", {}).get("modRoots", [])
    if not mod_roots or mod_roots[0] != "user/mods/signal-frontier" or len(set(mod_roots)) != len(mod_roots):
        raise RuntimeError("invalid or duplicate project mod roots")
    mod = source / mod_roots[0]
    mod_inputs = [repo / root for root in mod_roots]
    for mod_input in mod_inputs:
        if not mod_input.is_dir() or mod_input.is_symlink():
            raise RuntimeError("missing or nonregular game or profile source: " + str(mod_input.relative_to(repo)))
        for p in mod_input.rglob("*"):
            if p.is_symlink():
                raise RuntimeError("symlink in game source: " + str(p.relative_to(repo)))
        shutil.copytree(mod_input, source / mod_input.relative_to(repo))
    resources = source / "data/SF_ORIGINAL"
    shutil.copytree(media, resources)
    for group in ("MAPS", "ROUTES", "TERRAIN", "GEODATA"):
        for p in (room / group).iterdir():
            dest = resources / group / p.name
            if os.path.lexists(dest):
                raise RuntimeError("generator output collision: " + str(dest.relative_to(source)))
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, dest)
    run("generate-base-map", [exe["sf-base-map"], "-out", resources / "MAPS/SFBASE00.MAP"])
    # Owner-directed first-party source is already admitted by the owning DLE.
    # Bind every output to the exact generator and authored-source byte set.
    planet, planet_repeat = work / "planet", work / "planet-repeat"
    planet_cmd = [args.node, repo / "tools/planet-layout/generate.mjs", args.planet_layout,
                  resources / "GEODATA/PALETTES.DAT"]
    run("generate-planet", planet_cmd + [planet])
    run("generate-planet-repeat", planet_cmd + [planet_repeat])
    for name in ("12-planet.rul", "TEXTURE.DAT", "PALETTES.DAT", "metrics.json", "map.svg"):
        if (planet / name).read_bytes() != (planet_repeat / name).read_bytes():
            raise RuntimeError("planet generation is not reproducible: " + name)
    planet_metrics = json.loads((planet / "metrics.json").read_text())
    if planet_metrics["id"] != args.planet_layout:
        raise RuntimeError("planet layout identity mismatch")
    report["planetLayout"] = {"id": args.planet_layout, "nodeVersion": node_version.stdout.strip(),
                              "metrics": planet_metrics, "assets": apply_planet_overlay(mod, resources, planet),
                              "nativeGameplay": "NOT_RUN"}
    save_report()
    art = run("generate-archive-art", [sys.executable, repo / "tools/frontier-archive/generate.py", source])
    report["frontierArchive"] = json.loads(art.stdout)
    save_report()
    inputs = production_source_inputs(repo, names, mod_inputs)
    provenance = [{"path": p.relative_to(repo).as_posix(), "sha256": sha(p.read_bytes())} for p in inputs]
    provenance_digest = sha(json.dumps(provenance, sort_keys=True, separators=(",", ":")).encode())
    (out / "source-provenance.json").write_text(json.dumps(provenance, indent=2) + "\n", encoding="utf-8")
    ledger = {"format": "signal-frontier/owner-source-ledger/v1", "files": [{"path": p.relative_to(source).as_posix(), "origin": "OWNER_DIRECTED_ORIGINAL", "sourceRef": "owner-source-byte-set:sha256:" + provenance_digest + ":planet-layout:" + args.planet_layout} for p in sorted(source.rglob("*")) if p.is_file()]}
    ledger_path, admission = out / "owner-source-ledger.json", out / "admission.json"
    ledger_path.write_text(json.dumps(ledger, indent=2) + "\n", encoding="utf-8")
    run("inventory", [exe["sf-master-index"], "-source", source, "-ledger", ledger_path, "-out", admission])
    candidate, repeat = out / "signal-frontier-source.zip", out / "signal-frontier-repeat.zip"
    stage = [exe["native-stage"], "-source", source, "-manifest", admission]
    first = run("stage-source", stage + ["-out", candidate])
    run("stage-repeat", stage + ["-out", repeat])
    if candidate.read_bytes() != repeat.read_bytes():
        raise RuntimeError("source ZIP is not reproducible")
    report["sourceArchiveSHA256"] = sha(candidate.read_bytes())
    report["sourceArchiveBytes"] = candidate.stat().st_size
    report["sourceFileCount"] = len(ledger["files"])
    report["sourceProvenanceSHA256"] = provenance_digest
    report["stagingReceipt"] = json.loads(first.stdout)
    audit = run("master-audit", [exe["sf-master-audit"], "-zip", candidate], allowed=(0, 2, 3, 4))
    report["masterAudit"] = json.loads(audit.stdout)
    if audit.returncode == 2:
        raise RuntimeError("master source audit rejected the assembled archive")
    strict = out / "signal-frontier-mission-source.zip"
    mission = run("stage-mission", stage + ["-out", strict, "-require-mission"], allowed=(0, 1))
    report["missionSourceGate"] = "PASS_RUNTIME_UNVERIFIED" if mission.returncode == 0 else "BLOCKED"
    if mission.returncode and strict.exists():
        raise RuntimeError("failed mission gate published an archive")
    save_report()
    print(json.dumps({k: report[k] for k in ("grade", "sourceFileCount", "sourceArchiveSHA256", "missionSourceGate", "nativeGameplay")}, indent=2))
    return 0 if mission.returncode == 0 else 3


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, RuntimeError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
