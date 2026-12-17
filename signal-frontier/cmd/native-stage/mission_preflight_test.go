package main

import (
 "os"
 "path/filepath"
 "strings"
 "testing"
)
const missionTestRoot=masterPrefix+"Ruleset/"
func missionFixture(source string)map[string][]byte {return map[string][]byte{missionTestRoot+"mission.rul":[]byte(source)}}
const completeMissionSource=`startingBase:
  crafts:
    - type: STR_SF_RESPONDER
  randomSoldiers:
    STR_SF_SURVEYOR: 4
crafts:
  - type: STR_SF_RESPONDER
    battlescapeTerrainData:
      name: SF_RESPONDER_HOLD
      mapDataSets: [SFROOM]
      mapBlocks:
        - name: SFREL00
terrains:
  - name: SF_RELAY
    mapDataSets: [SFROOM]
    mapBlocks:
      - name: SF_ROOM10
        width: 10
        length: 10
mapScripts:
  - type: DEFAULT
    commands:
      - type: addBlock
        blocks: [0]
alienDeployments:
  - type: STR_SF_RELAY
    terrains: [SF_RELAY]
`
func TestMissionPreflightSourceOnlyPass(t *testing.T){
 d,e:=requireMissionBindings(missionFixture(completeMissionSource))
 if e!=nil||d.Grade!="MISSION_BINDING_SOURCE_SHAPE_ONLY"||len(d.Missing)!=0{t.Fatalf("%+v, %v",d,e)}
}
func TestMissionPreflightMissingAll(t *testing.T){
 d,e:=requireMissionBindings(missionFixture("items: []\n"))
 if e==nil||len(d.Missing)!=10{t.Fatalf("missing=%v, err=%v",d.Missing,e)}
}
func TestMissionPreflightNegativeControls(t *testing.T){
 cases:=[]struct{name,old,new,target string}{
  {"no-terrain","- name: SF_RELAY","","terrains"},
  {"no-terrain-dataset","terrains:\n  - name: SF_RELAY\n    mapDataSets: [SFROOM]","terrains:\n  - name: SF_RELAY\n    mapDataSets: []","terrains.mapDataSets"},
  {"no-terrain-mapblocks","terrains:\n  - name: SF_RELAY\n    mapDataSets: [SFROOM]\n    mapBlocks:","terrains:\n  - name: SF_RELAY\n    mapDataSets: [SFROOM]\n    mapBlocks: []","terrains.mapBlocks"},
  {"no-script","- type: DEFAULT","","mapScripts"},
  {"empty-script-commands","commands:","commands: []","mapScripts.commands"},
  {"no-deployment","- type: STR_SF_RELAY","","alienDeployments"},
  {"no-deployment-terrain","terrains: [SF_RELAY]","terrains: []","alienDeployments.terrains"},
  {"no-starting-craft","- type: STR_SF_RESPONDER","","startingBase.crafts"},
  {"zero-starting-soldiers","STR_SF_SURVEYOR: 4","STR_SF_SURVEYOR: 0","startingBase.randomSoldiers"},
  {"no-battlescape-terrain","battlescapeTerrainData:","nonBattleData:","crafts.battlescapeTerrainData"},
  {"mapblocks-no-list-item","mapBlocks:\n      - name: SF_ROOM10","mapBlocks:","terrains.mapBlocks"},
 }
 for _,tc:=range cases{t.Run(tc.name,func(t *testing.T){
  if !strings.Contains(completeMissionSource,tc.old){t.Fatal("invalid negative fixture")}
  source:=strings.Replace(completeMissionSource,tc.old,tc.new,1)
  d,e:=requireMissionBindings(missionFixture(source))
  if e==nil{t.Fatalf("invalid mission source passed: %+v",d)}
  found:=false;for _,key:=range d.Missing{if key==tc.target{found=true}}
  if !found{t.Fatalf("expected %s, got %v",tc.target,d.Missing)}
 })}
}
func TestMissionPreflightIgnoreComments(t *testing.T){
 source:="# terrains:\nitems:\n  - type: STR_FAKE\n  # mapScripts:\n  # alienDeployments:\n"
 d:=inspectMissionBindings(missionFixture(source))
 for _,target:=range []string{"terrains","mapScripts","alienDeployments"}{
  found:=false;for _,key:=range d.Missing{if key==target{found=true}}
  if !found{t.Fatalf("false positive from comment: %s",target)}
 }
}
func TestMissionPreflightIndependentRuleFiles(t *testing.T){
 parts:=strings.Split(completeMissionSource,"terrains:\n")
 if len(parts)!=2{t.Fatal("fixture source anchor")}
 files:=map[string][]byte{missionTestRoot+"A.rul":[]byte(parts[0]),missionTestRoot+"B.rul":[]byte("terrains:\n"+parts[1])}
 if d,e:=requireMissionBindings(files);e!=nil{t.Fatalf("%+v %v",d,e)}
}
func TestMissionPreflightIgnoresFilenameClaim(t *testing.T){
 files:=map[string][]byte{missionTestRoot+"terrains-mapScripts-alienDeployments.rul":[]byte("items: []\n")}
 if _,e:=requireMissionBindings(files);e==nil{t.Fatal("filename alone passed mission gate")}
}

func TestMissionStageRejectsWithoutPublishing(t *testing.T) {
 source, manifestPath, _ := fixture(t)
 out:=filepath.Join(filepath.Dir(source),"must-not-emit.zip")
 _,err:=stageWithMissionGate(source,manifestPath,out,true)
 if err==nil||!strings.Contains(err.Error(),"STAGING_MISSION_GATE_FAIL"){t.Fatalf("mission-incomplete staging was admitted: %v",err)}
 if _,e:=os.Stat(out);!os.IsNotExist(e){t.Fatalf("a rejected mission emitted artifact: %v",e)}
}
func TestNormalSourceStagingKeepsExplicitMissionHold(t *testing.T) {
 source, manifestPath, _:=fixture(t)
 out:=filepath.Join(filepath.Dir(source),"source-only.zip")
 result,err:=stage(source,manifestPath,out)
 if err!=nil{t.Fatal(err)}
 if result.MissionBindingGrade!="MISSION_BINDING_SOURCE_INCOMPLETE"||len(result.MissingMissionBindings)==0||result.NativeGameplay!="NOT_RUN"{t.Fatalf("source-only receipt overclaims: %+v",result)}
}
