package main

import (
 "strings"
 "testing"
)

// This deliberately rejects source-graph name ambiguity before a last-wins
// map silently erases a second declaration. A GREEN test is not native Q4.
func missionAmbiguityFixture() map[string][]missionBlock {
 return map[string][]missionBlock{
  "terrains":{{Lines:[]string{"  - name: SF_RELAY","    mapDataSets: [SFROOM]","    mapBlocks:","      - name: SF_ROOM10"}}},
  "alienDeployments":{{Lines:[]string{"  - type: STR_SF_RELAY","    terrains: [SF_RELAY]"}}},
  "crafts":{{Lines:[]string{"  - type: STR_SF_RESPONDER","    battlescapeTerrainData:","      mapDataSets: [SFROOM]","      mapBlocks: [SFREL00]"}}},
  "startingBase":{{Lines:[]string{"  crafts:","    - type: STR_SF_RESPONDER"}}},
 }
}
func containsMissionIssue(s []string, needle string) bool {
 return strings.Contains(strings.Join(s,"\n"),needle)
}
func TestMissionRejectDuplicateTerrainDefinitions(t *testing.T) {
 x:=missionAmbiguityFixture()
 x["terrains"]=append(x["terrains"], missionBlock{Lines:[]string{"  - name: SF_RELAY","    mapDataSets: [SFROOM]","    mapBlocks:","      - name: SF_ROOM10"}})
 got:=inspectMissionCoherence(x)
 if !containsMissionIssue(got,"ambiguous_terrain_name: SF_RELAY"){t.Fatalf("duplicate original terrain silently accepted: %v",got)}
}
func TestMissionRejectDuplicateCraftDefinitions(t *testing.T) {
 x:=missionAmbiguityFixture()
 x["crafts"]=append(x["crafts"], missionBlock{Lines:[]string{"  - type: STR_SF_RESPONDER","    battlescapeTerrainData:","      mapDataSets: [SFROOM]","      mapBlocks: [SFREL00]"}})
 got:=inspectMissionCoherence(x)
 if !containsMissionIssue(got,"ambiguous_craft_type: STR_SF_RESPONDER"){t.Fatalf("duplicate original craft silently accepted: %v",got)}
}
func TestMissionAcceptUniqueNamedDefinitions(t *testing.T) {
 if got:=inspectMissionCoherence(missionAmbiguityFixture());len(got)!=0{t.Fatalf("valid named mission source rejected: %v",got)}
}
