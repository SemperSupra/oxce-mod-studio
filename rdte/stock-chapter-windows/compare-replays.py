from argparse import ArgumentParser
import json
from pathlib import Path

STAGES = ("start", "calibrated", "surveyed", "followups", "tactical", "withdrawn")
MODES = {"stock": ("stock", False), "modlab-off": ("modlab", False),
         "modlab-on": ("modlab", True)}


def read(directory, receipt):
    return json.loads((directory / f"{receipt}.json").read_text(encoding="utf-8-sig"))


def chapter_state(receipt):
    craft = receipt["craft"]
    return {
        "target": receipt["target"],
        "survivors": receipt["survivors"],
        "research": receipt["research"],
        "survey_shells": receipt["supplies"].get("STR_SF_SURVEY_SHELL", 0),
        "sites": sorted((site["type"], site["mission"], site["detected"]) for site in receipt["sites"]),
        "battle": receipt["battle"],
        "craft_status": craft["status"],
        "craft_destination_type": (craft["dest"] or {}).get("type"),
    }


def compare(directory):
    states, traces, engines, checkpoints, warnings = {}, {}, {}, {}, {}
    for mode, (runtime, enabled) in MODES.items():
        replay = directory / f"observer-parity-{mode}"
        checkpoints[mode] = (replay / "initial-campaign-sha256.txt").read_text().strip()
        summary = read(replay, "runtime-summary")
        trace = read(replay, "observer-summary")
        assert summary["runtime"] == runtime and summary["errors"] == 0, (mode, summary)
        assert summary["observer_trace_requested"] is enabled
        assert trace["enabled"] is enabled and (trace["events"] > 0) is enabled, (mode, trace)
        traces[mode] = trace
        engines[mode] = summary["engine_executable_sha256"]
        warnings[mode] = summary["warnings"]
        states[mode] = {stage: chapter_state(read(replay, stage)) for stage in STAGES}
    assert len(set(checkpoints.values())) == 1, checkpoints
    assert engines["stock"] != engines["modlab-off"] == engines["modlab-on"], engines
    for mode in ("modlab-off", "modlab-on"):
        for stage in STAGES:
            assert states[mode][stage] == states["stock"][stage], (mode, stage, states)
    return {"checkpoint_sha256": checkpoints["stock"], "engines": engines,
            "observer": traces, "warnings": warnings, "chapter": states["stock"]}


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    result = json.dumps(compare(args.directory), indent=2)
    (args.directory / "parity.json").write_text(result + "\n")
    print(result)
