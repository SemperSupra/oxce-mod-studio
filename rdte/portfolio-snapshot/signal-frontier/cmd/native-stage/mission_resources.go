package main

// This gate checks exact original resource paths named by the minimum mission
// source graph. It does not implement OXCE VFS precedence or loader semantics.
import (
    "fmt"
    "path"
    "sort"
    "strings"
)

func missionResourceName(name string) bool {
    if name == "" || name == "." || name == ".." || len(name)>96 {return false}
    for _,r:=range name {
        if !(r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '_' || r == '-') {return false}
    }
    return true
}

func missionMapBlockNames(lines []string) []string {
    var names []string
    inside:=false; depth:=0
    for _,line:=range lines {
        trimmed:=strings.TrimSpace(line)
        indent:=len(line)-len(strings.TrimLeft(line," "))
        if inside && indent<=depth {inside=false}
        if inside && indent==depth+2 && strings.HasPrefix(trimmed,"- name:") {
            names=append(names,missionValue(trimmed,"name"))
        }
        if trimmed=="mapBlocks:" {inside=true;depth=indent}
    }
    return names
}


 // nativeTABShape applies the pinned OXCE SurfaceSet::loadPck frame-width
 // decision without reading external media or claiming sprite decode parity.
 // The native loader treats a nonzero initial 32-bit probe as 16-bit offsets;
 // an all-zero probe selects 32-bit offsets. Source-only gate stays fail-closed
 // on malformed lengths/ambiguous unconsumed tails, not on valid 16-bit TAB.
 func nativeTABShape(raw []byte) bool {
     if len(raw)<4 || len(raw)%2!=0{return false}
     return (raw[0]|raw[1]|raw[2]|raw[3])!=0 || len(raw)%4==0
 }

func inspectMissionResourceClosure(files map[string][]byte) []string {
    resource,err:=verifyMetadata(files)
    if err!=nil{return []string{"original_resource_root: "+err.Error()}}
    root:="data/"+resource+"/"
    sections:=missionBlocks(files)
    terrains:=missionNamed(missionEntries(sections["terrains"]),"name")
    crafts:=missionNamed(missionEntries(sections["crafts"]),"type")
    missing:=map[string]bool{}
    add:=func(s string){missing[s]=true}
    file:=func(group,name,ext string){
        if !missionResourceName(name){add("unsafe_resource_name: "+name);return}
        location:=root+path.Join(group,name+"."+ext)
        raw,ok:=files[location]
        if !ok||len(raw)==0{add("missing_original_resource: "+location);return}
        // Structural canaries only; actual OXCE asset decoding remains required.
        if ext=="MAP" && (len(raw)<7 || int(raw[0])*int(raw[1])*int(raw[2])*4+3!=len(raw)) {add("bad_original_map_shape: "+location)}
        if ext=="RMP" && len(raw)%24!=0{add("bad_original_route_shape: "+location)}
        // Independent coordinate-only closure for the named MAP/RMP pair.
        // Does not inspect route links, movement costs, occupancy, spawn or native load.
        if ext=="RMP" {
            mp:=files[root+path.Join("MAPS",name+".MAP")]
            if len(mp)>=3 && len(raw)%24==0 {
                if err:=checkMissionRouteBounds(mp,raw);err!=nil {
                    add("bad_original_route_bounds: "+location+": "+err.Error())
                }
            }
        }
        if ext=="MCD" && len(raw)%62!=0{add("bad_original_mcd_shape: "+location)}
        if ext=="TAB" && !nativeTABShape(raw){add("bad_original_tab_shape: "+location)}
    }
    // Facility maps are independent basescape dependencies, not tactical RMP pairs.
    for _, facility := range missionEntries(sections["facilities"]) {
        for _, line := range facility {
            trimmed := strings.TrimSpace(line)
            if strings.HasPrefix(trimmed, "mapName:") {
                // An explicitly declared but empty map name is not an absent
                // optional field; fail closed instead of silently skipping it.
                file("MAPS", missionValue(line, "mapName"), "MAP")
            }
        }
    }
    checkTerrain:=func(lines []string){
        datasets:=missionListNames(lines,"mapDataSets")
        blocks:=missionMapBlockNames(lines)
        if len(datasets)==0{add("unresolved_original_map_datasets")}
        if len(blocks)==0{add("unresolved_original_map_blocks")}
        for _,n:=range datasets {for _,ext:=range []string{"MCD","PCK","TAB"}{file("TERRAIN",n,ext)}}
        for _,n:=range blocks {file("MAPS",n,"MAP");file("ROUTES",n,"RMP")}
    }
    for _,lines:=range missionEntries(sections["alienDeployments"]) {
        for _,name:=range missionListNames(lines,"terrains") {
            if entry,ok:=terrains[name];ok{checkTerrain(entry)} else {add("unresolved_deployment_terrain: "+name)}
        }
    }
    for _,name:=range missionStartingCrafts(sections["startingBase"]) {
        entry,ok:=crafts[name]
        if !ok{add("unresolved_starting_craft: "+name);continue}
        inside:=false;depth:=0;var child []string
        for _,line:=range entry {
            trimmed:=strings.TrimSpace(line)
            indent:=len(line)-len(strings.TrimLeft(line," "))
            if inside&&indent<=depth{break}
            if inside{child=append(child,line)}
            if trimmed=="battlescapeTerrainData:"{inside=true;depth=indent}
        }
        if !inside{add("unresolved_starting_craft_terrain: "+name)} else {checkTerrain(child)}
    }
    loft:=root+"GEODATA/LOFTEMPS.DAT"
    if len(files[loft])!=69*32 {add("bad_original_loft_shape: "+loft)}
    result:=make([]string,0,len(missing));for s:=range missing{result=append(result,s)};sort.Strings(result)
    return result
}

func requireMissionResourceClosure(files map[string][]byte)error{
    if issues:=inspectMissionResourceClosure(files);len(issues)!=0{
        return fmt.Errorf("STAGING_MISSION_RESOURCE_FAIL: %s",strings.Join(issues,"; "))
    }
    return nil
}
