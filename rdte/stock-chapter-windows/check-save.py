from argparse import ArgumentParser
from datetime import datetime
import hashlib
import json
import math
from pathlib import Path

import yaml

DEPLOYMENTS = {
    "relay": "STR_SF_RESURVEY_SITE",
    "second-signal": "STR_SF_SECOND_SIGNAL_SITE",
}


def report(path, target):
    header, campaign = yaml.safe_load_all(path.read_bytes())
    base = campaign["bases"][0]
    craft = base["crafts"][0]
    battle = campaign.get("battleGame")
    site = next((site for site in campaign.get("missionSites", [])
                 if site["deployment"] == DEPLOYMENTS.get(target)), None)
    marker = None
    if site and campaign.get("globeZoom", 0) == 0:
        # Stock zoom-0 orthographic projection and the probe's 3x viewport.
        lat = site["lat"]
        center = campaign.get("globeLat", 0)
        difference = site["lon"] - campaign.get("globeLon", 0)
        depth = math.sin(center) * math.sin(lat) + math.cos(center) * math.cos(lat) * math.cos(difference)
        marker = {
            "visible": depth > 0,
            "center_toward": "east" if math.sin(difference) > 0 else "west",
            "x": 411 + 3 * math.floor(90 * math.cos(lat) * math.sin(difference)),
            "y": 364 + 3 * math.floor(90 * (math.cos(center) * math.sin(lat)
                                           - math.sin(center) * math.cos(lat) * math.cos(difference))),
        }
    return {
        "save_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "time": header["time"],
        "craft": {key: craft.get(key) for key in ("status", "fuel", "dest")},
        "survivors": len(base["soldiers"]),
        "supplies": base["items"],
        "research": sorted(topic for topic in campaign.get("discovered", []) if topic.startswith("STR_SF_")),
        "projects": [project["project"] for project in base.get("research", []) if "project" in project],
        "target": target,
        "target_marker": marker,
        "sites": [{"type": site["deployment"], "mission": site["type"],
                   "detected": site.get("detected", False)}
                  for site in campaign.get("missionSites", [])],
        "battle": None if not battle else {
            "mission": battle["missionType"],
            "turn": battle["turn"],
            "surveyors": sum(unit["id"] < 1000000 for unit in battle["units"]),
        },
    }


def check(stage, data, not_before=None):
    detected = {site["type"] for site in data["sites"] if site["detected"]}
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
        return required <= research and set(DEPLOYMENTS.values()) <= detected
    unearned = not (research & {"STR_SF_RESURVEY_RESULT", "STR_SF_SECOND_SIGNAL_RESULT"})
    sites = {site["type"] for site in data["sites"]}
    if stage == "expired":
        clock = datetime(**{key: data["time"][key] for key in
                           ("year", "month", "day", "hour", "minute", "second")})
        return (clock >= not_before and required <= research and unearned
                and not (set(DEPLOYMENTS.values()) & sites)
                and data["battle"] is None and data["survivors"] == 4
                and data["craft"]["status"] == "STR_READY" and data["craft"]["fuel"] == 1600
                and data["craft"]["dest"] is None)
    target = DEPLOYMENTS[data["target"]]
    if stage == "tactical":
        return required <= research and data["battle"] == {
            "mission": target, "turn": 1, "surveyors": 4,
        }
    if stage == "withdrawn":
        return (required <= research and data["battle"] is None and data["survivors"] == 4
                and set(DEPLOYMENTS.values()) - {target} <= detected and target not in sites
                and (data["craft"]["dest"] or {}).get("type") == "STR_BASE"
                and unearned)
    raise ValueError(stage)


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("save", type=Path)
    parser.add_argument("stage")
    parser.add_argument("receipt", type=Path)
    parser.add_argument("target", choices=(*DEPLOYMENTS, "expiry"))
    parser.add_argument("--not-before", type=datetime.fromisoformat)
    args = parser.parse_args()
    data = report(args.save, args.target)
    if args.stage == "expired" and args.not_before is None:
        parser.error("--not-before is required for expiry verification")
    if not check(args.stage, data, args.not_before):
        raise SystemExit(3)
    args.receipt.write_text(json.dumps(data, indent=2) + "\n")
