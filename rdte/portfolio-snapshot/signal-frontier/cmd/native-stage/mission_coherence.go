package main

// Conservative original mission source connectivity check, not the OXCE loader.
import ("sort"; "strings")

func missionEntries(blocks []missionBlock) [][]string {
 var entries [][]string
 for _,b:=range blocks {for _,line:=range b.Lines {
  if strings.HasPrefix(line,"  - "){entries=append(entries,[]string{line})} else if len(entries)>0 {entries[len(entries)-1]=append(entries[len(entries)-1],line)}
 }}
 return entries
}
func missionValue(line,key string)string{
 line=strings.TrimSpace(line);line=strings.TrimPrefix(line,"- ");prefix:=key+":"
 if !strings.HasPrefix(line,prefix){return ""}
 return strings.Trim(strings.TrimSpace(strings.TrimPrefix(line,prefix)),"\"'")
}
func missionNamed(entries [][]string,key string)map[string][]string{
 names:=map[string][]string{};for _,e:=range entries{if len(e)>0 {if name:=missionValue(e[0],key);name!="" {names[name]=e}}};return names
}
func missionListNames(lines []string,key string)[]string{
 var result []string; in:=false;depth:=0
 for _,line:=range lines {
  txt:=strings.TrimSpace(line);indent:=len(line)-len(strings.TrimLeft(line," "))
  if in {if indent<=depth {in=false} else if strings.HasPrefix(txt,"- ") {v:=strings.Trim(strings.TrimSpace(strings.TrimPrefix(txt,"- ")),"\"'");if v!="" {result=append(result,v)}}}
  if strings.HasPrefix(txt,key+":") {v:=strings.TrimSpace(strings.TrimPrefix(txt,key+":"));if strings.HasPrefix(v,"[")&&strings.HasSuffix(v,"]") {for _,s:=range strings.Split(v[1:len(v)-1],","){s=strings.Trim(strings.TrimSpace(s),"\"'");if s!="" {result=append(result,s)}}} else if v=="" {in=true;depth=indent}}
 }
 return result
}
func missionHasNames(lines []string,key string)bool{return len(missionListNames(lines,key))>0}
func missionStartingCrafts(blocks []missionBlock)[]string{
 var result []string
 for _,b:=range blocks {in:=false;for _,line:=range b.Lines {
  if strings.HasPrefix(line,"  ")&&!strings.HasPrefix(line,"   "){in=strings.TrimSpace(line)=="crafts:";continue}
  if in&&strings.HasPrefix(line,"    - "){if id:=missionValue(line,"type");id!=""{result=append(result,id)}}
 }}
 return result
}
func missionCraftBattle(lines []string)bool{
 in:=false;depth:=0;var child []string
 for _,line:=range lines {
  trim:=strings.TrimSpace(line);indent:=len(line)-len(strings.TrimLeft(line," "))
  if in&&indent<=depth{break}
  if in {child=append(child,line)}
  if trim=="battlescapeTerrainData:"{in=true;depth=indent}
 }
 return in&&missionHasNames(child,"mapDataSets")&&missionHasNames(child,"mapBlocks")
}
// An MVP source-shape gate must not silently choose the last terrain or craft
// definition. OXCE may have its own YAML override semantics; that is a
// separate native-load qualification, not proof for this candidate gate.
func missionAmbiguousNames(blocks []missionBlock, key, label string) []string {
 seen := map[string]bool{}
 duplicate := map[string]bool{}
 for _, entry := range missionEntries(blocks) {
  if len(entry) == 0 {continue}
  id := missionValue(entry[0], key)
  if id == "" {continue}
  if seen[id] {duplicate[label+id] = true}
  seen[id] = true
 }
 out := make([]string, 0, len(duplicate))
 for name := range duplicate {out = append(out, name)}
 sort.Strings(out)
 return out
}
func inspectMissionCoherence(sections map[string][]missionBlock)[]string{
 var missing []string
 missing=append(missing,missionAmbiguousNames(sections["terrains"],"name","ambiguous_terrain_name: ")...)
 missing=append(missing,missionAmbiguousNames(sections["crafts"],"type","ambiguous_craft_type: ")...)
 usable:=map[string]bool{}
 for name,lines:=range missionNamed(missionEntries(sections["terrains"]),"name") {
  if missionHasNames(lines,"mapDataSets")&&missionHasNames(lines,"mapBlocks"){usable[name]=true}
 }
 connected:=false
 for _,lines:=range missionEntries(sections["alienDeployments"]) {for _,name:=range missionListNames(lines,"terrains"){if usable[name]{connected=true}}}
 if !connected {missing=append(missing,"alienDeployments.terrains.connected")}
 crafts:=missionNamed(missionEntries(sections["crafts"]),"type");connected=false
 for _,name:=range missionStartingCrafts(sections["startingBase"]){if lines,ok:=crafts[name];ok&&missionCraftBattle(lines){connected=true}}
 if !connected{missing=append(missing,"startingBase.crafts.connectedBattlescapeTerrainData")}
 return missing
}
