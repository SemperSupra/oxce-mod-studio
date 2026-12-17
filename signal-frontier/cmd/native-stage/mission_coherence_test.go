package main

import (
 "strings"
 "testing"
)

// Negative controls make sure disconnected names cannot satisfy the opt-in
// MVP admission gate even if every individual section is nonempty.
// This is not native loader acceptance.
func TestMissionPreflightConnectedReferences(t *testing.T) {
 for _,tc:=range []struct{name,old,new,missing string}{
  {"unresolved deployment terrain","terrains: [SF_RELAY]","terrains: [SF_NONEXISTENT]","alienDeployments.terrains.connected"},
  {"unresolved initial craft","    - type: STR_SF_RESPONDER","    - type: STR_SF_NONEXISTENT","startingBase.crafts.connectedBattlescapeTerrainData"},
 }{
  t.Run(tc.name,func(t *testing.T){
   if !strings.Contains(completeMissionSource,tc.old){t.Fatal("invalid source fixture anchor")}
   changed:=strings.Replace(completeMissionSource,tc.old,tc.new,1)
   d,err:=requireMissionBindings(missionFixture(changed))
   if err==nil||!strings.Contains(strings.Join(d.Missing,","),tc.missing){t.Fatalf("failed to reject %s: %+v %v",tc.missing,d,err)}
  })
 }
}
func TestMissionPreflightDisconnectedButNonemptyTerrain(t *testing.T){
 old:="terrains:\n  - name: SF_RELAY\n    mapDataSets: [SFROOM]\n    mapBlocks:"
 newer:="terrains:\n  - name: SF_RELAY\n    mapDataSets: []\n    mapBlocks: []\n  - name: SF_REAL_USABLE\n    mapDataSets: [SFROOM]\n    mapBlocks:"
 if !strings.Contains(completeMissionSource,old){t.Fatal("invalid source fixture")}
 source:=strings.Replace(completeMissionSource,old,newer,1)
 d,err:=requireMissionBindings(missionFixture(source))
 if err==nil||!strings.Contains(strings.Join(d.Missing,","),"alienDeployments.terrains.connected"){t.Fatalf("unrelated complete terrain masked an incomplete deployed terrain: %+v %v",d,err)}
}
func TestMissionPreflightUnrelatedCraftDoesNotSupplyBinding(t *testing.T){
 old:="  - type: STR_SF_RESPONDER\n    battlescapeTerrainData:"
 newer:="  - type: STR_SF_RESPONDER\n    battlescapeTerrainData:\n      name: SF_BAD\n      mapDataSets: []\n      mapBlocks: []\n  - type: STR_SF_OTHER\n    battlescapeTerrainData:"
 if !strings.Contains(completeMissionSource,old){t.Fatal("invalid source fixture")}
 source:=strings.Replace(completeMissionSource,old,newer,1)
 d,err:=requireMissionBindings(missionFixture(source))
 if err==nil||!strings.Contains(strings.Join(d.Missing,","),"startingBase.crafts.connectedBattlescapeTerrainData"){t.Fatalf("unrelated craft falsely qualified starting craft: %+v %v",d,err)}
}

func TestMissionPreflightMultilineTerrainReference(t *testing.T) {
 old:="    terrains: [SF_RELAY]"
 newRef:="    terrains:\n      - SF_RELAY"
 if !strings.Contains(completeMissionSource,old){t.Fatal("expected deployment source")}
 source:=strings.Replace(completeMissionSource,old,newRef,1)
 if d,err:=requireMissionBindings(missionFixture(source));err!=nil{t.Fatalf("valid YAML-style terrain sequence was refused: %+v %v",d,err)}
}
