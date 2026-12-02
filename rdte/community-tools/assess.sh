#!/usr/bin/env bash
set -euo pipefail
export CI=true
E="$RUNNER_TEMP/evidence"
S="$RUNNER_TEMP/source"
P="$RUNNER_TEMP/profile"
M="$P/user/mods/signal-frontier"
W="$RUNNER_TEMP/work"
mkdir -p "$W"
cd "$S"
result() { printf '%s\n' "$*" | tee -a "$E/result.txt"; }
step() {
  local name="$1"; shift
  set +e
  "$@" > "$E/$name.log" 2>&1
  local rc=$?
  set -e
  result "$name.exit=$rc"
  return "$rc"
}
need() { step "$@" || { result "status=BLOCKED_AT_$1"; exit 1; }; }
probe() { step "$@" || true; }
# Use an isolated copy for tools that may edit, cache or generate files.
cp -a "$M" "$W/mod"
case "$KIND" in
modgen)
  python3 -m venv "$W/venv"
  PY="$W/venv/bin/python"
  need dependencies "$PY" -m pip install --disable-pip-version-check PyYAML==6.0.2 pytest==8.3.5
  need compile "$PY" -m py_compile scripts/validate_mod.py
  need upstream-tests "$PY" -m pytest -q tests
  probe signal-native "$PY" scripts/validate_mod.py "$W/mod"
  mkdir -p "$W/layout-only/Rulesets"
  cp "$M/metadata.yml" "$W/layout-only/"
  find "$M" -name '*.rul' -exec cp '{}' "$W/layout-only/Rulesets/" \;
  probe signal-layout-only "$PY" scripts/validate_mod.py "$W/layout-only"
  # Deliberately malformed negative control; never edit native baseline.
  cp -a "$W/layout-only" "$W/negative"
  printf '%s\n' 'items: [broken' > "$W/negative/Rulesets/zz-invalid.rul"
  if step negative "$PY" scripts/validate_mod.py "$W/negative"; then
    result 'negative_control=FAIL_ACCEPTED'; exit 1
  fi
  grep -q 'zz-invalid.rul: YAML parse error' "$E/negative.log"
  result 'negative_control=PASS_PARSE_ERROR'
  result 'status=MEASURED'
  result 'scope=validator only; natural-language generation and native gameplay NOT_RUN'
  ;;
schema|linker)
  need npm-lock-install npm ci --ignore-scripts --no-audit --no-fund
  need source-build npm run vscode:prepublish
  if [ "$KIND" = schema ]; then
    # The published extension builds the same native OXCE schemas from its merge inputs.
    test -s schemas/oxce/ruleset.json
    python3 -m venv "$W/venv"
    PY="$W/venv/bin/python"
    need python-dependencies "$PY" -m pip install --disable-pip-version-check PyYAML==6.0.2 jsonschema==4.23.0
    cat > "$W/schema-probe.py" <<'PY'
import json, sys, pathlib, yaml, jsonschema, hashlib
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT7
root=pathlib.Path(sys.argv[1]).resolve()
mod=pathlib.Path(sys.argv[2])
# Separate physical resources from declared aliases. Never let a duplicate
# copied OXC $id silently replace an OXC resource or another generated file.
resources={}
aliases={}
for folder in ("oxc","oxce"):
    for sp in sorted((root/folder).glob("*.json")):
        obj=json.loads(sp.read_text())
        uri="https://openxcom.org/schemas/"+folder+"/"+sp.name
        resources[uri]=Resource.from_contents(obj,default_specification=DRAFT7)
        declared=obj.get("$id")
        if declared != uri:
            aliases[uri]=declared
for sp in sorted(root.glob("*.json")):
    obj=json.loads(sp.read_text())
    uri=obj.get("$id",sp.as_uri())
    if uri in resources: raise ValueError("duplicate canonical root "+uri)
    resources[uri]=Resource.from_contents(obj,default_specification=DRAFT7)
registry=Registry().with_resources(resources.items())
# Test the resolver independently before measuring game compatibility.
# Local fragments must remain in their originating document after a sibling ref.
base="https://schema.invalid/a.json"
s={"$schema":"http://json-schema.org/draft-07/schema#","$id":base,"definitions":{"delete":{"type":"integer"}},"type":"array","items":{"anyOf":[{"$ref":"b.json"},{"$ref":"#/definitions/delete"}]}}
b={"$schema":s["$schema"],"$id":"https://schema.invalid/b.json","type":"string"}
r=Registry().with_resources([(base,Resource.from_contents(s)),(b["$id"],Resource.from_contents(b))])
v=jsonschema.Draft7Validator(s,registry=r)
assert v.is_valid(["x",1]) and not v.is_valid([False])
print("resolver_positive_negative=PASS; network retrieval disabled; original schemas unchanged")
print("copied_aliases="+json.dumps(aliases,sort_keys=True))
# JSON Schema object member names are strings, while native OXCE YAML
# legitimately uses integer keys (e.g. sprite/resource index maps).
# Construct a separate JSON-shaped inspection view, rejecting ambiguity
# before PyYAML can collapse differently typed keys. Never rewrite a .rul.
class JsonObjectLoader(yaml.SafeLoader):
    def __init__(self, stream):
        super().__init__(stream)
        self.integer_keys=0
def json_object(loader,node,deep=False):
    loader.flatten_mapping(node)
    out={}
    for kn,vn in node.value:
        key=loader.construct_object(kn,deep=True)
        if type(key) is int:
            key=str(key)
            loader.integer_keys+=1
        elif not isinstance(key,str):
            raise ValueError("non-string/non-integer YAML mapping key")
        if key in out:
            raise ValueError("duplicate or JSON-projected key collision: "+key)
        out[key]=loader.construct_object(vn,deep=True)
    return out
JsonObjectLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG,json_object)
def project_yaml(source):
    loader=JsonObjectLoader(source)
    try:
        obj=loader.get_single_data()
        return obj,loader.integer_keys
    finally:
        loader.dispose()
assert project_yaml('files: {12: a, "13": b}')[0]=={"files":{"12":"a","13":"b"}}
assert project_yaml('files: {12: a}')[1]==1
for source in ['files: {12: a, "12": b}','files: {x: a, x: b}','files: {true: a}','files: {1.5: a}']:
    try:
        project_yaml(source)
    except ValueError:
        pass
    else:
        raise AssertionError("ambiguous key accepted")
print("yaml_projection_controls=PASS (2 positive, 4 negative); source bytes unchanged")
def validate(schema_path, files):
    schema=json.loads(schema_path.read_text())
    cls=jsonschema.validators.validator_for(schema)
    validator=cls(schema,registry=registry)
    total=0
    for p in files:
        data,integer_keys=project_yaml(p.read_text(encoding="utf-8-sig"))
        print(f"{p.relative_to(mod)}: integer keys projected={integer_keys}")
        errors=list(validator.iter_errors(data))
        total+=len(errors)
        print(f"{p.relative_to(mod)}: {len(errors)} schema findings")
        for err in errors[:20]:
            # retain field paths and validator kind; avoid giant embedded schemas
            print("  ", "/".join(map(str,err.absolute_path)), err.validator, err.message[:250])
    return total
files=sorted(mod.rglob("*.rul"))
assert files, "no native rulesets"
n=validate(root/"oxce"/"ruleset.json",files)
m=validate(root/"metadata.json",[mod/"metadata.yml"])
print(f"ruleset_files={len(files)} ruleset_findings={n} metadata_findings={m}")
PY
    probe signal-schema "$PY" "$W/schema-probe.py" "$S/schemas" "$W/mod"
    probe upstream-tests timeout --kill-after=10s 240s xvfb-run -a npm test
    result 'scope=generated schema validation; Red Hat YAML integrated host behavior separately reported by upstream tests'
  else
    need source-compile npm run test-compile
    # Rebuild bundled entry point after compilation, including required packaged assets.
    need source-bundle npm run vscode:prepublish
    mkdir -p "$W/mod/.vscode" "$W/vscode-user/User" "$W/vscode-ext"
    cat > "$W/mod/.vscode/settings.json" <<'JSON'
{"telemetry.telemetryLevel":"off","oxcYamlHelper.showRulesetDocumentationOnStartup":false,"oxcYamlHelper.prompts.noRecommendImagePreview":true,"oxcYamlHelper.prompts.noRecommendOpenXcomFtaRulesetTools":true,"oxcYamlHelper.prompts.noRecommendOpenXcomRulesetTools":true,"oxcYamlHelper.findMissingTranslations":true,"oxcYamlHelper.findDuplicateDefinitions":true}
JSON
    cp "$W/mod/.vscode/settings.json" "$W/vscode-user/User/settings.json"
    cat > "$W/linker-host.cjs" <<'JS'
const vscode=require("vscode"), fs=require("fs"), path=require("path");
exports.run=async function(){
  const ext=vscode.extensions.getExtension("pedroterzero.oxc-yaml-helper");
  if(!ext) throw Error("extension missing");
  await ext.activate();
  const root=vscode.workspace.workspaceFolders[0].uri.fsPath;
  const files=await vscode.workspace.findFiles("**/*.rul");
  if(!files.length) throw Error("no rulesets discovered");
  const file=files.find(u=>u.fsPath.endsWith("10-core.rul")) || files[0];
  const doc=await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc);
  const target="STR_SF_ACCESS_LIFT", source=doc.getText(), offset=source.indexOf(target);
  if(offset<0) throw Error("known native reference missing");
  const position=doc.positionAt(offset+5);
  let defs=[];
  for(let i=0;i<30;i++){
    await new Promise(r=>setTimeout(r,1000));
    defs=await vscode.commands.executeCommand("vscode.executeDefinitionProvider",doc.uri,position) || [];
    if(defs.length) break;
  }
  const diagnostics=files.map(u=>({file:path.relative(root,u.fsPath),count:vscode.languages.getDiagnostics(u).length,first:vscode.languages.getDiagnostics(u).slice(0,8).map(d=>({severity:d.severity,message:d.message.slice(0,200)}))}));
  const details=defs.map(d=>({file:path.relative(root,(d.uri||d.targetUri).fsPath),line:(d.range||d.targetRange).start.line+1}));
  const out={extensionActive:ext.isActive,rulesetFiles:files.length,target,definitions:details,diagnostics};
  console.log(JSON.stringify(out,null,2));
  fs.writeFileSync(path.join(process.env.RUNNER_TEMP,"evidence",process.env.RDTE_CASE==="whole"?"linker-signal-whole.json":"linker-signal.json"),JSON.stringify(out,null,2));
  if(!details.some(d=>d.file.endsWith("10-core.rul")&&d.line>position.line+1)) throw Error("known native definition not resolved");
};
JS
    cat > "$S/rdte-host.cjs" <<'JS'
const {runTests}=require("@vscode/test-electron"),path=require("path");
const w=path.join(process.env.RUNNER_TEMP,"work");
runTests({version:"1.106.1",extensionDevelopmentPath:process.cwd(),extensionTestsPath:path.join(w,"linker-host.cjs"),launchArgs:[path.join(w,process.env.RDTE_CASE==="whole"?"full-profile":"mod"),"--disable-telemetry","--skip-welcome","--skip-release-notes","--disable-workspace-trust","--user-data-dir",path.join(w,process.env.RDTE_CASE==="whole"?"vscode-user-whole":"vscode-user"),"--extensions-dir",path.join(w,"vscode-ext")]}).catch(e=>{console.error(e);process.exit(1)});
JS
    probe signal-extension-host timeout --kill-after=10s 300s xvfb-run -a node rdte-host.cjs
    cp -a "$P" "$W/full-profile"
    mkdir -p "$W/full-profile/.vscode" "$W/vscode-user-whole/User"
    cp "$W/mod/.vscode/settings.json" "$W/full-profile/.vscode/settings.json"
    cp "$W/mod/.vscode/settings.json" "$W/vscode-user-whole/User/settings.json"
    probe signal-full-profile-host env RDTE_CASE=whole timeout --kill-after=10s 300s xvfb-run -a node rdte-host.cjs
    probe upstream-tests timeout --kill-after=10s 240s xvfb-run -a npm test
    result 'scope=actual extension host; diagnostics are not engine-authoritative; CSV write and full UI usability NOT_RUN'
  fi
  result 'status=MEASURED'
  ;;
legacy)
  need apt-update sudo apt-get update -qq
  need mono-dependencies sudo apt-get install -y --no-install-recommends mono-devel libgdiplus xvfb xauth xdotool
  # The upstream project targets .NET Framework 4.5.1. Try its native MSBuild-format projects under Mono without changing source.
  for project in XCom/XCom MapView/MapView PckView/PckView McdView/McdView ConfigConverter/ConfigConverter RulesetConverter/RulesetConverter; do
    name="${project##*/}"
    probe "build-$name" timeout --kill-after=10s 180s xbuild "$project.csproj" /p:Configuration=Release /verbosity:minimal
  done
  dll=$(find "$S/XCom/bin" -iname XCom.dll -print -quit 2>/dev/null || true)
  if [ -z "$dll" ]; then result 'status=BLOCKED_LEGACY_BUILD'; exit 1; fi
  # Use compiled upstream public APIs on actual first-party resources, not independently reimplemented parsers.
  cat > "$W/Probe.cs" <<'CS'
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using XCom;
class Probe {
 [STAThread] static int Main(string[] args) {
  string root=args[0], output=args[1];
  int ok=0,bad=0;
  foreach(string p in Directory.GetFiles(root,"*",SearchOption.AllDirectories)) {
   string ext=Path.GetExtension(p).ToUpperInvariant();
   if(ext!=".RMP" && ext!=".MCD" && ext!=".PCK" && !Path.GetFileName(p).Equals("LOFTEMPS.DAT",StringComparison.OrdinalIgnoreCase)) continue;
   try {
    byte[] b=File.ReadAllBytes(p);
    if(ext==".RMP") {
     var r=new RouteNodes(p);
     if(r.Fail) throw new Exception("RouteNodes.Fail");
     string o=Path.Combine(output,Guid.NewGuid()+".RMP");
     r.ExportRoutes(o);
     if(!File.Exists(o)) throw new Exception("no export");
     bool identical=b.SequenceEqual(File.ReadAllBytes(o));
     Console.WriteLine("RMP "+Path.GetFileName(p)+" nodes="+r.Nodes.Count+" byte_roundtrip="+identical);
     if(!identical) throw new Exception("roundtrip differs");
    } else if(ext==".MCD") {
     if(b.Length%McdRecord.Length!=0) throw new Exception("partial record");
     for(int off=0;off<b.Length;off+=McdRecord.Length) {
      var slice=b.Skip(off).Take(McdRecord.Length).ToArray();
      var m=new McdRecord(slice);
      for(int i=0;i<62;i++) {
       if(i==20||i==21) continue; // upstream exposes transformed ScanG words here
       if((m[i]&255)!=slice[i]) throw new Exception("record mismatch "+off+" field "+i);
      }
      if(m.ScanG_reduced != (ushort)(slice[20]+256*slice[21])) throw new Exception("ScanG mismatch");
     }
     Console.WriteLine("MCD "+Path.GetFileName(p)+" records="+b.Length/62+" decode=PASS");
    } else if(ext==".PCK") {
     string tab=Directory.GetFiles(Path.GetDirectoryName(p)).FirstOrDefault(f=>Path.GetFileNameWithoutExtension(f).Equals(Path.GetFileNameWithoutExtension(p),StringComparison.OrdinalIgnoreCase)&&Path.GetExtension(f).Equals(".TAB",StringComparison.OrdinalIgnoreCase));
     if(tab==null) {Console.WriteLine("PCK "+Path.GetFileName(p)+" SKIP_NO_TAB");continue;}
     // Signal Frontier includes non-terrain sprite dimensions; constrain this probe to native terrain sets.
     if(!p.Split(Path.DirectorySeparatorChar).Any(x=>x.Equals("TERRAIN",StringComparison.OrdinalIgnoreCase))) {Console.WriteLine("PCK "+Path.GetFileName(p)+" SKIP_NON_TERRAIN_DIMENSIONS");continue;}
     byte[] t=File.ReadAllBytes(tab);
     var ss=new Spriteset(Path.GetFileNameWithoutExtension(p),Palette.UfoBattle,b,t,32,40,4,false);
     Console.WriteLine("PCK "+Path.GetFileName(p)+" TAB4 count="+ss.Count+" fail="+ss.Failreason);
     if(ss.Count==0 || ss.Count!=t.Length/4) throw new Exception("sprite count differs from 32-bit TAB");
     string stem=Path.Combine(output,Guid.NewGuid().ToString());
     if(!ss.WriteSpriteset(stem)) throw new Exception("PCK export failed");
     string xp=Directory.GetFiles(output).First(f=>Path.GetFileNameWithoutExtension(f)==Path.GetFileName(stem)&&Path.GetExtension(f).Equals(".PCK",StringComparison.OrdinalIgnoreCase));
     string xt=Directory.GetFiles(output).First(f=>Path.GetFileNameWithoutExtension(f)==Path.GetFileName(stem)&&Path.GetExtension(f).Equals(".TAB",StringComparison.OrdinalIgnoreCase));
     var second=new Spriteset("roundtrip",Palette.UfoBattle,File.ReadAllBytes(xp),File.ReadAllBytes(xt),32,40,4,false);
     if(second.Count!=ss.Count) throw new Exception("PCK roundtrip frame count");
     for(int i=0;i<ss.Count;i++) if(!ss[i].GetBindata().SequenceEqual(second[i].GetBindata())) throw new Exception("PCK indexed pixels differ");
     Console.WriteLine("PCK "+Path.GetFileName(p)+" indexed_roundtrip=PASS frames="+ss.Count+" bytes_identical="+(b.SequenceEqual(File.ReadAllBytes(xp))&&t.SequenceEqual(File.ReadAllBytes(xt))));
     second.Dispose(); ss.Dispose();
    } else {
     using(var f=File.OpenRead(p)){
      var ss=new Spriteset("LOFTEMPS",f,SpritesetType.LoFT);
      Console.WriteLine("LOFT "+Path.GetFileName(p)+" templates="+ss.Count);
      if(ss.Count!=b.Length/32 || ss.Count==0) throw new Exception("LOFT count mismatch");
      string o=Path.Combine(output,Guid.NewGuid()+".DAT");
      if(!ss.WriteLoFT(o) || !File.Exists(o) || !b.SequenceEqual(File.ReadAllBytes(o))) throw new Exception("LOFT roundtrip differs");
      ss.Dispose();
     }
    }
    ok++;
   } catch(Exception e) {bad++;Console.WriteLine("FAIL "+Path.GetFileName(p)+" "+e.GetType().Name+" "+e.Message);}
  }
  Console.WriteLine("asset_ok="+ok+" asset_failed="+bad);
  return ok>0 && bad==0?0:1;
 }
}
CS
  mkdir -p "$W/roundtrip"
  need probe-build mcs -r:"$dll" -r:System.Drawing -r:System.Windows.Forms -out:"$W/Probe.exe" "$W/Probe.cs"
  export MONO_PATH="$(dirname "$dll")"
  probe signal-native-assets timeout --kill-after=10s 90s xvfb-run -a mono "$W/Probe.exe" "$P/data/SF_ORIGINAL" "$W/roundtrip"
  # Probe the configured editors with actual first-party files. Keep upstream art off evidence uploads.
  cp -a "$P/data/SF_ORIGINAL" "$W/native-assets"
  for name in MapView PckView McdView; do
    exe=$(find "$S/$name/bin" -iname "$name.exe" -print -quit 2>/dev/null || true)
    if [ -z "$exe" ]; then result "gui-$name=NOT_RUN_BUILD_MISSING"; continue; fi
    mkdir -p "$(dirname "$exe")/settings"
    cp "$S/MapView/_Embedded/MapViewers.yml" "$(dirname "$exe")/settings/MapViewers.yml"
    asset=""
    case "$name" in
      PckView) asset=$(find "$W/native-assets" -iname SFROOM.PCK -print -quit);;
      McdView) asset=$(find "$W/native-assets" -iname SFROOM.MCD -print -quit);;
    esac
    probe "gui-$name" timeout --kill-after=5s 20s xvfb-run -a bash -c 'if [ -n "$2" ]; then mono "$1" "$2" & else mono "$1" & fi; p=$!; sleep 6; kill -0 "$p"; xdotool search --onlyvisible --pid "$p" getwindowname %@ || xdotool search --onlyvisible --name . getwindowname %@; kill "$p" || true' sh "$exe" "$asset"
  done
  result 'status=MEASURED'
  result 'scope=Mono/Linux source builds, GUI launch smoke, upstream asset API; Windows native GUI and full MAP editing NOT_RUN'
  ;;
*) exit 2 ;;
esac
