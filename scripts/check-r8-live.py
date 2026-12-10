#!/usr/bin/env python3
"""Compare the published project URL with the checked preview artifact."""

import argparse
import hashlib
import json
from pathlib import Path
import time
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = "https://sempersupra.github.io/oxce-mod-studio/"


class RefuseRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def readback(root, plan):
    if root.rstrip("/") + "/" != ROOT:
        raise ValueError("Deployment reported an unexpected Pages project URL")
    opener = build_opener(RefuseRedirects)
    for attempt in range(12):
        try:
            for probe in plan["probes"]:
                url = ROOT + probe["url"]
                headers = {"Cache-Control": "no-cache", "Accept-Encoding": "identity"}
                with opener.open(Request(url, headers=headers), timeout=12) as result:
                    data = result.read(probe["size"] + 1)
                    mime = result.headers.get_content_type()
                mime_matches = (mime in ("text/javascript", "application/javascript")
                                if probe["type"] == "javascript" else mime == probe["type"])
                if not mime_matches or len(data) != probe["size"] or hashlib.sha256(data).hexdigest() != probe["sha256"]:
                    raise ValueError(f"Published file differs from the reviewed bytes or media type: {url}")
            print(json.dumps({"release": plan["release"], "project_url": ROOT,
                              "verified_live_files": len(plan["probes"])}))
            return
        except (OSError, ValueError):
            if attempt == 11:
                raise
            time.sleep(5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("plan", type=Path)
    args = parser.parse_args()
    readback(args.url, json.loads(args.plan.read_bytes()))
