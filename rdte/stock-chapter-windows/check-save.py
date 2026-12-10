from argparse import ArgumentParser
import hashlib
import json
from pathlib import Path

import yaml


def report(path):
    header, campaign = yaml.safe_load_all(path.read_bytes())
    base = campaign["bases"][0]
    craft = base["crafts"][0]
    battle = campaign.get("battleGame")
    return {
        "save_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "time": header["time"],
        "craft": {key: craft.get(key) for key in ("status", "fuel", "dest")},
        "survivors": len(base["soldiers"]),
        "supplies": base["items"],
        "research": sorted(topic for topic in campaign.get("discovered", []) if topic.startswith("STR_SF_")),
        "projects": [project["project"] for project in base.get("research", []) if "project" in project],
        "sites": [{"type": site["deployment"], "mission": site["type"]}
                  for site in campaign.get("missionSites", [])],
        "battle": None if not battle else {
            "mission": battle["missionType"],
            "turn": battle["turn"],
            "surveyors": sum(unit["id"] < 1000000 for unit in battle["units"]),
        },
    }


def check(stage, data):
    sites = {site["type"] for site in data["sites"]}
    research = set(data["research"])
    if stage == "start":
        return (data["survivors"] == 4 and data["craft"]["fuel"] == 1600
                and data["craft"]["status"] == "STR_READY"
                and data["supplies"].get("STR_SF_SURVEY_SHELL") == 4 and not research)
    required = {"STR_SF_SURVEY_SHELL", "STR_SF_PASSIVE_SURVEY", "STR_SF_RELAY_RESEARCH"}
    if stage == "calibrated":
        return research == {"STR_SF_SURVEY_SHELL"} and data["supplies"].get("STR_SF_SURVEY_SHELL") == 4
    if stage == "surveyed":
        return research == {"STR_SF_SURVEY_SHELL", "STR_SF_PASSIVE_SURVEY"}
    if stage == "followups":
        return required <= research and {"STR_SF_RESURVEY_SITE", "STR_SF_SECOND_SIGNAL_SITE"} <= sites
    if stage == "tactical":
        return required <= research and data["battle"] == {
            "mission": "STR_SF_RESURVEY_SITE", "turn": 1, "surveyors": 4,
        }
    if stage == "withdrawn":
        return (required <= research and data["battle"] is None and data["survivors"] == 4
                and "STR_SF_SECOND_SIGNAL_SITE" in sites and "STR_SF_RESURVEY_SITE" not in sites
                and not (research & {"STR_SF_RESURVEY_RESULT", "STR_SF_SECOND_SIGNAL_RESULT"}))
    raise ValueError(stage)


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("save", type=Path)
    parser.add_argument("stage")
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    data = report(args.save)
    if not check(args.stage, data):
        raise SystemExit(3)
    args.receipt.write_text(json.dumps(data, indent=2) + "\n")
