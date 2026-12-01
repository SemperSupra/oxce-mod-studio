#!/usr/bin/env python3
"""Import genuine wall-clock compile observations, not synthetic timing or gameplay."""
import collections
import datetime
import hashlib
import importlib.metadata
import json
from pathlib import Path
from perfetto.trace_processor import TraceProcessor

p=Path(".out/trace-evidence")
p.mkdir(exist_ok=True)
raw=Path(".out/compile/compile-trace.jsonl").read_bytes()
assert hashlib.sha256(raw).hexdigest()=="a62b202a7e47138414df443ad066447cd9c5fc91ee4f3735d44c1ba11e038acc"
rows=[json.loads(line) for line in raw.splitlines()]
assert len(rows)==549
assert all(r["schema"]==1 and r["sequence"]==i and r["correlation_id"]=="synthetic-observer-probe" for i,r in enumerate(rows,1))
clock=[datetime.datetime.fromisoformat(r["timestamp"].replace("Z","+00:00")) for r in rows]
assert all(a<=b for a,b in zip(clock,clock[1:]))
def micros(d):
    return d.days*86400000000+d.seconds*1000000+d.microseconds
# Real recorded UTC wall time relative to first observation; equal timestamps stay equal.
# pid/tid are explicitly synthetic presentation tracks, not observed OS identities.
events=[{"name":r["kind"],"cat":"compile-observation-wall-clock","ph":"i","s":"t","pid":1,"tid":1,"ts":micros(t-clock[0]),"args":{"sequence":r["sequence"],"phase":r["phase"],"category":r["category"],"operation":r["operation"]}} for r,t in zip(rows,clock)]
path=p/"compile-wall-clock.json"
path.write_text(json.dumps({"traceEvents":events},separators=(",",":"))+"\n")
with TraceProcessor(trace=str(path)) as tp:
    counts={r.name:r.n for r in tp.query("SELECT name, count(*) AS n FROM slice GROUP BY name")}
    keys=[{"key":r.key,"count":r.n} for r in tp.query("SELECT key,count(*) AS n FROM args WHERE key LIKE '%sequence' GROUP BY key")]
    seq=[r.int_value for r in tp.query("SELECT int_value FROM args WHERE key LIKE '%sequence' ORDER BY int_value")]
    observed_range=list(tp.query("SELECT min(ts) AS lo,max(ts) AS hi FROM slice"))[0]
expected=dict(collections.Counter(r["kind"] for r in rows))
result={"classification":"ACTUAL_PERFETTO_IMPORT_OF_RECORDED_COMPILE_WALL_CLOCK_ONLY","perfetto_version":importlib.metadata.version("perfetto"),"source_events":len(rows),"source_kinds":expected,"imported_kinds":counts,"sequence_keys":keys,"sequence_preserved":seq==list(range(1,550)),"recorded_wall_clock_span_us":micros(clock[-1]-clock[0]),"distinct_recorded_timestamps":len(set(clock)),"trace_timestamp_min_ns":observed_range.lo,"trace_timestamp_max_ns":observed_range.hi,"monotonicClockQualified":False,"durationQualified":False,"gameplayQualified":False}
result["pass"]=counts==expected and result["sequence_preserved"]
(p/"verdict.json").write_text(json.dumps(result,indent=2)+"\n")
print(json.dumps(result))
assert result["pass"]
