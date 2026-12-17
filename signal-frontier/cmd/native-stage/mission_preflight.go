package main

// This is a strict source-shape check, NOT a YAML/OXCE loader.
// A PASS means only that source declarations exist; stock gameplay Q4 remains NOT_RUN.
import (
	"fmt"
	"path"
	"sort"
	"strconv"
	"strings"
)
type missionBlock struct { Header string; Lines []string }
type missionReadiness struct { Grade string; Missing []string }

func missionBlocks(files map[string][]byte) map[string][]missionBlock {
	sections:=make(map[string][]missionBlock)
	names:=make([]string,0,len(files))
	for name:=range files { if strings.HasPrefix(name,masterPrefix+"Ruleset/")&&strings.EqualFold(path.Ext(name),".rul"){names=append(names,name)} }
	sort.Strings(names)
	for _,name:=range names {
		current:=""
		for _,original:=range strings.Split(string(files[name]),"\n") {
			line:=strings.SplitN(original,"#",2)[0]
			if strings.TrimSpace(line)=="" {continue}
			if line[0]!=' '&&line[0]!='\t' {
				colon:=strings.IndexByte(line,':');current=""
				if colon<=0 {continue}
				key:=line[:colon];valid:=true
				for i,ch:=range key {if (ch<'A'||ch>'Z')&&(ch<'a'||ch>'z')&&(i==0||(ch<'0'||ch>'9')) {valid=false;break}}
				if !valid {continue}
				current=key
				sections[key]=append(sections[key],missionBlock{Header:strings.TrimSpace(line[colon+1:])})
			} else if current!="" {
				n:=len(sections[current])-1;blk:=sections[current][n]
				blk.Lines=append(blk.Lines,line);sections[current][n]=blk
			}
		}
	}
	return sections
}
func missionTopList(blocks []missionBlock) bool {
	for _,b:=range blocks {
		if b.Header!=""&&b.Header!="[]"&&b.Header!="null"&&b.Header!="{}" {return true}
		for _,line:=range b.Lines {if strings.HasPrefix(line,"  - ")&&strings.TrimSpace(strings.TrimPrefix(line,"  - "))!="" {return true}}
	}
	return false
}
func missionHasKey(blocks []missionBlock,key string)bool{
	token:=key+":"
	for _,b:=range blocks {
		for i,line:=range b.Lines {
			trimmed:=strings.TrimSpace(line)
			if !strings.HasPrefix(trimmed,token){continue}
			value:=strings.TrimSpace(strings.TrimPrefix(trimmed,token))
			if value!=""&&value!="[]"&&value!="null"&&value!="{}"{return true}
			if value!=""{continue}
			depth:=len(line)-len(strings.TrimLeft(line," "))
			for _,child:=range b.Lines[i+1:] {
				childDepth:=len(child)-len(strings.TrimLeft(child," "))
				if childDepth<=depth {break}
				if strings.TrimSpace(child)!=""{return true}
			}
		}
	}
	return false
}
func missionHasChildList(blocks []missionBlock,key string)bool{
	token:=key+":"
	for _,b:=range blocks {
		for i,line:=range b.Lines {
			trimmed:=strings.TrimSpace(line)
			if !strings.HasPrefix(trimmed,token){continue}
			value:=strings.TrimSpace(strings.TrimPrefix(trimmed,token))
			if value!=""{if value!="[]"&&value!="null"&&value!="{}"{return true};continue}
			depth:=len(line)-len(strings.TrimLeft(line," "))
			for _,child:=range b.Lines[i+1:] {
				cdepth:=len(child)-len(strings.TrimLeft(child," "))
				if cdepth<=depth{break}
				if cdepth==depth+2&&strings.HasPrefix(strings.TrimSpace(child),"- "){return true}
			}
		}
	}
	return false
}
func missionStartingCraft(blocks []missionBlock)bool{
	for _,b:=range blocks {
		inside:=false
		for _,line:=range b.Lines {
			if strings.HasPrefix(line,"  ")&&!strings.HasPrefix(line,"   "){inside=strings.TrimSpace(line)=="crafts:"} else if inside&&strings.HasPrefix(line,"    - type: ")&&strings.TrimSpace(strings.TrimPrefix(line,"    - type: "))!=""{return true}
		}
	}
	return false
}
func missionStartingSoldiers(blocks []missionBlock)bool{
	for _,b:=range blocks {
		inside:=false
		for _,line:=range b.Lines {
			if strings.HasPrefix(line,"  ")&&!strings.HasPrefix(line,"   "){
				inside=false
				if strings.HasPrefix(line,"  randomSoldiers:"){
					v:=strings.TrimSpace(strings.TrimPrefix(line,"  randomSoldiers:"))
					if n,e:=strconv.Atoi(v);e==nil&&n>0{return true}
					if v==""{inside=true}
				}
			} else if inside&&strings.HasPrefix(line,"    "){
				v:=strings.TrimSpace(line);i:=strings.IndexByte(v,':')
				if i>0&&strings.HasPrefix(v[:i],"STR_"){if n,e:=strconv.Atoi(strings.TrimSpace(v[i+1:]));e==nil&&n>0{return true}}
			}
		}
	}
	return false
}
func inspectMissionBindings(files map[string][]byte)missionReadiness{
	sections:=missionBlocks(files);missing:=make([]string,0,10)
	check:=func(ok bool,id string){if !ok{missing=append(missing,id)}}
	check(missionTopList(sections["terrains"]),"terrains")
	check(missionHasKey(sections["terrains"],"mapDataSets"),"terrains.mapDataSets")
	check(missionHasChildList(sections["terrains"],"mapBlocks"),"terrains.mapBlocks")
	check(missionTopList(sections["mapScripts"]),"mapScripts")
	check(missionHasChildList(sections["mapScripts"],"commands"),"mapScripts.commands")
	check(missionTopList(sections["alienDeployments"]),"alienDeployments")
	check(missionHasKey(sections["alienDeployments"],"terrains"),"alienDeployments.terrains")
	check(missionStartingCraft(sections["startingBase"]),"startingBase.crafts")
	check(missionStartingSoldiers(sections["startingBase"]),"startingBase.randomSoldiers")
	check(missionHasKey(sections["crafts"],"battlescapeTerrainData"),"crafts.battlescapeTerrainData")
	// Connectivity tests run only after all basic declarations exist so the
	// original first failure remains legible, not buried under secondary errors.
	if len(missing)==0 {missing=append(missing,inspectMissionCoherence(sections)...)}
	grade:="MISSION_BINDING_SOURCE_INCOMPLETE"
	if len(missing)==0 {grade="MISSION_BINDING_SOURCE_SHAPE_ONLY"}
	return missionReadiness{Grade:grade,Missing:missing}
}
func requireMissionBindings(files map[string][]byte)(missionReadiness,error){
	d:=inspectMissionBindings(files)
	if len(d.Missing)!=0{return d,fmt.Errorf("STAGING_MISSION_GATE_FAIL: missing %s",strings.Join(d.Missing,", "))}
	return d,nil
}
