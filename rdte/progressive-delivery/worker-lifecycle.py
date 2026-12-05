#!/usr/bin/env python3
"""Chromium RED/BLUE custody tests for the pinned R1 worker and its successor.

Usage: worker-lifecycle.py BASELINE_WORKER CANDIDATE_WORKER EVIDENCE CHROME
Synthetic valid WASM exercises actual service workers, HTTP and CacheStorage.
It does not qualify OXCE gameplay or production update/eviction policy.
"""
import hashlib
import json
import pathlib
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

baseline_path, candidate_path, output_path, chrome = sys.argv[1:]
baseline = pathlib.Path(baseline_path).read_bytes()
candidate = pathlib.Path(candidate_path).read_bytes()
blob = lambda data: hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
sha = lambda data: hashlib.sha256(data).hexdigest()
compact = lambda obj: json.dumps(obj, separators=(',', ':'), ensure_ascii=False).encode()
assert blob(baseline) == '96c1471baefb4c85a029ee3c8c4c2f867b7e8064', 'Wrong RED baseline'
out = pathlib.Path(output_path)
out.mkdir(parents=True, exist_ok=True)

html = b'''<!doctype html><meta charset="utf-8"><title>Worker custody fixture</title>
<p id="status">initial</p><p id="result">none</p><button id="load">Load runtime</button><script src="app.js"></script>'''
app = b'''
const status=document.querySelector('#status'),result=document.querySelector('#result');
function show(){if(navigator.serviceWorker.controller)status.textContent='ready';}
navigator.serviceWorker.addEventListener('controllerchange',show);show();
navigator.serviceWorker.register('./sw.js').then(reg=>{
  show();
  function watch(w){if(!w)return;const check=()=>{if(w.state==='redundant'&&!navigator.serviceWorker.controller)status.textContent='rejected';};w.addEventListener('statechange',check);check();}
  watch(reg.installing);reg.addEventListener('updatefound',()=>watch(reg.installing));
}).catch(()=>{if(!navigator.serviceWorker.controller)status.textContent='rejected';});
document.querySelector('#load').onclick=async()=>{
  result.textContent='loading';try{const r=await fetch('./engine.wasm',{cache:'no-store'});
  if(!r.ok)throw Error('HTTP '+r.status);const bytes=await r.arrayBuffer();
  if(bytes.byteLength!==8)throw Error('Wrong fixture runtime length');
  await WebAssembly.instantiate(bytes);result.textContent='verified runtime';}
  catch(e){result.textContent='runtime unavailable';}
};
'''
payload = b'\x00asm\x01\x00\x00\x00'
files = [{'url': name, 'size': len(data), 'sha256': sha(data)}
         for name, data in [('index.html', html), ('app.js', app), ('engine.wasm', payload)]]
release = sha(compact(files))
manifest_obj = {'format': 'oxce-workshop/precache/v1', 'release': release, 'files': files}
manifest = compact(manifest_obj)
wrong_release = compact({**manifest_obj, 'release': '0' * 64})
tampered_files = [dict(entry) for entry in files]
tampered_files[-1]['sha256'] = '0' * 64
tampered_manifest = compact({**manifest_obj, 'files': tampered_files})
results = {'scope': 'SYNTHETIC_REAL_CHROMIUM_SERVICE_WORKER_CUSTODY', 'release': release,
           'baselineWorkerBlob': blob(baseline), 'candidateWorkerBlob': blob(candidate), 'cases': []}


class Origin:
    def __init__(self, source):
        self.lock = threading.Lock()
        self.requests = []
        self.offline = False
        self.manifest_mode = 'valid'
        self.object_mode = 'valid'
        self.worker = source.decode().replace('__RELEASE_ID__', release).replace('__BOOT_MANIFEST__', '["index.html","app.js"]')
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                path = urlsplit(self.path).path
                parts = path.strip('/').split('/')
                scope = parts[0]
                name = parts[1] if len(parts) > 1 and parts[1] else 'index.html'
                row = {'path': path, 'status': 200, 'bytes': 0, 'manifestMode': owner.manifest_mode,
                       'objectMode': owner.object_mode}
                data, kind = {'index.html': (html, 'text/html'), 'app.js': (app, 'text/javascript'),
                              'engine.wasm': (payload, 'application/wasm'),
                              'sw.js': (owner.worker.encode(), 'text/javascript'),
                              'precache.json': (manifest, 'application/json')}.get(name, (None, None))
                if owner.offline:
                    row['status'] = 503
                    data = b''
                elif scope not in ('a', 'b') or data is None:
                    row['status'] = 404
                    data = b''
                elif name == 'precache.json':
                    data = {'valid': manifest, 'wrong-release': wrong_release, 'tampered': tampered_manifest}[owner.manifest_mode]
                elif scope == 'b' and name == 'index.html' and self.headers.get('Sec-Fetch-Dest') != 'document':
                    data = html + b'<!-- deliberately invalid sibling install -->'
                elif name == 'engine.wasm':
                    data = {'valid': payload, 'corrupt': b'\x00' * 8, 'oversize': payload + b'\x00',
                            'interrupted': payload[:4]}[owner.object_mode]
                self.send_response(row['status'])
                self.send_header('Content-Type', kind or 'text/plain')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Content-Length', str(8 if name == 'engine.wasm' and owner.object_mode == 'interrupted' and not owner.offline else len(data)))
                self.end_headers()
                try:
                    self.wfile.write(data)
                    self.wfile.flush()
                    row['bytes'] = len(data)
                    if name == 'engine.wasm' and owner.object_mode == 'interrupted' and not owner.offline:
                        self.connection.shutdown(socket.SHUT_RDWR)
                        self.connection.close()
                except (BrokenPipeError, ConnectionResetError, OSError):
                    row['connectionClosed'] = True
                finally:
                    with owner.lock:
                        owner.requests.append(row)

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = 'http://127.0.0.1:' + str(self.server.server_port)

    def snapshot(self):
        with self.lock:
            return list(self.requests)

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def load(page, wanted):
    page.locator('#load').click()
    expect(page.locator('#result')).to_have_text(wanted, timeout=15000)
    return page.locator('#result').inner_text()


def cached(page, name):
    return page.evaluate('''async name => {
      const url=new URL(name,location.href).href;
      return (await caches.match(url))!==undefined;
    }''', name)


def remove(page, name):
    return page.evaluate('''async name => {
      const url=new URL(name,location.href).href;let count=0;
      for(const key of await caches.keys())if(await (await caches.open(key)).delete(url))count++;
      return count;
    }''', name)


def poison(page, name, data):
    return page.evaluate('''async ({name,data}) => {
      const url=new URL(name,location.href).href;let count=0;
      for(const key of await caches.keys()){
        const c=await caches.open(key);
        if(await c.match(url)){await c.put(url,new Response(new Uint8Array(data)));count++;}
      }
      return count;
    }''', {'name': name, 'data': list(data)})


def stop_workers(context, page, record):
    cdp = context.new_cdp_session(page)
    states = []
    cdp.on('ServiceWorker.workerVersionUpdated', lambda event: states.extend(
        {'status': v.get('status'), 'runningStatus': v.get('runningStatus')}
        for v in event.get('versions', [])))
    cdp.send('ServiceWorker.enable')
    cdp.send('ServiceWorker.stopAllWorkers')
    record['workerRestartRequested'] = True
    return cdp, states


def custody_case(browser, variant, source):
    origin = Origin(source)
    context = browser.new_context()
    page = context.new_page()
    record = {'case': 'metadata-and-object-custody', 'variant': variant, 'status': 'FAIL'}
    try:
        page.goto(origin.url + '/a/')
        expect(page.locator('#status')).to_have_text('ready', timeout=20000)
        assert not any(row['path'].endswith('/engine.wasm') for row in origin.snapshot())
        load(page, 'verified runtime')
        assert cached(page, 'engine.wasm') and cached(page, '__r1_manifest__')
        assert remove(page, '__r1_manifest__') == 1
        origin.offline = True
        before = len(origin.snapshot())
        record['metadataEvictionWithoutRestart'] = load(page, 'verified runtime' if variant == 'red' else 'runtime unavailable')
        offline_rows = origin.snapshot()[before:]
        assert all(row['status'] == 503 and row['bytes'] == 0 for row in offline_rows)
        record['metadataEvictionOfflineRequests'] = offline_rows
        assert cached(page, 'engine.wasm'), 'A metadata failure discarded independently verified runtime bytes'

        origin.offline = False
        cdp, states = stop_workers(context, page, record)
        record['onlineAfterWorkerRestart'] = load(page, 'runtime unavailable' if variant == 'red' else 'verified runtime')
        record['workerStates'] = states
        assert any(state['runningStatus'] == 'stopped' for state in states), 'Worker restart was not observed'
        cdp.detach()
        assert cached(page, '__r1_manifest__') == (variant == 'blue')

        if variant == 'blue':
            # A cached digest map cannot bypass mutated metadata, even in a live worker.
            assert poison(page, '__r1_manifest__', tampered_manifest) == 1
            origin.manifest_mode = 'wrong-release'
            load(page, 'runtime unavailable')
            assert not cached(page, '__r1_manifest__')
            origin.manifest_mode = 'valid'
            load(page, 'verified runtime')
            assert cached(page, '__r1_manifest__')
            record['cachedMetadataTamperRefusedAndRecovered'] = True

            assert remove(page, '__r1_manifest__') == 1
            origin.manifest_mode = 'tampered'
            load(page, 'runtime unavailable')
            assert not cached(page, '__r1_manifest__')
            origin.manifest_mode = 'valid'
            load(page, 'verified runtime')
            record['wrongReleaseAndTamperedOriginRefusedAndRetried'] = True

            assert remove(page, 'engine.wasm') == 1
            origin.offline = True
            load(page, 'runtime unavailable')
            assert not cached(page, 'engine.wasm')
            origin.offline = False
            load(page, 'verified runtime')
            assert poison(page, 'engine.wasm', b'\x00' * 8) == 1
            origin.offline = True
            load(page, 'runtime unavailable')
            assert not cached(page, 'engine.wasm')
            origin.offline = False
            load(page, 'verified runtime')
            record['evictedAndCorruptObjectOfflineRefusedOnlineRepaired'] = True

            failures = []
            for mode in ('interrupted', 'oversize', 'corrupt'):
                assert remove(page, 'engine.wasm') == 1
                origin.object_mode = mode
                load(page, 'runtime unavailable')
                assert not cached(page, 'engine.wasm'), 'Unverified network bytes entered CacheStorage'
                origin.object_mode = 'valid'
                load(page, 'verified runtime')
                failures.append(mode)
            record['failedTransfersRefusedWithoutCacheAdmissionThenRetried'] = failures

            deleted = page.evaluate('''async () => { const keys=await caches.keys();
              for(const key of keys)await caches.delete(key);return keys.length; }''')
            assert deleted == 1
            cdp, states = stop_workers(context, page, record)
            origin.offline = True
            load(page, 'runtime unavailable')
            origin.offline = False
            page.reload()
            expect(page.locator('#status')).to_have_text('ready', timeout=20000)
            load(page, 'verified runtime')
            record['fullEvictionWorkerStates'] = states
            assert any(state['runningStatus'] == 'stopped' for state in states)
            cdp.detach()
            origin.offline = True
            before = len(origin.snapshot())
            page.reload()
            expect(page.locator('#status')).to_have_text('ready', timeout=20000)
            load(page, 'verified runtime')
            assert all(row['status'] == 503 and row['bytes'] == 0 for row in origin.snapshot()[before:])
            record['fullEvictionOnlineRepairThenOfflineReopen'] = True
        record['status'] = 'PASS'
    except Exception as error:
        record['firstFailure'] = repr(error)
        try:
            page.screenshot(path=str(out / (variant + '-custody-failure.png')))
        except Exception:
            pass
        raise
    finally:
        record['requests'] = origin.snapshot()
        results['cases'].append(record)
        (out / 'worker-lifecycle.json').write_text(json.dumps(results, indent=2))
        context.close()
        origin.close()


def sibling_case(browser, variant, source):
    origin = Origin(source)
    context = browser.new_context()
    page = context.new_page()
    record = {'case': 'failed-sibling-install', 'variant': variant, 'status': 'FAIL'}
    try:
        page.goto(origin.url + '/a/')
        expect(page.locator('#status')).to_have_text('ready', timeout=20000)
        load(page, 'verified runtime')
        sibling = context.new_page()
        sibling.goto(origin.url + '/b/')
        expect(sibling.locator('#status')).to_have_text('rejected', timeout=20000)
        record['siblingInstallRejected'] = True
        record['runtimeStillCached'] = cached(page, 'engine.wasm')
        assert record['runtimeStillCached'] == (variant == 'blue')
        origin.offline = True
        before = len(origin.snapshot())
        record['offlineRuntime'] = load(page, 'runtime unavailable' if variant == 'red' else 'verified runtime')
        rows = origin.snapshot()[before:]
        assert all(row['status'] == 503 and row['bytes'] == 0 for row in rows)
        if variant == 'blue':
            assert not rows, 'Verified sibling cache unexpectedly needed network'
        record['offlineRequests'] = rows
        record['status'] = 'PASS'
    except Exception as error:
        record['firstFailure'] = repr(error)
        raise
    finally:
        record['requests'] = origin.snapshot()
        results['cases'].append(record)
        (out / 'worker-lifecycle.json').write_text(json.dumps(results, indent=2))
        context.close()
        origin.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=chrome, headless=True,
                                 args=['--no-sandbox', '--disable-dev-shm-usage'])
    results['chromiumVersion'] = browser.version
    try:
        for variant, source in [('red', baseline), ('blue', candidate)]:
            custody_case(browser, variant, source)
            sibling_case(browser, variant, source)
    finally:
        browser.close()
print(json.dumps({**results, 'cases': [{k: v for k, v in case.items() if k != 'requests'}
                                     for case in results['cases']]}, indent=2))
