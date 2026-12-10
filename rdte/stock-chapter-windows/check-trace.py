from argparse import ArgumentParser
import json
from pathlib import Path


def summarize(trace, correlation, enabled):
    if not enabled:
        assert not trace.exists(), "Trace was written with observation off"
        return {"enabled": False, "events": 0}
    rows = [json.loads(line) for line in trace.read_text(encoding="utf-8").splitlines()]
    assert rows, "Observer emitted no records"
    for sequence, row in enumerate(rows, start=1):
        assert row["sequence"] == sequence
        assert row["correlation_id"] == correlation
    return {"enabled": True, "events": len(rows), "correlation_id": correlation,
            "first_sequence": rows[0]["sequence"], "last_sequence": rows[-1]["sequence"]}


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("trace", type=Path)
    parser.add_argument("correlation")
    parser.add_argument("evidence", type=Path)
    parser.add_argument("enabled", type=int, choices=(0, 1))
    args = parser.parse_args()
    summary = summarize(args.trace, args.correlation, args.enabled)
    (args.evidence / "observer-summary.json").write_text(json.dumps(summary, indent=2) + "\n")
