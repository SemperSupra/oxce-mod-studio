"""Validate the disposable Relay campaign in the owned browser fixture."""
import re

def validate(report, slot, original):
    source = "signal-frontier.campaign-1"
    by_id = {}
    for (project, campaign, filename), digest in report:
        if project != "signal-frontier" or not re.fullmatch("[a-f0-9]{64}", digest):
            raise ValueError("Invalid project or digest")
        if filename == "options.cfg" and campaign.startswith("settings.stock."):
            continue
        files = by_id.setdefault(campaign, {})
        if filename in files:
            raise ValueError("Duplicate save")
        files[filename] = digest
    if by_id.pop(source, None) != {slot: original} or len(by_id) != 1:
        raise ValueError("Protect the original campaign and isolate exactly one copy")
    campaign, files = by_id.popitem()
    if not re.fullmatch(r"signal-frontier\.resume-[a-zA-Z0-9-]+", campaign):
        raise ValueError("Unexpected resume namespace")
    if files.pop(slot, None) != original:
        raise ValueError("Imported bytes changed")
    files.pop("_autobattle_.asav", None)
    if set(files) != {"_quick_.asav", "_autogeo_.asav"}:
        raise ValueError("Unexpected resume files")
