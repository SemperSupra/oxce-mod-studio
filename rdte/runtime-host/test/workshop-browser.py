#!/usr/bin/env python3
"""Exercise the actual packaged stock WASM in Chromium; never a fake engine."""
import argparse
import hashlib
import io
import json
import pathlib
import subprocess
import sys
import time
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright, expect

def sha(data):
    return hashlib.sha256(data).hexdigest()

def canonical_image(data):
    return Image.open(io.BytesIO(data)).convert("RGB").resize((640, 400), Image.Resampling.NEAREST)

def frame_difference(a, b):
    diff = ImageChops.difference(canonical_image(a), canonical_image(b))
    return sum(max(rgb) > 24 for rgb in diff.getdata()) / (640 * 400)

def menu_signature(data):
    # Independently measured from the real compiled-engine main menu, not a fixture.
    image = canonical_image(data)
    colors = image.getcolors(640 * 400)
    counts = {rgb: n for n, rgb in colors or []}
    return (counts.get((0,0,0),0) > 70000 and counts.get((32,52,80),0) > 35000
            and counts.get((28,128,100),0) > 12000)

def until_frame(canvas, predicate, timeout=60):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        data = canvas.screenshot(timeout=10000)
        if predicate(data):
            return data
        time.sleep(0.25)
    raise AssertionError("Expected rendered native engine screen was not observed")

def run(site, evidence, chromium, native_reference):
    reference = native_reference.read_bytes()
    assert sha(reference) == '22039f50324a7fc276f14c8dc8c0322434f413b0fd6e522c170bcbca931c4dff', 'Native Options reference changed'
    assert not menu_signature(reference), 'Native Options reference must not match the main-menu oracle'
    evidence.mkdir(parents=True, exist_ok=True)
    source=json.loads((site/'content/source-snapshot.json').read_text())
    binding=sha(json.dumps(['oxce-studio-launch/v1',source['projectId'],source['repository'].rstrip('/'),source['commit'],source['treeSha256']],ensure_ascii=False,separators=(',',':')).encode())
    bound_url='http://127.0.0.1:8765/#oxceStudio=1&mode=play&binding='+binding
    # Separate-origin embedding probe; it tests the real workshop, not a VS Code host.
    parent_dir=evidence/'embed-probe'
    parent_dir.mkdir()
    parent_html='''<!doctype html><meta charset="utf-8"><title>Studio launch protocol probe</title>
<p id="ack">WAITING</p><iframe id="game" hidden title="Workshop" sandbox="allow-scripts allow-same-origin allow-downloads" allow="autoplay; fullscreen" width="1200" height="780"></iframe>
<script>const frame=document.getElementById('game'),ack=document.getElementById('ack');const binding=__BINDING__;const bad=new URLSearchParams(location.search).has('bad');const expected=bad?'0'.repeat(64):binding;let port;frame.addEventListener('load',()=>{port?.close();const channel=new MessageChannel(),challenge=crypto.randomUUID();port=channel.port1;port.onmessage=e=>{const a=e.data;const ok=a?.type==='oxce.studio.result/v1'&&a.accepted===true&&a.mode==='play'&&a.binding===expected&&a.challenge===challenge;ack.textContent=ok?'ACCEPTED':'REFUSED';frame.hidden=!ok;port.close();};frame.contentWindow.postMessage({type:'oxce.studio.probe/v1',mode:'play',binding:expected,challenge},'http://127.0.0.1:8765',[channel.port2]);});frame.src='http://127.0.0.1:8765/#oxceStudio=1&mode=play&binding='+expected;</script>'''.replace('__BINDING__',json.dumps(binding))
    (parent_dir/'index.html').write_text(parent_html)
    parent_server=subprocess.Popen([sys.executable,'-m','http.server','8766','--bind','127.0.0.1','--directory',str(parent_dir)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    server = subprocess.Popen([sys.executable, "-m", "http.server", "8765", "--bind", "127.0.0.1",
                               "--directory", str(site)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    errors, console = [], []
    receipt = {"status":"FAIL", "scope":"REAL_STOCK_WASM_PACKAGED_WORKSHOP",
               "game":"DIAGNOSTIC_ONLY", "completeGame":"NOT_QUALIFIED",
               "humanListening":"NOT_RUN", "engineNaturalExit":"NOT_RUN",
               "gitSync":"NOT_RUN", "modlab":"NOT_RUN"}
    try:
        time.sleep(1)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=chromium, headless=True,
                args=["--no-sandbox", "--disable-dev-shm-usage"])
            context = browser.new_context(viewport={"width":1440,"height":960})
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda message: console.append(message.text))
            try:
                wrong=context.new_page()
                wrong.goto("http://127.0.0.1:8766/?bad=1",wait_until="load")
                expect(wrong.locator("#ack")).to_have_text("REFUSED",timeout=60000)
                expect(wrong.locator("#game")).to_be_hidden()
                wrong.screenshot(path=str(evidence/"studio-mismatched-launch.png"))
                wrong.close()
                receipt["mismatchedLaunchRefused"]=True
                embedded=context.new_page()
                embedded.goto("http://127.0.0.1:8766/",wait_until="load")
                expect(embedded.locator("#ack")).to_have_text("ACCEPTED",timeout=120000)
                expect(embedded.locator("#game")).to_be_visible()
                ef=embedded.frame_locator("#game")
                expect(ef.locator("#project-name")).to_have_text("Signal Frontier",timeout=60000)
                assert ef.locator("#prepare-stock").is_disabled(), "Embedded diagnostic gate was bypassed"
                ef.locator("#allow-diagnostic").check()
                ef.locator("#prepare-stock").click(timeout=60000)
                ef.locator("#start-runtime").wait_for(state="visible",timeout=120000)
                ef.locator("#start-runtime").click()
                embedded_menu=until_frame(ef.locator("#canvas"),menu_signature)
                (evidence/"embedded-stock-menu.png").write_bytes(embedded_menu)
                embedded.screenshot(path=str(evidence/"embedded-workshop.png"))
                receipt["embeddedBoundMenuSha256"]=sha(embedded_menu)
                receipt["crossOriginLaunchAcknowledged"]=True
                receipt["boundLaunch"]=binding
                embedded.close()
                page.goto(bound_url, wait_until="load")
                expect(page.locator("#project-name")).to_have_text("Signal Frontier",timeout=60000)
                expect(page.locator("#status")).to_contain_text("Studio requested stock OXCE",timeout=60000)
                assert page.locator("#prepare-stock").is_disabled(), "Incomplete game admitted without diagnostic opt-in"
                page.locator("#allow-diagnostic").check()
                page.locator("#prepare-stock").click(timeout=60000)
                page.locator("#start-runtime").wait_for(state="visible",timeout=120000)
                page.locator("#start-runtime").click()
                canvas = page.locator("#canvas")
                canvas.wait_for(state="visible",timeout=30000)
                before = until_frame(canvas, menu_signature)
                (evidence/"stock-menu.png").write_bytes(before)
                page.screenshot(path=str(evidence/"workshop-menu.png"))
                box = canvas.bounding_box()
                page.mouse.click(box["x"]+box["width"]*419/640, box["y"]+box["height"]*256/400)
                after = until_frame(canvas, lambda data: frame_difference(before,data)>0.12 and not menu_signature(data)
                                    and frame_difference(reference,data)<0.18, timeout=30)
                (evidence/"stock-after-input.png").write_bytes(after)
                page.screenshot(path=str(evidence/"workshop-after-input.png"))
                receipt.update({"menuSha256":sha(before),"afterInputSha256":sha(after),
                                "changedPixelFraction":frame_difference(before,after),
                                "nativeOptionsReferenceSha256":sha(reference),
                                "nativeOptionsPixelDifference":frame_difference(reference,after),
                                "realPointerInput":True})
                assert not any("target element for event handler registration does not exist" in line for line in console), "SDL event registration missed canvas target"
                assert not errors, "Browser runtime raised a page error"
                receipt["eventTargetErrors"]=0
                expect(page.locator("#offline-state")).to_have_text("Offline ready",timeout=180000)
                receipt["serviceWorkerControlled"]=True
                context.set_offline(True)
                offline=context.new_page()
                offline.goto("http://127.0.0.1:8765/", wait_until="load")
                expect(offline.locator("#project-name")).to_have_text("Signal Frontier",timeout=60000)
                offline.locator("#allow-diagnostic").check()
                offline.locator("#prepare-stock").click(timeout=60000)
                offline.locator("#start-runtime").wait_for(state="visible",timeout=120000)
                offline.locator("#start-runtime").click()
                cached=until_frame(offline.locator("#canvas"),menu_signature)
                (evidence/"offline-stock-menu.png").write_bytes(cached)
                receipt.update({"offlineReopen":True,"offlineRealEngineMenu":True,
                                "offlineMenuSha256":sha(cached),"status":"PASS"})
            finally:
                try:
                    receipt["serviceWorker"] = page.evaluate("""async () => {
                        const registration = await navigator.serviceWorker.getRegistration();
                        return {controller:navigator.serviceWorker.controller?.state ?? null,
                            active:registration?.active?.state ?? null,
                            installing:registration?.installing?.state ?? null,
                            waiting:registration?.waiting?.state ?? null,
                            caches:await caches.keys(),
                            visibleStatus:document.getElementById('offline-state').textContent};
                    }""")
                except Exception as error:
                    receipt["serviceWorkerObservationError"] = str(error)
                if receipt["status"]!="PASS":
                    try:
                        page.screenshot(path=str(evidence/"workshop-first-failure.png"))
                    except Exception:
                        pass
                try:
                    (evidence/"workshop-engine-output.txt").write_text(page.locator("#log").inner_text(timeout=3000))
                except Exception:
                    pass
                context.close()
                browser.close()
    except Exception as error:
        receipt["failure"]=str(error)
        raise
    finally:
        receipt["pageErrors"]=errors
        (evidence/"workshop-qualification.json").write_text(json.dumps(receipt,indent=2)+"\n")
        (evidence/"browser-console.json").write_text(json.dumps(console,indent=2)+"\n")
        server.terminate()
        parent_server.terminate()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("site",type=pathlib.Path)
    parser.add_argument("evidence",type=pathlib.Path)
    parser.add_argument("chromium")
    parser.add_argument("native_reference",type=pathlib.Path)
    args=parser.parse_args()
    run(args.site.resolve(),args.evidence.resolve(),args.chromium,args.native_reference.resolve())
