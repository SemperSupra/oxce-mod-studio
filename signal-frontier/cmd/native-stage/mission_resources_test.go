package main

import (
 "bytes"
 "crypto/sha256"
 "encoding/hex"
 "os"
 "path/filepath"
 "strings"
 "testing"
)
func missionAssetFixture()map[string][]byte{
 base:="data/SF_ORIGINAL/"
 m:=map[string][]byte{
 masterPrefix+"metadata.yml":[]byte("id: signal-frontier\nisMaster: true\nmaster: \"\"\nloadResources:\n  - SF_ORIGINAL\n"),
 masterPrefix+"Ruleset/mission.rul":[]byte(completeMissionSource),
 masterPrefix+"Language/en-US.yml":[]byte("en-US: {}\n"),
 base+"GEODATA/LOFTEMPS.DAT":make([]byte,69*32),
 base+"TERRAIN/SFROOM.MCD":make([]byte,7*62),
 base+"TERRAIN/SFROOM.PCK":[]byte{255},
 base+"TERRAIN/SFROOM.TAB":make([]byte,7*4),
 base+"ROUTES/SF_ROOM10.RMP":make([]byte,24),
 base+"ROUTES/SFREL00.RMP":make([]byte,24),
 }
 mapfile:=append([]byte{10,10,1},make([]byte,400)...)
 m[base+"MAPS/SF_ROOM10.MAP"]=mapfile
 m[base+"MAPS/SFREL00.MAP"]=bytes.Clone(mapfile)
 return m
}
func TestMissionResourceClosureValid(t *testing.T) {
 if issues:=inspectMissionResourceClosure(missionAssetFixture());len(issues)!=0{t.Fatal(issues)}
}
func TestMissionResourceClosureRejectBadArtifacts(t *testing.T) {
 cases:=[]struct{name,path string;bad []byte}{
 {"missingRoomMAP","MAPS/SF_ROOM10.MAP",nil},
 {"invalidRoomMAP","MAPS/SF_ROOM10.MAP",[]byte{10,10,1}},
 {"missingRoomRMP","ROUTES/SF_ROOM10.RMP",nil},
 {"invalidRoomRMP","ROUTES/SF_ROOM10.RMP",[]byte{1,2}},
 {"missingCraftMAP","MAPS/SFREL00.MAP",nil},
 {"missingCraftRMP","ROUTES/SFREL00.RMP",nil},
 {"missingMCD","TERRAIN/SFROOM.MCD",nil},
 {"invalidMCD","TERRAIN/SFROOM.MCD",[]byte{1,2}},
 {"missingPCK","TERRAIN/SFROOM.PCK",nil},
 {"missingTAB","TERRAIN/SFROOM.TAB",nil},
 {"invalidTAB","TERRAIN/SFROOM.TAB",[]byte{1,2}},
 {"missingLOFT","GEODATA/LOFTEMPS.DAT",nil},
 }
 for _,tc:=range cases{t.Run(tc.name,func(t *testing.T){
  m:=missionAssetFixture();key:="data/SF_ORIGINAL/"+tc.path
  if tc.bad==nil {delete(m,key)} else {m[key]=tc.bad}
  if err:=requireMissionResourceClosure(m);err==nil{t.Fatal("bad resource was qualified")}else if !strings.Contains(err.Error(),"STAGING_MISSION_RESOURCE_FAIL"){t.Fatal(err)}
 })}
}
func TestMissionResourceClosureRejectWrongNamedReferences(t *testing.T) {
 cases:=[]struct{name,old,new string}{
 {"dataset","mapDataSets: [SFROOM]","mapDataSets: [OTHER]"},
 {"roomBlock","- name: SF_ROOM10","- name: OTHER"},
 {"craftBlock","- name: SFREL00","- name: MISSING_CRAFT_MAP"},
 {"pathTraversal","- name: SF_ROOM10","- name: ../PATH"},
 }
 for _,tc:=range cases{t.Run(tc.name,func(t *testing.T){
  m:=missionAssetFixture();p:=masterPrefix+"Ruleset/mission.rul"
  m[p]=[]byte(strings.Replace(string(m[p]),tc.old,tc.new,1))
  if err:=requireMissionResourceClosure(m);err==nil{t.Fatalf("unresolved reference admitted: %s",tc.name)}
 })}
}
func TestMissionResourceClosureNoMetadata(t *testing.T){
 m:=missionAssetFixture();delete(m,masterPrefix+"metadata.yml")
 if err:=requireMissionResourceClosure(m);err==nil{t.Fatal("missing root metadata accepted")}
}
func TestMissionResourceStageNoPublicationOnMissingNamedRoute(t *testing.T){
 base:=t.TempDir();source:=filepath.Join(base,"source")
 files:=missionAssetFixture()
 delete(files,"data/SF_ORIGINAL/ROUTES/SFREL00.RMP")
 m:=manifest{Format:contract,Engine:pinnedEngine,MasterID:masterID}
 for name,b:=range files {
  file:=filepath.Join(source,filepath.FromSlash(name))
  if err:=os.MkdirAll(filepath.Dir(file),0755);err!=nil{t.Fatal(err)}
  if err:=os.WriteFile(file,b,0644);err!=nil{t.Fatal(err)}
  sha:=sha256.Sum256(b)
  m.Files=append(m.Files,asset{Path:name,SHA256:hex.EncodeToString(sha[:]),Approval:"APPROVED_ORIGINAL",SourceRef:"owner-attested-source-fixture"})
 }
 mp:=filepath.Join(base,"admission.json");saveManifest(t,mp,m)
 out:=filepath.Join(base,"must-not-exist.zip")
 _,err:=stageWithMissionGate(source,mp,out,true)
 if err==nil||!strings.Contains(err.Error(),"STAGING_MISSION_RESOURCE_FAIL"){t.Fatalf("missing referenced route was admitted: %v",err)}
 if _,e:=os.Stat(out);!os.IsNotExist(e){t.Fatalf("failed mission gate created package: %v",e)}
}

 
 // An original terrain TAB index uses 16- or 32-bit offsets depending on
 // the first 32-bit probe. Previous G0 rejected legitimate 6-byte 16-bit
 // tables despite the pinned engine consuming them.  This tests only shape,
 // not PCK pixel accuracy, rights, gameplay or source admission.
 func TestNativeTABSourceWidthGate(t *testing.T) {
    path:="data/SF_ORIGINAL/TERRAIN/SFROOM.TAB"
    cases:=[]struct{name string; raw []byte; wantOK bool}{
        {"existing32bit",make([]byte,28),true},
        {"native16bit_three_frames",[]byte{1,0,2,0,3,0},true},
        {"native16bit_four_frames",[]byte{1,0,0,0,2,0,3,0},true},
        {"native16bit_two_frames",[]byte{1,0,2,0},true},
        {"ambiguous_zero_probe_tail",[]byte{0,0,0,0,1,0},false},
        {"odd_length",[]byte{1,0,2,0,3},false},
        {"short_probe",[]byte{1,0},false},
        {"empty",nil,false},
    }
    for _,tc:=range cases{t.Run(tc.name,func(t *testing.T){
        m:=missionAssetFixture()
        if tc.raw==nil {delete(m,path)} else {m[path]=tc.raw}
        issues:=inspectMissionResourceClosure(m)
        var bad bool
        for _,s:=range issues { if strings.Contains(s,"bad_original_tab_shape") || strings.Contains(s,"missing_original_resource") {bad=true} }
        if tc.wantOK && len(issues)!=0{t.Fatalf("valid original TAB width rejected: %v",issues)}
        if !tc.wantOK && !bad {t.Fatalf("invalid original TAB width admitted: %v",issues)}
    })}
 }

func TestMissionFacilityMapClosure(t *testing.T) {
    const base = "data/SF_ORIGINAL/MAPS/"
    const rules = masterPrefix + "Ruleset/mission.rul"
    source := func(names ...string) map[string][]byte {
        m := missionAssetFixture()
        var facilities strings.Builder
        facilities.WriteString("\nfacilities:\n")
        for i, name := range names {
            facilities.WriteString("  - type: STR_SF_LIFT_")
            facilities.WriteString(string(rune('A' + i)))
            facilities.WriteString("\n    mapName: ")
            facilities.WriteString(name)
            facilities.WriteString("\n")
        }
        m[rules] = append(m[rules], []byte(facilities.String())...)
        m[base+"SFBASE00.MAP"] = append([]byte{10,10,1}, make([]byte,400)...)
        return m
    }
    cases := []struct {
        name string
        files map[string][]byte
        want string
    }{
        {"valid", source("SFBASE00"), ""},
        {"noFacilityReference", source(), ""},
        {"missing", func() map[string][]byte {m:=source("SFBASE00");delete(m,base+"SFBASE00.MAP");return m}(), "missing_original_resource"},
        {"malformed", func() map[string][]byte {m:=source("SFBASE00");m[base+"SFBASE00.MAP"]=[]byte{10,10,1};return m}(), "bad_original_map_shape"},
        {"wrongName", source("OTHER"), "missing_original_resource"},
        {"emptyName", source(""), "unsafe_resource_name"},
        {"quotedEmptyName", source("''"), "unsafe_resource_name"},
        {"unsafeName", source("../OTHER"), "unsafe_resource_name"},
        {"embeddedNUL", source("SFBASE00\x00"), "unsafe_resource_name"},
        {"multipleNames", source("SFBASE00","OTHER"), "missing_original_resource"},
        {"multiplePresent", func() map[string][]byte {m:=source("SFBASE00","OTHER");m[base+"OTHER.MAP"]=append([]byte{10,10,1},make([]byte,400)...);return m}(), ""},
    }
    for _, tc := range cases {
        t.Run(tc.name,func(t *testing.T){
            issues:=inspectMissionResourceClosure(tc.files)
            if tc.want=="" {
                if len(issues)!=0 {t.Fatalf("unexpected closure issues: %v",issues)}
            } else if !strings.Contains(strings.Join(issues,";"),tc.want) {
                t.Fatalf("expected %q in %v",tc.want,issues)
            }
        })
    }
}


func TestMissionFacilityMapFailureDoesNotPublish(t *testing.T) {
    base := t.TempDir()
    source := filepath.Join(base, "source")
    files := missionAssetFixture()
    rules := masterPrefix + "Ruleset/mission.rul"
    files[rules] = append(files[rules], []byte("\nfacilities:\n  - type: STR_SF_ACCESS_LIFT\n    mapName: SFBASE00\n")...)
    // A declared facility MAP must be present; no output may escape the gate.
    m := manifest{Format:contract, Engine:pinnedEngine, MasterID:masterID}
    for name, b := range files {
        target := filepath.Join(source, filepath.FromSlash(name))
        if err := os.MkdirAll(filepath.Dir(target),0755);err != nil {t.Fatal(err)}
        if err := os.WriteFile(target,b,0644);err != nil {t.Fatal(err)}
        sha := sha256.Sum256(b)
        m.Files = append(m.Files,asset{Path:name,SHA256:hex.EncodeToString(sha[:]),Approval:"APPROVED_ORIGINAL",SourceRef:"owner-attested-source-fixture"})
    }
    mp := filepath.Join(base,"admission.json")
    saveManifest(t,mp,m)
    out := filepath.Join(base,"must-not-exist.zip")
    _,err := stageWithMissionGate(source,mp,out,true)
    if err == nil || !strings.Contains(err.Error(),"missing_original_resource") {t.Fatalf("facility MAP missing was admitted: %v",err)}
    if _,err := os.Stat(out); !os.IsNotExist(err) {t.Fatalf("failed facility gate published output: %v",err)}
}

func TestMissionOriginalLoftExact69TemplateContract(t *testing.T) {
    const loft = "data/SF_ORIGINAL/GEODATA/LOFTEMPS.DAT"
    for _, tc := range []struct{name string; size int; wantBad bool}{
        {"exact69", 69*32, false},
        {"legacy64", 64*32, true},
        {"extra70", 70*32, true},
        {"truncated", 69*32-1, true},
        {"empty", 0, true},
    } {
        t.Run(tc.name, func(t *testing.T) {
            files := missionAssetFixture()
            files[loft] = make([]byte, tc.size)
            issues := inspectMissionResourceClosure(files)
            bad := strings.Contains(strings.Join(issues, ";"), "bad_original_loft_shape")
            if bad != tc.wantBad {
                t.Fatalf("LOFT size %d: bad=%v want=%v issues=%v", tc.size, bad, tc.wantBad, issues)
            }
            if !tc.wantBad && len(issues) != 0 {
                t.Fatalf("valid LOFT rejected: %v", issues)
            }
        })
    }
}
