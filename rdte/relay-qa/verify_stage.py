from pathlib import Path
import hashlib,json
root=Path("batch/lite/preview")
sha=lambda b:hashlib.sha256(b).hexdigest()
raw=(root/"release.json").read_bytes()
assert sha(raw)=="26b2fd6d72d4ec47629ac6f2ac011ae1ab44c006426e3d6a1d365acb66dc25bc"
release=json.loads(raw)
def check(base, rec):
 p=base/rec["url"]
 assert p.resolve().is_relative_to(root.resolve())
 data=p.read_bytes()
 assert len(data)==rec["size"] and sha(data)==rec["sha256"],str(p)
 return data
game=json.loads(check(root,release["gameBuild"]))
assert game["source"]["commit"]=="f946d0fb8a9afe2c76f8fa3d3f95f13c153bacd9"
assert game["archive"]=={"sha256":"da7fce2d2c0d51c3b06a9caad1848a344055b44d97da67e26d2fac0402c8f49e","size":12341436}
for rec in game["files"]:check(root/"content",rec)
check(root/"content",game["pipelineReceipt"])
check(root,release["sourceSnapshot"])
check(root,release["cedar"]["manifest"])
for rec in release["engines"]:check(root,rec["manifest"])
for rec in release["workspaceAdapter"]:check(root,rec)
assert sha((root/"engines/stock/openxcom.wasm").read_bytes())=="a26f297b34b7574778f1c0ee401bcdced7ac4e99e79852d2bbd78f67465ccb3f"
print("Exact #209 stage release, stock binary and",len(game["files"]),"game content file objects verified.")
