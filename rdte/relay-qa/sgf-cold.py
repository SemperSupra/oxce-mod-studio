import hashlib,json,os,sys,threading,time
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
import yaml
from playwright.sync_api import sync_playwright,expect
sha=lambda b:hashlib.sha256(b).hexdigest()
raw=Path("replay/rdte/relay-qa/Landing/new.sav").read_bytes()
assert sha(raw)=="828882590ba70851c65e004bba3e395b0a3c0c89c93c9cb80d5fe6dd523675f1"
def read(b):
 h,g=yaml.load_all(b,Loader=yaml.CSafeLoader)
 assert h["version"]=="Extended 8.6.5" and not g.get("battleGame")
 return g
a=read(raw)
stage=Path("stage/preview")
game=json.loads((stage/"content/game-build.json").read_text())
assert game["archive"]["sha256"]=="c061f2026a662d9414ad2305b2e82de999f9a9bcbb8c0d95fe9851bcd797c81b"
assert game["source"]["commit"]==os.environ["EXPECTED_SOURCE"]
wasm=sha((stage/"engines/stock/openxcom.wasm").read_bytes())
assert wasm=={"fda040e0230e1fffcc61554df99eb982768a0bbb":"31829b51edd1b58a9f5a6220421c33454d5a885e99259b25d2720c4017860a59","b49a9bee8640bdbc7baca4de70cbf72758f04c9a":"b8430b447a80a964d11527f86a0141b50d50bfea4a57882ced0b893db0441685"}[os.environ["EXPECTED_SOURCE"]]
out=Path("evidence");out.mkdir()
server=ThreadingHTTPServer(("127.0.0.1",18841),partial(SimpleHTTPRequestHandler,directory="stage"))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch()
  c=b.new_context(viewport={"width":1366,"height":940})
  p=c.new_page();p.set_default_timeout(60000)
  try:
   p.goto("http://127.0.0.1:18841/preview/")
   p.click("#library-tools > summary")
   p.wait_for_selector("#import-save:enabled",state="attached")
   p.set_input_files("#import-save",{"name":"Return-Turn9.asav","mimeType":"application/octet-stream","buffer":raw})
   p.click("#resume-copy");p.click("#start-runtime")
   expect(p.locator("#log")).to_contain_text("Loading last saved game",timeout=120000)
   p.wait_for_timeout(3000)
   for attempt in range(6):
    p.locator("#canvas").focus()
    p.keyboard.press("F5")
    expect(p.locator("#save-status")).to_contain_text("Saved in this browser",timeout=25000)
    p.wait_for_timeout(1500)
    rows=p.evaluate("""async()=>{const {openIndexedStore}=await import('./workspace/indexeddb.mjs');const s=await openIndexedStore();try{return (await s.listSaves(['signal-frontier'])).map(({key,value})=>[key,value.sha256,Array.from(new Uint8Array(value.bytes))])}finally{s.close()}}""")
    for key,h,bytes_ in rows:assert sha(bytes(bytes_))==h
    originals=[(k,h) for k,h,v in rows if k[-1]=="Return-Turn9.asav"]
    assert len(originals)==2 and all(h==sha(raw) for k,h in originals)
    ids={k[1] for k,h in originals};assert "signal-frontier.campaign-1" in ids
    resume,=ids-{"signal-frontier.campaign-1"};assert resume.startswith("signal-frontier.resume-")
    q,=[bytes(v) for k,h,v in rows if k[-1]=="_quick_.asav" and k[1]==resume]
    z=read(q);x,y=a["bases"][0],z["bases"][0]
    assert a["missionStatistics"]==z["missionStatistics"] and x["items"]==y["items"]
    roster=lambda base:[(s["id"],s.get("recovery",0)) for s in base["soldiers"]]
    assert roster(x)==roster(y)==[(1,0),(3,0),(4,0)]
    assert y["items"]["STR_SF_RELAY_SAMPLE"]==3
    assert any(m["type"]=="STR_SF_FIELD_CONTACT_MISSION" for m in z["alienMissions"])
    dest=x["crafts"][0]["dest"];craft=y["crafts"][0]
    if craft["status"]=="STR_READY" and craft["speed"]==0 and all(dest[k]==craft[k] for k in ("lat","lon")):break
    p.wait_for_timeout(2500)
   else:raise AssertionError("Craft not ready at recorded destination")
   for soldier in y["soldiers"]:
    if "craft" in soldier:assert all(soldier["craft"][k]==craft[k] for k in ("type","id","lat","lon"))
   (out/"new.sav").write_bytes(q)
   (out/"receipt.json").write_text(json.dumps({"source":game["source"],"archive":game["archive"],"wasm":wasm,"input":sha(raw),"output":sha(q),"score":z["missionStatistics"][0]["score"],"roster":roster(y),"samples":3,"craft":craft["status"],"rows":[[k,h] for k,h,v in rows],"browser":b.version},indent=2))
   p.locator("#canvas").screenshot(path=str(out/"return.png"))
   print("PASS exact packaged cold recovery",game["source"]["commit"],wasm,sha(q))
  finally:c.close();b.close()
finally:server.shutdown();server.server_close()
