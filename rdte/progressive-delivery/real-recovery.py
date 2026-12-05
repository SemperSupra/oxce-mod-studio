#!/usr/bin/env python3
"""Interrupt an actual stock WASM transfer, then prove verified/offline recovery.

This changes only the disposable HTTP origin's response delivery. It does not
replace engine bytes, relax CSP, or manufacture a successful runtime response.
"""
import argparse
import hashlib
import importlib.util
import json
import pathlib
import socket
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlsplit


CUTOFF = 64 * 1024
MAX_ROWS = 20000


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def reference_path(parent, entry):
    """Resolve a manifest-relative URL without admitting an external resource."""
    url = entry.get("url")
    require(isinstance(url, str) and url, "Missing manifest resource URL")
    split = urlsplit(url)
    require(not (split.scheme or split.netloc or split.query or split.fragment),
            "Manifest resource must be a plain relative URL")
    require(not url.startswith("/") and "\\" not in url and "%" not in url,
            "Manifest resource must remain inside its package")
    require(all(part and part not in (".", "..") for part in url.split("/")),
            "Invalid manifest resource path")
    return str(pathlib.PurePosixPath(parent).parent / url)


def verified_local(site, path, entry):
    resolved = (site / path).resolve()
    require(resolved.is_relative_to(site), "Manifest resource escaped candidate")
    data = resolved.read_bytes()
    require(len(data) == entry.get("size") and sha(data) == entry.get("sha256"),
            "Candidate resource identity differs from manifest: " + path)
    return data


class Origin:
    def __init__(self, site, target):
        self.site = site
        self.target = target
        self.interrupt = threading.Event()
        self.outage = threading.Event()
        self.condition = threading.Condition()
        self.rows = []
        self.dropped = 0
        self.active = 0
        self.last_finished = time.monotonic()
        self.phase = "boot"
        owner = self

        class Handler(SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=str(site), **kwargs)

            def log_message(self, *args):
                pass

            def send_response(self, code, message=None):
                if hasattr(self, "row"):
                    self.row["status"] = code
                super().send_response(code, message)

            def send_header(self, keyword, value):
                if keyword.lower() == "content-length" and hasattr(self, "row"):
                    self.row["declaredBodyBytes"] = int(value)
                super().send_header(keyword, value)

            def end_headers(self):
                self.send_header("Cache-Control", "no-store")
                super().end_headers()

            def do_GET(self):
                path = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
                with owner.condition:
                    owner.active += 1
                    self.row = {"phase": owner.phase, "path": path, "status": None,
                                "bodyBytesWritten": 0, "complete": False,
                                "outcome": "pending"}
                try:
                    if owner.outage.is_set():
                        self.send_response(503)
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        self.row.update(complete=True, outcome="origin-outage")
                        return
                    super().do_GET()
                    if self.row["outcome"] == "pending":
                        self.row["outcome"] = "response-without-file"
                except (BrokenPipeError, ConnectionResetError) as error:
                    self.row["outcome"] = type(error).__name__
                except Exception as error:
                    self.row["outcome"] = "origin-error: " + repr(error)
                    raise
                finally:
                    with owner.condition:
                        if len(owner.rows) < MAX_ROWS:
                            owner.rows.append(dict(self.row))
                        else:
                            owner.dropped += 1
                        owner.active -= 1
                        owner.last_finished = time.monotonic()
                        owner.condition.notify_all()

            def copyfile(self, source, output):
                interrupted = self.row["path"] == owner.target and owner.interrupt.is_set()
                limit = CUTOFF if interrupted else None
                while True:
                    remaining = None if limit is None else limit - self.row["bodyBytesWritten"]
                    if remaining == 0:
                        break
                    data = source.read(65536 if remaining is None else min(65536, remaining))
                    if not data:
                        break
                    output.write(data)
                    self.row["bodyBytesWritten"] += len(data)
                output.flush()
                if interrupted:
                    # Preserve the truthful full Content-Length, then close after
                    # exactly CUTOFF bytes so the browser receives an incomplete
                    # required binary, rather than a synthetic HTTP error fixture.
                    self.row["outcome"] = "injected-mid-body-close"
                    self.close_connection = True
                    try:
                        self.connection.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
                else:
                    self.row["complete"] = self.row["bodyBytesWritten"] == self.row.get("declaredBodyBytes")
                    self.row["outcome"] = "complete" if self.row["complete"] else "short-body"

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = "http://127.0.0.1:" + str(self.server.server_address[1]) + "/"

    def set_phase(self, phase):
        with self.condition:
            self.phase = phase

    def snapshot(self):
        with self.condition:
            return [dict(row) for row in self.rows]

    def settle(self, timeout=15):
        deadline = time.monotonic() + timeout
        with self.condition:
            while True:
                quiet = time.monotonic() - self.last_finished
                if self.active == 0 and quiet >= 0.25:
                    return
                remaining = deadline - time.monotonic()
                require(remaining > 0, "Origin did not settle between qualification phases")
                self.condition.wait(min(remaining, max(0.01, 0.25 - quiet)))

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)


def summary(rows):
    return {"requests": len(rows),
            "bodyBytesWritten": sum(row["bodyBytesWritten"] for row in rows),
            "successfulBodyBytes": sum(row["bodyBytesWritten"] for row in rows
                                       if row["complete"] and row["status"] == 200),
            "interruptedResponses": sum(row["outcome"] == "injected-mid-body-close" for row in rows),
            "originDeniedRequests": sum(row["status"] == 503 for row in rows)}


def observe_cache(page, url):
    # A function passed to the normal automation API; no injected script tags,
    # eval in the application, add_init_script, or bypass_csp browser option.
    return page.evaluate("""async target => {
        const entries = [];
        for (const name of await caches.keys()) {
            const response = await (await caches.open(name)).match(target);
            if (!response) continue;
            const bytes = await response.arrayBuffer();
            const digest = await crypto.subtle.digest('SHA-256', bytes);
            entries.push({name, size:bytes.byteLength,
                sha256:Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')});
        }
        return {entries, controller:navigator.serviceWorker.controller?.state ?? null};
    }""", url)


def run(candidate, evidence, chrome, oracle_path):
    evidence.mkdir(parents=True, exist_ok=True)
    report = {"status": "FAIL", "scope": "ACTUAL_STOCK_WASM_INTERRUPTED_TRANSFER_RECOVERY",
              "completeGame": "NOT_QUALIFIED", "humanListening": "NOT_RUN",
              "engineNaturalExit": "NOT_RUN", "interruptionBytes": CUTOFF}
    origin = None
    page = None
    errors, console, browser_failures = [], [], []
    dropped_events = {"pageErrors": 0, "console": 0, "requestFailures": 0}

    def record(target, key, item):
        if len(target) < 2000:
            target.append(item)
        else:
            dropped_events[key] += 1

    def attach(tab):
        tab.on("pageerror", lambda error: record(errors, "pageErrors", str(error)))
        tab.on("console", lambda message: record(console, "console", message.text[:4096]))
        tab.on("requestfailed", lambda request: record(browser_failures, "requestFailures",
                {"url": request.url, "failure": request.failure}))

    try:
        from playwright.sync_api import sync_playwright, expect

        spec = importlib.util.spec_from_file_location("measured_oracle", oracle_path)
        oracle = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(oracle)
        release_bytes = (candidate / "release.json").read_bytes()
        release = json.loads(release_bytes)
        require(release.get("format") == "oxce-workshop/release/v1", "Unexpected release format")
        stock = [engine for engine in release["engines"] if engine.get("id") == "stock"]
        require(len(stock) == 1, "Release must contain exactly one actual stock runtime")
        manifest_path = reference_path("release.json", stock[0]["manifest"])
        engine = json.loads(verified_local(candidate, manifest_path, stock[0]["manifest"]))
        wasm = engine["wasm"]
        target = reference_path(manifest_path, wasm)
        require(wasm["size"] > CUTOFF, "Stock WASM is too small for the declared interruption")
        verified_local(candidate, target, wasm)
        require(engine["identity"]["wasmSha256"] == wasm["sha256"], "Stock identity does not bind this WASM")
        manifest = json.loads((candidate / "precache.json").read_bytes())
        indexed = [entry for entry in manifest["files"] if entry["url"] == target]
        require(len(indexed) == 1 and indexed[0]["size"] == wasm["size"]
                and indexed[0]["sha256"] == wasm["sha256"], "Interrupted object is not in this verified release")
        source_path = reference_path("release.json", release["sourceSnapshot"])
        source = json.loads(verified_local(candidate, source_path, release["sourceSnapshot"]))
        build_path = reference_path("release.json", release["gameBuild"])
        build = json.loads(verified_local(candidate, build_path, release["gameBuild"]))
        report.update(release=manifest["release"], releaseManifestSha256=sha(release_bytes),
                      sourceCommit=source["commit"], sourceGate=build["pipeline"]["missionSourceGate"],
                      includedEngines=[item["id"] for item in release["engines"]],
                      stockIdentity=engine["identity"],
                      target={"path": target, "size": wasm["size"], "sha256": wasm["sha256"]})
        origin = Origin(candidate, target)
        target_url = origin.url + quote(target, safe="/")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=chrome, headless=True,
                                         args=["--no-sandbox", "--disable-dev-shm-usage"])
            report["browserVersion"] = browser.version
            context = browser.new_context(viewport={"width": 1440, "height": 960})
            context.on("page", attach)
            try:
                page = context.new_page()
                page.goto(origin.url, wait_until="load")
                expect(page.locator("#project-name")).to_have_text("Signal Frontier", timeout=90000)
                expect(page.locator("#offline-state")).to_have_text(
                    "Launcher cached · prepare a game for offline use", timeout=180000)
                initial = observe_cache(page, target_url)
                require(initial["controller"] == "activated", "Fresh page is not controlled by the verified worker")
                require(not initial["entries"], "Runtime binary was acquired before player selection")
                require(not any(row["path"] == target for row in origin.snapshot()),
                        "Runtime binary transferred during launcher boot")
                report["coldCache"] = initial
                require(page.locator("#prepare-stock").is_disabled(), "Missing diagnostic opt-in guard")
                origin.settle()
                report["boot"] = summary(origin.snapshot())

                origin.set_phase("interrupted-prepare")
                origin.interrupt.set()
                page.locator("#allow-diagnostic").check()
                page.locator("#prepare-stock").click(timeout=60000)
                expect(page.locator("#error")).to_be_visible(timeout=180000)
                expect(page.locator("#start-runtime")).to_be_hidden()
                expect(page.locator("#prepare-stock")).to_be_enabled(timeout=30000)
                report["refusalMessage"] = page.locator("#error").inner_text()
                require(report["refusalMessage"].strip(), "Failure did not reach the user-facing error surface")
                report["offlineStatusAfterInterruption"] = page.locator("#offline-state").inner_text()
                require(report["offlineStatusAfterInterruption"] != "Offline ready",
                        "Incomplete runtime claimed complete offline installation")
                origin.settle()
                interrupted = [row for row in origin.snapshot() if row["phase"] == "interrupted-prepare"]
                target_attempts = [row for row in interrupted if row["path"] == target]
                require(target_attempts and all(row["outcome"] == "injected-mid-body-close"
                        and row["bodyBytesWritten"] == CUTOFF and row["declaredBodyBytes"] == wasm["size"]
                        and not row["complete"] for row in target_attempts),
                        "Required stock WASM did not undergo the intended partial-body failure")
                absent = observe_cache(page, target_url)
                require(not absent["entries"], "Incomplete stock WASM was admitted to CacheStorage")
                report.update(interrupted=summary(interrupted), interruptedTargetAttempts=target_attempts,
                              cacheAfterInterruption=absent, incompleteLaunchRefused=True)
                page.screenshot(path=str(evidence / "interruption-refused.png"))

                origin.set_phase("recovery-prepare")
                origin.interrupt.clear()
                started = time.monotonic()
                page.locator("#prepare-stock").click(timeout=60000)
                page.locator("#start-runtime").wait_for(state="visible", timeout=180000)
                expect(page.locator("#error")).to_be_hidden()
                report["recoveryPrepareSeconds"] = time.monotonic() - started
                origin.settle()
                restored = observe_cache(page, target_url)
                require(restored["entries"] and all(entry["size"] == wasm["size"]
                        and entry["sha256"] == wasm["sha256"] for entry in restored["entries"]),
                        "Recovered cached stock WASM does not match the pinned executable")
                recovery = [row for row in origin.snapshot() if row["phase"] == "recovery-prepare"]
                repaired = [row for row in recovery if row["path"] == target]
                require(repaired and all(row["complete"] and row["status"] == 200
                        and row["bodyBytesWritten"] == wasm["size"] for row in repaired),
                        "Retry did not completely reacquire the interrupted binary")
                report.update(recovery=summary(recovery), cacheAfterRecovery=restored,
                              recoveredTargetAttempts=repaired)
                page.locator("#start-runtime").click()
                canvas = page.locator("#canvas")
                canvas.wait_for(state="visible", timeout=30000)
                online = oracle.until_frame(canvas, oracle.menu_signature)
                (evidence / "interruption-online-menu.png").write_bytes(online)
                page.screenshot(path=str(evidence / "interruption-online-workshop.png"))
                require(not errors, "Recovered actual runtime raised page errors: " + repr(errors))
                origin.settle()

                # Close the first page so an existing live runtime cannot satisfy
                # the offline oracle. Preserve the same context's verified cache.
                origin.set_phase("offline-reopen")
                origin.outage.set()
                context.set_offline(True)
                page.close()
                page = context.new_page()
                page.goto(origin.url, wait_until="load")
                expect(page.locator("#project-name")).to_have_text("Signal Frontier", timeout=90000)
                page.locator("#allow-diagnostic").check()
                page.locator("#prepare-stock").click(timeout=60000)
                page.locator("#start-runtime").wait_for(state="visible", timeout=180000)
                page.locator("#start-runtime").click()
                offline = oracle.until_frame(page.locator("#canvas"), oracle.menu_signature)
                (evidence / "interruption-offline-menu.png").write_bytes(offline)
                origin.settle()
                offline_rows = [row for row in origin.snapshot() if row["phase"] == "offline-reopen"]
                offline_summary = summary(offline_rows)
                require(offline_summary["bodyBytesWritten"] == 0
                        and offline_summary["successfulBodyBytes"] == 0,
                        "Offline reopening received origin response body bytes")
                require(sha(online) == sha(offline), "Recovered online/offline actual menu images differ")
                require(not errors, "Offline actual runtime raised page errors: " + repr(errors))
                require(origin.dropped == 0, "Origin evidence exceeded its bounded log")
                report.update(onlineMenuSha256=sha(online), offlineMenuSha256=sha(offline),
                              offline=offline_summary, originOutageEnforced=True,
                              browserOfflineEnabled=True, freshPageAfterClose=True,
                              cacheAfterOffline=observe_cache(page, target_url), status="PASS")
            except Exception as error:
                report["status"] = "FAIL"
                report.setdefault("firstFailure", repr(error))
                if page and not page.is_closed():
                    try:
                        page.screenshot(path=str(evidence / "interruption-first-failure.png"))
                    except Exception:
                        pass
                raise
            finally:
                if page and not page.is_closed():
                    try:
                        (evidence / "interruption-engine-output.txt").write_text(
                            page.locator("#log").inner_text(timeout=3000)[-65536:])
                    except Exception:
                        pass
                context.close()
                browser.close()
    except Exception as error:
        report["status"] = "FAIL"
        report.setdefault("firstFailure", repr(error))
        raise
    finally:
        if origin:
            origin.close()
        rows = origin.snapshot() if origin else []
        report.update(pageErrors=errors, droppedEvents=dropped_events,
                      droppedOriginRows=origin.dropped if origin else 0)
        (evidence / "interruption-qualification.json").write_text(json.dumps(report, indent=2) + "\n")
        (evidence / "interruption-http.json").write_text(json.dumps(rows, indent=2) + "\n")
        (evidence / "interruption-console.json").write_text(json.dumps(console, indent=2) + "\n")
        (evidence / "interruption-request-failures.json").write_text(json.dumps(browser_failures, indent=2) + "\n")
        print(json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=pathlib.Path)
    parser.add_argument("evidence", type=pathlib.Path)
    parser.add_argument("chrome")
    parser.add_argument("oracle", type=pathlib.Path)
    args = parser.parse_args()
    run(args.candidate.resolve(), args.evidence.resolve(), args.chrome, args.oracle.resolve())
