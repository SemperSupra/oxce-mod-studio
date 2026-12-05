#!/usr/bin/env python3
"""Use actual admitted R0/R1 payloads in real Chromium browser storage.

An isolated test-only object store compares safe path+digest keys with
digest keys. Activation is an IndexedDB CAS transaction, not a production
updater, service-worker handover, cross-scope store, or game-execution claim.
"""
import json
import pathlib
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright

r0, r1, p0, p1, output, chrome = sys.argv[1:]
roots = {"r0": pathlib.Path(r0), "r1": pathlib.Path(r1)}
plans = {"r0": json.loads(pathlib.Path(p0).read_text()), "r1": json.loads(pathlib.Path(p1).read_text())}
allowed = {label: {f["url"]: f for f in p["files"]} for label,p in plans.items()}
old, new = plans["r0"], plans["r1"]
assert old["release"] != new["release"]
old_digests = {f["sha256"] for f in old["files"]}
changed = next(f for f in new["files"] if f["sha256"] not in old_digests and f["size"] > 0)
script = pathlib.Path(__file__).with_name("cache-doe.js").read_bytes()
fault = {"path": None}
requests = []
lock = threading.Lock()
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            data = b'<!doctype html><meta charset="utf-8"><title>Cedar R3 isolated experiment</title><script src="/doe.js"></script>'
            mime = "text/html"
        elif path == "/doe.js":
            data,mime = script,"text/javascript"
        elif path.startswith("/payload/"):
            _, _, label, name = unquote(path).split("/",3)
            if label not in allowed or name not in allowed[label]:
                self.send_error(404);return
            data = (roots[label]/name).read_bytes()
            corrupt = label == "r1" and name == fault["path"]
            if corrupt: data = bytes([data[0]^1])+data[1:]
            with lock:
                requests.append({"label":label,"url":name,"bytes":len(data),"corrupt":corrupt})
            mime = "application/octet-stream"
        else:
            self.send_error(404);return
        self.send_response(200)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.end_headers();self.wfile.write(data)

server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url="http://127.0.0.1:"+str(server.server_port)
out=pathlib.Path(output);out.mkdir(parents=True,exist_ok=True)
report={"scope":"ACTUAL_CEDAR_PAYLOAD_CACHESTORAGE_AND_IDB_DOE","cases":[],
        "oldRelease":old["release"],"newRelease":new["release"],
        "profiles":{"r0":old["plans"],"r1":new["plans"]},
        "corruptionTarget":changed,"productionUpdater":"NOT_QUALIFIED",
        "gameExecution":"NOT_RUN","physicalStorageMeasured":False}
def retain():
    (out/"report.json").write_text(json.dumps(report,indent=2)+"\n")
    (out/"http-requests.json").write_text(json.dumps(requests,indent=2)+"\n")
def expected(strategy,files,seen=None):
    seen=set() if seen is None else set(seen)
    count=total=0
    for f in files:
        k=(f["sha256"],) if strategy=="digest" else (f["url"],f["sha256"])
        if k not in seen:
            count+=1;total+=f["size"];seen.add(k)
    return count,total,seen
def observed(start,label,stats):
    rows=requests[start:]
    assert all(r["label"]==label and not r["corrupt"] for r in rows)
    assert len(rows)==stats["fetched"] and sum(r["bytes"] for r in rows)==stats["bytes"]
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=chrome,headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
        report["chromium"]=browser.version
        for strategy in ("path","digest"):
            ctx=browser.new_context()
            page=ctx.new_page()
            record={"strategy":strategy,"status":"FAIL"}
            report["cases"].append(record)
            try:
                page.goto(url);page.wait_for_function("Boolean(window.doe)")
                call=lambda fn,args=[]: page.evaluate("([fn,args])=>window.doe[fn](...args)",[fn,args])
                assert call("active") is None
                start=len(requests)
                first=call("stage",[strategy,"r0",old["files"]])
                a,b,seen=expected(strategy,old["files"])
                assert (first["fetched"],first["bytes"])==(a,b)
                observed(start,"r0",first);record["initial"]=first
                assert call("activate",[None,old["release"]])["committed"]
                # Fail at a genuinely changed, absent digest, before any valid new
                # payload is staged. Neither a stale pointer nor partial update may
                # be treated as active.
                fault["path"]=changed["url"];before=len(requests)
                try:
                    call("stage",[strategy,"r1",new["files"],changed["url"]])
                except Exception as exc:
                    assert "integrity " in str(exc),str(exc)
                else: raise AssertionError("Corruption accepted")
                finally: fault["path"]=None
                assert len(requests)==before+1 and requests[-1]["corrupt"]
                assert call("active")==old["release"]
                assert call("readAll",[strategy,old["files"]])==len(old["files"])
                record["corruptUpdateRefused"]=True
                start=len(requests)
                second=call("stage",[strategy,"r1",new["files"]])
                a2,b2,all_keys=expected(strategy,new["files"],seen)
                assert (second["fetched"],second["bytes"])==(a2,b2)
                observed(start,"r1",second);record["update"]=second
                assert not call("activate",[old["release"],new["release"],True])["committed"]
                page.reload();page.wait_for_function("Boolean(window.doe)")
                assert call("active")==old["release"]
                before=len(requests)
                assert call("readAll",[strategy,old["files"]])==len(old["files"])
                assert len(requests)==before
                record["abortedActivationPreservedOld"]=True
                assert call("activate",[old["release"],new["release"]])["committed"]
                assert call("active")==new["release"]
                assert call("readAll",[strategy,new["files"]])==len(new["files"])
                assert call("activate",[old["release"],old["release"]])=={"committed":False,"refused":True}
                assert call("activate",[new["release"],old["release"]])["committed"]
                page.reload();page.wait_for_function("Boolean(window.doe)")
                assert call("active")==old["release"]
                assert call("readAll",[strategy,old["files"]])==len(old["files"])
                assert len(requests)==before
                record["rollbackWithoutPayloadNetwork"]=True
                record["staleCASRefused"]=True
                record["retained"]=call("inventory",[strategy])
                assert record["retained"]=={"objects":len(all_keys),"logicalPayloadBytes":b+b2}
                record["status"]="PASS"
            except Exception as exc:
                record["firstFailure"]=repr(exc);raise
            finally:
                retain();ctx.close()
        browser.close()
    assert len(report["cases"])==2 and all(r["status"]=="PASS" for r in report["cases"])
finally:
    retain();server.shutdown();server.server_close()
